// Routes de l'équipe et des pipelines, déplacées de bin/cockpit.js sans changer leur ordre ni leurs contrôles (18.19).
// `traiter` rend false quand la route n'est pas la sienne ; sinon la réponse est partie.
const api = require("./api-lecture");
const apiPullRequests = require("./api-pull-requests");
const equipe = require("./equipe");
const pipelinesNoms = require("./pipelines-noms");
const rattachements = require("./rattachements");
const { dossierRegistre } = require("agent-orchestrator/src/registre");

async function traiter(req, res, chemin, qui, c) {
  const { DURCISSEMENT, LIVRAISON_AUTORISES, PROJETS, EQUIPE_ROSTER, EQUIPE_AFFECTATIONS, EQUIPE_PROFILS, EQUIPE_PHOTOS, PIPELINES_NOMS, EQUIPE_BENCHMARKS, DEPOT_COCKPIT, json, corpsJson, store } = c;
  const lecture = req.method === "GET" ? new URL(req.url, "http://cockpit") : null;

  if (lecture && lecture.pathname === "/api/equipe") {
    try {
      // Sans event store, la page montre quand même l'équipe et ses affectations.
      const magasinOuvert = store();
      return json(
        res,
        200,
        equipe.etat({
          roster: equipe.lireRoster(EQUIPE_ROSTER),
          affectations: equipe.lireAffectations(EQUIPE_AFFECTATIONS),
          profils: equipe.lireProfils(EQUIPE_PROFILS),
          benchmarks: equipe.lireBenchmarks(EQUIPE_BENCHMARKS),
          dossierPhotos: EQUIPE_PHOTOS,
          store: magasinOuvert,
          projets: api.lireFiches(PROJETS).fiches.map((f) => f.id),
        })
      );
    } catch (err) {
      return json(res, 500, { erreur: err.message });
    }
  }

  const photoEquipe = lecture && lecture.pathname.match(/^\/api\/equipe\/photos\/([a-z][a-z0-9-]{0,39})$/);
  if (photoEquipe) {
    const photo = equipe.lirePhoto(EQUIPE_PHOTOS, photoEquipe[1]);
    if (!photo) return json(res, 404, { erreur: "pas de photo" });
    res.writeHead(200, { "Content-Type": photo.type, "Content-Length": photo.octets.length, ...DURCISSEMENT });
    return res.end(photo.octets);
  }

  if (req.method === "POST" && chemin === "/api/equipe/profil") {
    // Une photo redimensionnée par la page pèse quelques dizaines de ko ; 600 ko de JSON
    // laissent la place au base64 d'une image de 400 ko au plus.
    const corps = await corpsJson(req, res, 600_000);
    if (!corps) return undefined;
    try {
      const erreur = equipe.ecrireProfil({
        fichier: EQUIPE_PROFILS,
        dossierPhotos: EQUIPE_PHOTOS,
        roster: equipe.lireRoster(EQUIPE_ROSTER),
        agent: corps.agent,
        nom: corps.nom,
        photo: corps.photo,
        secours: corps.secours,
        par: qui.par,
      });
      if (erreur) return json(res, 400, { erreur });
      return json(res, 200, { ok: true });
    } catch (err) {
      return json(res, 500, { erreur: err.message });
    }
  }

  if (lecture && lecture.pathname === "/api/pipelines") {
    try {
      // Sans event store, la page nomme quand même les pipelines du registre et des fiches.
      const magasinOuvert = store();
      return json(res, 200, {
        pipelines: pipelinesNoms.liste({
          fichier: PIPELINES_NOMS,
          registre: dossierRegistre(),
          fiches: api.lireFiches(PROJETS).fiches,
          runs: magasinOuvert ? api.runs(magasinOuvert, { limite: 1000 }) : [],
        }),
        projets: api.lireFiches(PROJETS).fiches.map((f) => ({ id: f.id, nom: f.name })),
        peutRattacher: apiPullRequests.peutFusionner(qui, LIVRAISON_AUTORISES),
        rattachements: rattachements.etat(magasinOuvert),
      });
    } catch (err) {
      return json(res, 500, { erreur: err.message });
    }
  }

  if (req.method === "POST" && chemin === "/api/pipelines/rattacher") {
    const corps = await corpsJson(req, res);
    if (!corps) return undefined;
    try {
      const commande = rattachements.demander({
        store: store(),
        projetsDir: PROJETS,
        dossierRegistre: dossierRegistre(),
        depot: DEPOT_COCKPIT,
        autorise: apiPullRequests.peutFusionner(qui, LIVRAISON_AUTORISES),
        qui,
        demande: corps,
      });
      return json(res, 202, { commande: { id: commande.id, statut: commande.status } });
    } catch (err) {
      if (err instanceof rattachements.RefusRattachement) return json(res, err.code, { erreur: err.message });
      return json(res, 500, { erreur: err.message });
    }
  }

  if (req.method === "POST" && chemin === "/api/pipelines/nom") {
    const corps = await corpsJson(req, res);
    if (!corps) return undefined;
    try {
      const erreur = pipelinesNoms.renommer({ fichier: PIPELINES_NOMS, pipeline: corps.pipeline, nom: corps.nom === undefined ? null : corps.nom, par: qui.par });
      if (erreur) return json(res, 400, { erreur });
      return json(res, 200, { ok: true });
    } catch (err) {
      return json(res, 500, { erreur: err.message });
    }
  }

  if (req.method === "POST" && chemin === "/api/equipe/affectations") {
    const corps = await corpsJson(req, res);
    if (!corps) return undefined;
    try {
      const erreur = equipe.affecter({
        fichier: EQUIPE_AFFECTATIONS,
        roster: equipe.lireRoster(EQUIPE_ROSTER),
        agents: corps.agents,
        projet: corps.projet === undefined ? null : corps.projet,
        par: qui.par,
      });
      if (erreur) return json(res, 400, { erreur });
      return json(res, 200, { ok: true });
    } catch (err) {
      return json(res, 500, { erreur: err.message });
    }
  }
  return false;
}

module.exports = { traiter };
