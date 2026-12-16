// Routes de la page d'analyse (lot 22.1). `traiter` rend false quand la route n'est pas la
// sienne ; sinon la réponse est partie.
//
// Écriture du PC (22.2) : /ingest reçoit les lots du collecteur, avec le jeton qui pousse déjà
// le quota (/api/quota/claude). Le jeton est contrôlé avant toute lecture du corps.
//
// Lecture : /schema et /query synchronisent d'abord l'event store si la dernière ingestion
// date de plus d'une minute, pour qu'un rechargement montre le dernier run sans bouton.
const path = require("path");
const apiPullRequests = require("./api-pull-requests");
const { Telemetrie, RefusRequete } = require("./analytics/telemetrie");
const demo = require("./analytics/demo");
const lotPc = require("./analytics/lot-pc");
const conseiller = require("./conseiller");

let telemetrie = null;
let erreurOuverture = null;

function ouvrir(c) {
  if (telemetrie || erreurOuverture) return telemetrie;
  // Le fichier que le cockpit a réellement ouvert, même quand le chemin vient du défaut du moteur.
  const eventStore = c.ENV.ORCH_EVENT_STORE || c.store()?.chemin || null;
  const dossier = eventStore ? path.dirname(eventStore) : path.join(c.RACINE, "etat");
  try {
    telemetrie = new Telemetrie({ fichier: c.ENV.COCKPIT_TELEMETRIE || path.join(dossier, "telemetry.db"), eventStore });
  } catch (err) {
    erreurOuverture = err.message;
    console.error(`base d'analyse indisponible : ${err.message}`);
  }
  return telemetrie;
}

async function traiter(req, res, chemin, qui, c) {
  if (!chemin.startsWith("/api/analytics/")) return false;
  const { json, corpsJson } = c;
  if (chemin === "/api/analytics/ingest") {
    if (!conseiller.jetonValide(req.headers, c.QUOTA_JETON_SHA256)) return json(res, 401, { erreur: "jeton du PC absent ou faux" });
    if (req.method !== "POST") return json(res, 405, { erreur: "méthode non prise en charge" });
  }
  const t = ouvrir(c);
  if (!t) return json(res, 503, { erreur: `base d'analyse indisponible : ${erreurOuverture}` });

  if (chemin === "/api/analytics/ingest") {
    // 500 lignes d'environ 600 octets : 1 Mo laisse de la marge sans ouvrir la porte à un envoi massif.
    const corps = await c.corpsAgent(req, res, 1_000_000);
    if (corps === null) return undefined;
    try {
      const lot = lotPc.validerLot(corps);
      return json(res, 202, { recues: lot.lignes.length, ecrites: t.ingererLot(lot) });
    } catch (err) {
      if (err instanceof lotPc.RefusLot) return json(res, 400, { erreur: err.message });
      throw err;
    }
  }

  if (chemin === "/api/analytics/schema" && req.method === "GET") {
    t.synchroniserSiAncien();
    return json(res, 200, { ...t.schema(), operateur: apiPullRequests.peutFusionner(qui, c.LIVRAISON_AUTORISES) });
  }
  if (chemin === "/api/analytics/query" && req.method === "POST") {
    const demande = await corpsJson(req, res, 16_000);
    if (demande === null) return undefined;
    t.synchroniserSiAncien();
    try {
      return json(res, 200, t.requete(demande));
    } catch (err) {
      if (err instanceof RefusRequete) return json(res, 400, { erreur: err.message });
      throw err;
    }
  }
  if (chemin === "/api/analytics/sync" && req.method === "POST") {
    const demande = await corpsJson(req, res, 1_000);
    if (demande === null) return undefined;
    return json(res, 200, { synchronisation: t.synchroniser(), ingestion: t.schema().ingestion });
  }
  if (chemin === "/api/analytics/demo" && req.method === "POST") {
    if (!apiPullRequests.peutFusionner(qui, c.LIVRAISON_AUTORISES)) return json(res, 403, { erreur: "Données de démo réservées à l'opérateur" });
    const demande = await corpsJson(req, res, 1_000);
    if (demande === null) return undefined;
    if (demande.action === "purger") return json(res, 200, { retirees: t.purgerDemo() });
    if (demande.action === "charger") {
      t.purgerDemo();
      return json(res, 200, { chargees: t.chargerDemo(demo.generer()) });
    }
    return json(res, 400, { erreur: "action attendue : charger ou purger" });
  }
  return json(res, 405, { erreur: "méthode ou route d'analyse non prise en charge" });
}

module.exports = { traiter };
