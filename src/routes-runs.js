// Routes des runs, des missions et du flux, déplacées de bin/cockpit.js sans changer leur ordre ni leurs contrôles (18.19).
// `traiter` rend false quand la route n'est pas la sienne ; sinon la réponse est partie.
const acces = require("./acces");
const api = require("./api-lecture");
const apiPullRequests = require("./api-pull-requests");
const flux = require("./flux");
const catalogueModeles = require("./modeles");
const equipe = require("./equipe");
const missions = require("./missions");
const discussions = require("./discussions-equipe");
const plansMissions = require("./api-plans-missions");

async function traiter(req, res, chemin, qui, c) {
  const { PORTEE, LIVRAISON_AUTORISES, PROJETS, CATALOGUE_MODELES, VIA_PAR_MACHINE, EQUIPE_ROSTER, EQUIPE_AFFECTATIONS, EQUIPE_PROFILS, json, corpsJson, store, financeDisponible } = c;
  const preparationMission = chemin.match(/^\/api\/projects\/([a-z0-9][a-z0-9-]*)\/mission$/);
  if (req.method === "GET" && preparationMission) {
    try {
      const index = Number(new URL(req.url, "http://cockpit").searchParams.get("pipeline") || 0);
      if (!Number.isInteger(index) || index < 0) throw new Error("index de pipeline invalide");
      const { options } = missions.lire({ projetsDir: PROJETS, projectId: preparationMission[1], pipelineIndex: index,
        roster: equipe.rosterAvecSecours(EQUIPE_ROSTER, EQUIPE_PROFILS), affectations: equipe.lireAffectations(EQUIPE_AFFECTATIONS), financeDisponible });
      return json(res, 200, options);
    } catch (err) { return json(res, 400, { erreur: err.message }); }
  }

  const prioriteObjectif = req.method === "POST" && chemin.match(/^\/api\/avenir\/objectifs\/([^/]+)\/priorite$/);
  if (prioriteObjectif) {
    if (!acces.origineAutorisee(req.headers, PORTEE)) return json(res, 403, { erreur: "origine refusée : cette écriture ne vient pas du cockpit" });
    const magasinOuvert = store();
    if (!magasinOuvert) return json(res, 503, { erreur: `event store indisponible : ${c.magasinErreur}` });
    const demande = await corpsJson(req, res);
    if (demande === null) return undefined;
    let objectifId;
    try { objectifId = decodeURIComponent(prioriteObjectif[1]); }
    catch { return json(res, 400, { erreur: "identifiant d'objectif invalide" }); }
    if (!/^[0-9]+(?:\.[0-9]+)*$/.test(objectifId)) return json(res, 400, { erreur: "identifiant d'objectif invalide" });
    if (!demande || typeof demande !== "object" || Array.isArray(demande) || Object.keys(demande).some((cle) => cle !== "priorite") || !["haute", "normale", "basse"].includes(demande.priorite)) {
      return json(res, 400, { erreur: "priorité invalide : choisir haute, normale ou basse" });
    }
    const attribution = api.objectifsAvenirs(magasinOuvert).find((a) => a.objectif.id === objectifId);
    if (!attribution) return json(res, 404, { erreur: "objectif non attribué" });
    if (!attribution.reclassable) return json(res, 409, { erreur: "seul un lancement en file ou un run en attente de quota peut être reclassé" });
    try {
      const resultat = magasinOuvert.reclasserPrioriteRun({
        ...(attribution.statut === "waiting_quota" && attribution.runId ? { runId: attribution.runId } : { commandId: attribution.commandeId }),
        priorite: demande.priorite,
      });
      return json(res, 200, { priorite: resultat?.payload?.scheduling?.priority || demande.priorite });
    } catch (err) {
      const conflit = /actif|terminal|file|quota|état|réservation|reclassable|après la fin/i.test(err.message);
      const statut = /introuvable/i.test(err.message) ? 404 : conflit ? 409 : 400;
      return json(res, statut, { erreur: err.message });
    }
  }

  const repriseRun =req.method === "POST" && chemin.match(/^\/api\/runs\/([^/]+)\/reprise$/);
  if (repriseRun) {
    const magasinOuvert = store();
    if (!magasinOuvert) return json(res, 503, { erreur: "event store indisponible" });
    const demande = await corpsJson(req, res);
    if (demande === null) return undefined;
    try {
      // L'API publique ne peut pas se faire passer pour le planificateur.
      const corps = require("agent-orchestrator/packages/schemas/commandes").valider("run.resume", {
        ...demande, runId: decodeURIComponent(repriseRun[1]), automatique: false,
      });
      const commande = magasinOuvert.attentes.demander(corps.runId, { ...corps, par: qui.par, canal: qui.canal });
      return json(res, 202, { commande: { id: commande.id, statut: commande.status } });
    } catch (err) { return json(res, 409, { erreur: err.message }); }
  }

  // Relancer un run en échec depuis le nœud qui a échoué : même run, même branche, le dépôt
  // revient au checkpoint d'avant ce nœud et les étapes amont gardent leurs sorties. Le nœud
  // vient du moteur, jamais du navigateur : le corps ne peut pas choisir où repartir.
  const relancerRun = req.method === "POST" && chemin.match(/^\/api\/runs\/([^/]+)\/relancer$/);
  if (relancerRun) {
    if (!acces.origineAutorisee(req.headers, PORTEE)) return json(res, 403, { erreur: "origine refusée : cette écriture ne vient pas du cockpit" });
    if (!apiPullRequests.peutFusionner(qui, LIVRAISON_AUTORISES)) return json(res, 403, { erreur: "Relance réservée à l’opérateur" });
    const s = store();
    if (!s) return json(res, 503, { erreur: "event store indisponible" });
    const demande = await corpsJson(req, res);
    if (demande === null) return undefined;
    let runId;
    try { runId = decodeURIComponent(relancerRun[1]); }
    catch { return json(res, 400, { erreur: "identifiant de run invalide" }); }
    const run = s.run(runId);
    if (!run) return json(res, 404, { erreur: "Run inconnu" });
    const echecRun = require("./echec-run");
    if (!echecRun.relanceDisponible(s)) return json(res, 503, { erreur: "Le moteur installé ne connaît pas encore la relance depuis un nœud." });
    const echec = echecRun.detailEchec(s, run, s.evenements({ runId }));
    if (!echec) return json(res, 409, { erreur: `relance refusée : le run est ${run.status}, seul un run en échec se relance` });
    if (!echec.noeud) return json(res, 409, { erreur: echec.motifNonRelancable });
    try {
      const commande = s.demanderRelance({ runId, depuis: echec.noeud, par: qui.par, canal: qui.canal });
      return json(res, 202, { commande: { id: commande.id, statut: commande.status }, depuis: echec.noeud });
    } catch (err) {
      return json(res, err.code === "RELANCE_REFUSEE" ? 409 : 400, { erreur: err.message });
    }
  }

  // La première action de phase 5 : lancer un pipeline attaché à un projet. Le cockpit
  // n'exécute rien et ne reçoit aucune clé de modèle ; il dépose une commande signée dans
  // l'event store, que le service runner consomme dans un autre conteneur.
  if (req.method === "GET" && chemin === "/api/execution") {
    const s = store();
    if (!s?.controle) return json(res, 503, { erreur: "Contrôle d’exécution indisponible" });
    return json(res, 200, { ...s.controle.etat(), autorise: apiPullRequests.peutFusionner(qui, LIVRAISON_AUTORISES) });
  }
  const annulerRun = req.method === "POST" && chemin.match(/^\/api\/runs\/([0-9a-f-]{36})\/annuler$/);
  if ((req.method === "POST" && chemin === "/api/execution/pause") || annulerRun) {
    if (!apiPullRequests.peutFusionner(qui, LIVRAISON_AUTORISES)) return json(res, 403, { erreur: "Contrôle réservé à l’opérateur" });
    const demande = await corpsJson(req, res);
    if (demande === null) return;
    const s = store();
    if (!s?.controle) return json(res, 503, { erreur: "Contrôle d’exécution indisponible" });
    if (annulerRun && !s.run(annulerRun[1])) return json(res, 404, { erreur: "Run inconnu" });
    try {
      const c = s.creerCommande({ kind: annulerRun ? "run.cancel" : "execution.pause", payload: annulerRun ? { runId: annulerRun[1] } : demande, par: qui.par, canal: qui.canal });
      return json(res, 202, { id: c.id, statut: c.status });
    } catch (err) { return json(res, 400, { erreur: err.message }); }
  }
  if (req.method === "POST" && chemin === "/api/runs") {
    if (!acces.origineAutorisee(req.headers, PORTEE)) {
      return json(res, 403, { erreur: "origine refusée : cette écriture ne vient pas du cockpit" });
    }
    const type = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
    if (type !== "application/json") {
      return json(res, 415, { erreur: "type de contenu refusé : application/json attendu" });
    }
    const magasinOuvert = store();
    if (!magasinOuvert) return json(res, 503, { erreur: `event store indisponible : ${c.magasinErreur}` });

    let brut = "";
    for await (const morceau of req) {
      brut += morceau;
      if (Buffer.byteLength(brut) > 128_000) return json(res, 413, { erreur: "corps trop gros" });
    }
    try {
      const demande = JSON.parse(brut);
      if (Object.hasOwn(demande, "demande")) {
        const etatMachines = api.machines(magasinOuvert);
        const commande = missions.demander({ store: magasinOuvert, qui, demande,
          params: { projetsDir: PROJETS, roster: equipe.rosterAvecSecours(EQUIPE_ROSTER, EQUIPE_PROFILS), affectations: equipe.lireAffectations(EQUIPE_AFFECTATIONS), financeDisponible },
          verifierBackend: plansMissions.verifierBackend({ viaParMachine: VIA_PAR_MACHINE, machines: etatMachines }),
          verifierBrouillon: (id, projectId, nature) => discussions.origineBrouillon(magasinOuvert, id, projectId, nature) });
        return json(res, 202, { commande: { id: commande.id, statut: commande.status } });
      }
      // L'équipe associée au projet pose le modèle de chaque membre (src/equipe.js). Un
      // choix explicite de la requête garde la main : clé identique écrasée, nœud nommé
      // prioritaire dans le moteur. Avec `*`, l'équipe ne servirait à rien et n'est pas
      // posée : un membre sans effet ne doit pas pouvoir faire refuser le lancement.
      const toutLeRun = Boolean(demande.llmOverrides && demande.llmOverrides["*"]);
      const equipeLancee = toutLeRun
        ? { lancement: {}, membres: {} }
        : equipe.lancementEquipe({
            roster: equipe.lireRoster(EQUIPE_ROSTER),
            affectations: equipe.lireAffectations(EQUIPE_AFFECTATIONS),
            projet: String(demande.projectId || ""),
          });
      const llmOverrides = { ...equipeLancee.lancement, ...(demande.llmOverrides || {}) };
      // Un modèle sans machine capable de le servir échouerait au premier nœud, après la
      // mise en file : autant le refuser ici, avec la raison. Une machine endormie reste
      // indisponible : lancer une tâche de développement ne réveille pas le PC.
      const etatMachines = api.machines(magasinOuvert);
      for (const [cle, llm] of Object.entries(llmOverrides)) {
        if (llm) {
          const disponibilite = catalogueModeles.disponibiliteVia(llm.via, { viaParMachine: VIA_PAR_MACHINE, machines: etatMachines });
          if (!disponibilite.utilisable) {
            const membre = equipeLancee.membres[cle] && !(demande.llmOverrides || {})[cle] ? equipeLancee.membres[cle] : null;
            const cause = membre ? `${membre} (équipe du projet) : ` : "";
            const conseil = membre ? ` Libère ${membre} du projet ou attends que la machine soit disponible.` : "";
            return json(res, 400, { erreur: `${cause}backend « ${llm.via} » indisponible : ${disponibilite.raison}.${conseil}` });
          }
        }
      }
      const commande = magasinOuvert.creerCommande({
        kind: "run.start",
        payload: {
          projectId: demande.projectId,
          pipelineIndex: demande.pipelineIndex,
          llmOverrides: Object.keys(llmOverrides).length ? llmOverrides : demande.llmOverrides,
        },
        par: qui.par,
        canal: qui.canal,
      });
      return json(res, 202, { commande: { id: commande.id, statut: commande.status } });
    } catch (err) {
      return json(res, err.code === "OBJECTIF_OCCUPE" ? 409 : 400, { erreur: err.message });
    }
  }

  // ---- lecture des runs (§10) ----
  //
  // Derrière le même contrôle d'identité que le reste : ce que le cockpit montre d'un run,
  // ce sont des prompts, des coûts et des noms de machines. Les routes et leurs paramètres
  // suivent la spec (décision 7 du 2026-09-18).
  const lecture = req.method === "GET" ? new URL(req.url, "http://cockpit") : null;

  if (lecture && lecture.pathname === "/api/avenir/objectifs") {
    const magasinOuvert = store();
    if (!magasinOuvert) return json(res, 503, { erreur: `event store indisponible : ${c.magasinErreur}` });
    const limite = Math.min(Number(lecture.searchParams.get("limite") || 100) || 100, 200);
    return json(res, 200, { attributions: api.objectifsAvenirs(magasinOuvert, { limite }) });
  }

  if (lecture && lecture.pathname.startsWith("/api/commands/")) {
    const magasinOuvert = store();
    if (!magasinOuvert) return json(res, 503, { erreur: `event store indisponible : ${c.magasinErreur}` });
    const id = decodeURIComponent(lecture.pathname.slice("/api/commands/".length));
    const commande = magasinOuvert.commande(id);
    if (!commande) return json(res, 404, { erreur: "commande inconnue" });
    return json(res, 200, {
      commande: {
        id: commande.id,
        type: commande.kind,
        statut: commande.status,
        run: commande.run_id,
        projet: commande.payload.projectId,
        creeeLe: commande.created_at,
        priseLe: commande.taken_at,
        termineeLe: commande.done_at,
        resultat: commande.resultat,
      },
    });
  }

  if (lecture && lecture.pathname.startsWith("/api/runs")) {
    const magasinOuvert = store();
    if (!magasinOuvert) return json(res, 503, { erreur: `event store indisponible : ${c.magasinErreur}` });
    const reste = lecture.pathname.slice("/api/runs".length).replace(/^\//, "");
    if (!reste) {
      const limite = Math.min(Number(lecture.searchParams.get("limite") || 20) || 20, 100);
      try {
        return json(res, 200, {
          runs: api.runs(magasinOuvert, {
            limite,
            projet: lecture.searchParams.get("project"),
            statut: lecture.searchParams.get("status"),
          }),
        });
      } catch (err) {
        // Un statut inconnu est une faute de la requête, pas une panne.
        return json(res, 400, { erreur: err.message });
      }
    }
    const detail = api.run(magasinOuvert, decodeURIComponent(reste.split("/")[0]));
    if (!detail) return json(res, 404, { erreur: "run inconnu" });
    return json(res, 200, detail);
  }

  if (lecture && lecture.pathname === "/api/machines") {
    const magasinOuvert = store();
    if (!magasinOuvert) return json(res, 503, { erreur: `event store indisponible : ${c.magasinErreur}` });
    return json(res, 200, { machines: api.machines(magasinOuvert) });
  }

  if (lecture && lecture.pathname === "/api/topology") {
    const magasinOuvert = store();
    if (!magasinOuvert) return json(res, 503, { erreur: `event store indisponible : ${c.magasinErreur}` });
    return json(res, 200, api.topologie(magasinOuvert, { projetsDir: PROJETS }));
  }

  if (lecture && lecture.pathname === "/api/usage") {
    const magasinOuvert = store();
    if (!magasinOuvert) return json(res, 503, { erreur: `event store indisponible : ${c.magasinErreur}` });
    return json(res, 200, api.usage(magasinOuvert));
  }

  if (lecture && lecture.pathname === "/api/pipelines/resultats") {
    const magasinOuvert = store();
    if (!magasinOuvert) return json(res, 503, { erreur: `event store indisponible : ${c.magasinErreur}` });
    return json(res, 200, api.resultatsPipelines(magasinOuvert));
  }

  if (lecture && lecture.pathname === "/api/modeles") {
    const magasinOuvert = store();
    if (!magasinOuvert) return json(res, 503, { erreur: `event store indisponible : ${c.magasinErreur}` });
    return json(
      res,
      200,
      catalogueModeles.lireCatalogue(CATALOGUE_MODELES, {
        viaParMachine: VIA_PAR_MACHINE,
        machines: api.machines(magasinOuvert),
      })
    );
  }

  // Le flux temps réel. Il ne rend jamais la main tant que le client écoute : la réponse
  // est tenue ouverte, et `flux.ouvrir` la referme quand la connexion tombe.
  if (lecture && lecture.pathname === "/api/stream") {
    const magasinOuvert = store();
    if (!magasinOuvert) return json(res, 503, { erreur: `event store indisponible : ${c.magasinErreur}` });
    flux.ouvrir({
      req,
      res,
      store: magasinOuvert,
      runId: lecture.searchParams.get("run"),
      apresId: Number(lecture.searchParams.get("apres") || 0) || 0,
    });
    return undefined;
  }
  return false;
}

module.exports = { traiter };
