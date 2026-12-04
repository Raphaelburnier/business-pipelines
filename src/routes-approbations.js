// Routes des approbations et des décisions, déplacées de bin/cockpit.js sans changer leur ordre ni leurs contrôles (18.19).
// `traiter` rend false quand la route n'est pas la sienne ; sinon la réponse est partie.
const acces = require("./acces");
const cockpit = require("./cockpit");
const apps = require("./apps");
const conseiller = require("./conseiller");
const approbationsRuns = require("./approbations-runs");

// Le registre des applications est relu à chaque rendu de page, pas une fois au démarrage.
//
// Lu au démarrage, ajouter une app demandait de redémarrer le conteneur. Une liste de
// liens qui exige une commande pour se mettre à jour est une liste qu'on cesse de tenir,
// et une liste fausse vaut moins que pas de liste.
//
// Ce que la relecture coûte est nul en pratique : un petit JSON, sur une page qu'un humain
// ouvre pour décider, pas une API sollicitée en boucle. Ce qu'elle aurait pu coûter, une
// panne de plus sur la page qui garde l'argent, est déjà écarté plus bas : un registre
// fautif nomme son défaut à la place de la liste et laisse le reste de la page intact.
// Décider ne dépend pas du panneau, et ne doit jamais en dépendre.
function registreApps({ APPS_DIR, PORTEE }) {
  try {
    return { apps: apps.charger({ specsDir: APPS_DIR, origines: acces.originesAutorisees(PORTEE) }), erreur: null };
  } catch (err) {
    // Se taire serait pire que dire le défaut : on croirait n'avoir rien déployé.
    return { apps: [], erreur: err.message };
  }
}

// La boîte métier et les approbations des runs du moteur (phase 5), dans une seule liste :
// la page, le conseiller et la note du vault les traitent pareil. Sans event store, ou avec
// un moteur antérieur à `approbationsOuvertes`, la boîte reste lisible seule.
function etatApprobations({ APPROVALS, PIPELINES, store }) {
  const etat = cockpit.etat({ approvalsDir: APPROVALS, pipelinesDir: PIPELINES });
  const s = store();
  if (!s || typeof s.approbationsOuvertes !== "function") return etat;
  try {
    const runs = approbationsRuns.dossiers(s);
    return { dossiers: [...etat.dossiers, ...runs], decidables: etat.decidables + runs.filter((d) => !d.tranche).length };
  } catch (err) {
    console.error(`approbations des runs illisibles : ${err.message}`);
    return etat;
  }
}

// Une panne de l'index du vault ne doit pas empêcher une décision humaine.
function approbationsAvecNotes(c) {
  const { ERREUR_CONFIGURATION_CONSEILLER, CONSEILLER_BASE } = c;
  const etat = etatApprobations(c);
  if (ERREUR_CONFIGURATION_CONSEILLER) return etat;
  try { return conseiller.etatNotes(CONSEILLER_BASE, etat); }
  catch (err) {
    console.error(`état des notes du vault illisible : ${err.message}`);
    return etat;
  }
}

