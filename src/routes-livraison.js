// Routes des PR et de la livraison, déplacées de bin/cockpit.js sans changer leur ordre ni leurs contrôles (18.19).
// `traiter` rend false quand la route n'est pas la sienne ; sinon la réponse est partie.
const acces = require("./acces");
const apiLivraison = require("./api-livraison");
const apiPullRequests = require("./api-pull-requests");
const observation = require("./observation");
const path = require("path");

async function traiter(req, res, chemin, qui, c) {
  const { PORTEE, LIVRAISON_PROPOSITION, LIVRAISON_AUTORISES, PULL_REQUESTS, json, corpsJson, store } = c;
  // ---- PR GitHub : relevé du publieur, fusion par commande signée ----
  if (chemin === "/api/pull-requests" || chemin === "/api/pull-requests/fusions" || chemin === "/api/pull-requests/ci-relances") {
    const magasinOuvert = store();
    if (!magasinOuvert) return json(res, 503, { erreur: `event store indisponible : ${c.magasinErreur}` });
    const contexte = { store: magasinOuvert, instantaneFichier: PULL_REQUESTS, autorisesFichier: LIVRAISON_AUTORISES, qui };
    if (req.method === "GET" && chemin === "/api/pull-requests") return json(res, 200, apiPullRequests.etat(contexte));
    if (req.method === "POST" && chemin === "/api/pull-requests/fusions") {
      const demande = await corpsJson(req, res);
      if (demande === null) return undefined;
      try {
        const commande = apiPullRequests.demander({ ...contexte, demande });
        return json(res, 202, { commande: { id: commande.id, statut: commande.status } });
      } catch (err) {
        if (err instanceof apiPullRequests.RefusPullRequest) return json(res, err.code, { erreur: err.message });
        throw err;
      }
    }
    if (req.method === "POST" && chemin === "/api/pull-requests/ci-relances") {
      const demande = await corpsJson(req, res);
      if (demande === null) return undefined;
      try {
        const commande = apiPullRequests.demanderRelanceCI({ ...contexte, demande });
        return json(res, 202, { commande: { id: commande.id, statut: commande.status } });
      } catch (err) {
        if (err instanceof apiPullRequests.RefusPullRequest) return json(res, err.code, { erreur: err.message });
        throw err;
      }
    }
    return json(res, 405, { erreur: "méthode non prise en charge" });
  }

  // Ce que feraient la fusion et la livraison automatiques (docs/SPEC-livraison-automatique.md,
  // phase 1). Lecture seule : null tant que le service concerné n'a rien écrit.
  if (req.method === "GET" && chemin === "/api/observation") {
    const dossier = path.dirname(LIVRAISON_PROPOSITION);
    return json(res, 200, {
      livraison: observation.lire(path.join(dossier, "observation-livraison.json")),
      fusion: observation.lire(path.join(dossier, "observation-fusion.json")),
    });
  }

  // ---- livraison du cockpit (docs/SPEC-livraison.md, §6) ----
  if (req.method === "GET" && chemin === "/api/livraison") {
    const magasinOuvert = store();
    if (!magasinOuvert) return json(res, 503, { erreur: `event store indisponible : ${c.magasinErreur}` });
    return json(
      res,
      200,
      apiLivraison.etat({ store: magasinOuvert, propositionFichier: LIVRAISON_PROPOSITION, autorisesFichier: LIVRAISON_AUTORISES, qui })
    );
  }

  // Le cockpit ne livre rien : il dépose une commande signée que le service livreur prend.
  // Mêmes contrôles d'écriture que pour un run, plus l'identité tailnet autorisée.
  if (req.method === "POST" && chemin === "/api/livraisons") {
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
      if (brut.length > 20_000) return json(res, 413, { erreur: "corps trop gros" });
    }
    let demande;
    try {
      demande = JSON.parse(brut);
    } catch {
      return json(res, 400, { erreur: "JSON illisible" });
    }
    try {
      const commande = apiLivraison.demander({
        store: magasinOuvert,
        demande,
        propositionFichier: LIVRAISON_PROPOSITION,
        autorisesFichier: LIVRAISON_AUTORISES,
        qui,
      });
      return json(res, 202, { commande: { id: commande.id, statut: commande.status } });
    } catch (err) {
      if (err instanceof apiLivraison.RefusLivraison) return json(res, err.code, { erreur: err.message });
      return json(res, 400, { erreur: err.message });
    }
  }
  return false;
}

module.exports = { traiter };
