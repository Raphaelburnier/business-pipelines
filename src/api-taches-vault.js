// Routes des tâches du vault (module B). Deux publics :
// - l'agent PC (`/api/taches/vault/...`), authentifié par le jeton du pont vault, comme
//   `/api/conseiller/` ; il relaie les notes et rend les écritures ;
// - le navigateur (`GET /api/taches`, `GET /api/taches/flux`), en lecture seule ici.
//
// Le flux ne sonde rien : le cockpit sait quand l'instantané change, puisque c'est lui qui
// reçoit les notes. Il prévient les navigateurs ouverts dans le même processus.
const { EventEmitter } = require("events");
const conseiller = require("./conseiller");
const taches = require("./taches-vault");

const BATTEMENT_MS = 15_000;

/**
 * @param {{ base: string, jetonSha256: string|null, erreurConfiguration: string|null,
 *   json: Function, corpsAgent: Function, battementMs?: number }} opts
 */
function creerRouteurTaches({ base, jetonSha256, erreurConfiguration = null, json, corpsAgent, battementMs = BATTEMENT_MS }) {
  const signal = new EventEmitter();
  signal.setMaxListeners(100);
  const prevenir = (raison) => signal.emit("maj", { raison, le: new Date().toISOString() });

  const refus = (res, err) => {
    if (err instanceof taches.RefusTache) return json(res, err.code, { erreur: err.message });
    throw err;
  };

  async function agent(req, res, action) {
    if (erreurConfiguration) return json(res, 503, { erreur: `pont vault non configuré : ${erreurConfiguration}` });
    if (!conseiller.jetonValide(req.headers, jetonSha256)) return json(res, 401, { erreur: "jeton du pont vault absent ou faux" });
    const ecriture = action.match(/^ecritures\/(\d+)$/);
    if (req.method === "GET" && action === "ecritures") {
      return json(res, 200, { ecritures: taches.ecrituresEnAttente(base) });
    }
    const traitement =
      req.method === "PUT" && action === "notes" ? (corps) => [taches.recevoirNote(base, corps.note), "note"]
        : req.method === "DELETE" && action === "notes" ? (corps) => {
          const r = taches.retirerNote(base, corps.chemin);
          return [r, r.retiree ? "retrait" : null];
        }
          : req.method === "PUT" && action === "" ? (corps) => [taches.remplacerInventaire(base, corps.notes), "inventaire"]
            : req.method === "POST" && ecriture ? (corps) => [taches.rendreEcriture(base, Number(ecriture[1]), corps.resultat, Date.now(), corps.empreinte ?? null), "ecriture"]
              : null;
    if (!traitement) return json(res, 404, { erreur: "route inconnue" });
    // Un inventaire porte toutes les tâches : plus large qu'une note seule.
    const corps = await corpsAgent(req, res, action === "" ? 8_000_000 : 400_000);
    if (corps === null) return undefined;
    try {
      const [resultat, raison] = traitement(corps);
      if (raison) prevenir(raison);
      return json(res, 200, resultat);
    } catch (err) {
      return refus(res, err);
    }
  }

  function flux(req, res) {
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write(": flux des tâches ouvert\n\n");
    const envoyer = (maj) => res.write(`event: taches.maj\ndata: ${JSON.stringify(maj)}\n\n`);
    const battement = setInterval(() => res.write(": battement\n\n"), battementMs);
    signal.on("maj", envoyer);
    const fermer = () => {
      clearInterval(battement);
      signal.off("maj", envoyer);
    };
    req.on("close", fermer);
    res.on("close", fermer);
  }

  async function router(req, res, chemin) {
    if (chemin === "/api/taches/vault" || chemin.startsWith("/api/taches/vault/")) {
      await agent(req, res, chemin.slice("/api/taches/vault".length).replace(/^\//, ""));
      return true;
    }
    if (chemin === "/api/taches" && req.method === "GET") {
      if (erreurConfiguration) json(res, 503, { erreur: `pont vault non configuré : ${erreurConfiguration}` });
      else json(res, 200, { taches: taches.lister(base) });
      return true;
    }
    if (chemin === "/api/taches/flux" && req.method === "GET") {
      flux(req, res);
      return true;
    }
    return false;
  }

  return { router, prevenir, signal };
}

module.exports = { creerRouteurTaches };