async function traiter(req, res, chemin, qui, c) {
  const { APPROVALS, PIPELINES, PORTEE, CONSEILLER_BASE, json, corpsJson, store } = c;
  // Les approbations des pipelines (/decisions/pipelines, page du front) : qui signe, la
  // boîte, et les modules. Un registre de modules fautif se nomme sans empêcher de décider :
  // le panneau est un confort, décider est la raison d'être de la page.
  if (req.method === "GET" && chemin === "/api/approbations") {
    const etat = approbationsAvecNotes(c);
    return json(res, 200, {
      qui: { par: qui.par, nom: qui.nom ?? null, canal: qui.canal },
      etat,
      modules: registreApps(c),
    });
  }

  // Trancher l'approbation d'un run : une commande signée pour le runner, qui décide puis
  // reprend le run. Le cockpit n'écrit pas l'historique du moteur.
  const approbationRun = req.method === "POST" && chemin.match(/^\/api\/approbations-runs\/([0-9a-f-]{36})$/);
  if (approbationRun) {
    const magasinOuvert = store();
    if (!magasinOuvert) return json(res, 503, { erreur: `event store indisponible : ${c.magasinErreur}` });
    const demande = await corpsJson(req, res);
    if (demande === null) return undefined;
    try {
      const envoi = approbationsRuns.demander(magasinOuvert, { approbationId: approbationRun[1], demande, qui });
      // Une consigne renvoie le run au travail : rien n'est validé, pas de note au vault.
      if (envoi.decision !== "oriented") {
        try {
          conseiller.noter(CONSEILLER_BASE, approbationsRuns.dossierTranche(magasinOuvert, { ...envoi, qui }));
        } catch (err) {
          console.error(`note du vault non mise en file : ${err.message}`);
        }
      }
      return json(res, 202, { commande: { id: envoi.commande.id, statut: envoi.commande.status } });
    } catch (err) {
      if (err instanceof approbationsRuns.RefusApprobationRun) return json(res, err.code, { erreur: err.message });
      throw err;
    }
  }

  if (req.method === "GET" && req.url === "/api/etat") {
    return json(res, 200, cockpit.etat({ approvalsDir: APPROVALS, pipelinesDir: PIPELINES }));
  }

  if (req.method === "POST" && req.url === "/api/decider") {
    if (!acces.origineAutorisee(req.headers, PORTEE)) {
      return json(res, 403, { erreur: "origine refusée : cette écriture ne vient pas du cockpit" });
    }
    // Un POST de formulaire cross-site ne peut pas porter ce type de contenu sans contrôle
    // préalable CORS, et au contrôle préalable on ne répond pas. Exiger le type ferme la porte.
    const type = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
    if (type !== "application/json") {
      return json(res, 415, { erreur: "type de contenu refusé : application/json attendu" });
    }

    let brut = "";
    for await (const morceau of req) {
      brut += morceau;
      if (brut.length > 100_000) return json(res, 413, { erreur: "corps trop gros" });
    }
    let demande;
    try {
      demande = JSON.parse(brut);
    } catch {
      return json(res, 400, { erreur: "corps illisible" });
    }
    try {
      // Champs nommés un par un, jamais étalés. Le corps ne choisit ni où on écrit, ni
      // quand, ni sous quel nom : il ne dit que ce qu'il décide.
      const registre = cockpit.enregistrer({
        approvalsDir: APPROVALS,
        dossier: demande.dossier,
        empreinte: demande.empreinte,
        decisions: demande.decisions,
        reponse: demande.reponse,
        par: qui.par,
        canal: qui.canal,
      });
      // Une décision complète enlève parfois le dossier de la boîte avant cette seconde
      // lecture. Le plan gelé et le registre viennent de l'écriture que nous venons de faire,
      // ils suffisent à construire la note sans dépendre de cette boîte mutable.
      try {
        const plan = cockpit.etat({ approvalsDir: APPROVALS, pipelinesDir: PIPELINES }).dossiers.find((d) => d.dossier === demande.dossier);
        if (plan && plan.tranche) conseiller.noter(CONSEILLER_BASE, plan);
        else {
          const gel = require("./store").lirePlan(APPROVALS, demande.dossier);
          const toutesPrises = gel && (gel.actions || []).length > 0 && (gel.actions || []).every((action) =>
            (registre.decisions || []).some((decision) => decision.action_id === action.id)
          );
          if (toutesPrises && !registre.reponse) {
            const prises = new Map((registre.decisions || []).map((decision) => [decision.action_id, decision]));
            conseiller.noter(CONSEILLER_BASE, {
              dossier: demande.dossier,
              empreinte: demande.empreinte,
              appliquer_avec: null,
              tranche: true,
              actions: (gel.actions || []).map((action) => ({
                ...action,
                decision: prises.get(action.id)?.decision ?? null,
                note: prises.get(action.id)?.motif ?? null,
                decision_par: prises.get(action.id)?.par ?? null,
              })),
            });
          }
        }
      } catch (err) {
        console.error(`note du vault non mise en file : ${err.message}`);
      }
      return json(res, 200, registre);
    } catch (err) {
      // Un refus est une réponse attendue, pas une panne : il se lit dans la page.
      if (err instanceof cockpit.Refus) return json(res, 409, { erreur: err.message });
      return json(res, 500, { erreur: err.message });
    }
  }
  return false;
}

module.exports = { traiter };
