// Routes des tâches du vault (module B). Deux publics :
// - l'agent PC (`/api/taches/vault/...`), authentifié par le jeton du pont vault, comme
//   `/api/conseiller/` ; il relaie les notes et rend les écritures ;
// - le navigateur : `GET /api/taches`, `GET /api/taches/flux`, et les actions du Planning
//   (module C) : ordre des priorités, lancement fail-closed, recette validée.
//
// Le flux ne sonde rien : le cockpit sait quand l'instantané change, puisque c'est lui qui
// reçoit les notes. Il prévient les navigateurs ouverts dans le même processus.
const { EventEmitter } = require("events");
const conseiller = require("./conseiller");
const taches = require("./taches-vault");
const planning = require("./taches-planning");

const BATTEMENT_MS = 15_000;
// L'agent PC attend les contrôles par une requête gardée ouverte : il ne relit rien entre deux.
const ATTENTE_CONTROLE_MS = 25_000;

/**
 * `planning` est facultatif : sans lui, seules la synchronisation et la lecture sont servies.
 * @param {{ base: string, jetonSha256: string|null, erreurConfiguration: string|null,
 *   json: Function, corpsAgent: Function, battementMs?: number, attenteControleMs?: number,
 *   planning?: { store: () => any, corpsJson: Function, origineAutorisee: (req: any) => boolean,
 *     operateur: (qui: any) => boolean, planificateur: any, planification: (store: any) => any,
 *     delaiControleMs?: number } }} opts
 */
function creerRouteurTaches({ base, jetonSha256, erreurConfiguration = null, json, corpsAgent, battementMs = BATTEMENT_MS,
  attenteControleMs = ATTENTE_CONTROLE_MS, planning: dependances = null }) {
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
    const controle = action.match(/^controles\/(\d+)$/);
    if (req.method === "GET" && action === "ecritures") {
      return json(res, 200, { ecritures: taches.ecrituresEnAttente(base) });
    }
    if (req.method === "GET" && action === "controles") return attendreControles(req, res);
    const traitement =
      req.method === "PUT" && action === "notes" ? (corps) => [taches.recevoirNote(base, corps.note), "note"]
        : req.method === "DELETE" && action === "notes" ? (corps) => {
          const r = taches.retirerNote(base, corps.chemin);
          return [r, r.retiree ? "retrait" : null];
        }
          : req.method === "PUT" && action === "" ? (corps) => [taches.remplacerInventaire(base, corps.notes), "inventaire"]
            : req.method === "POST" && ecriture ? (corps) => [taches.rendreEcriture(base, Number(ecriture[1]), corps.resultat, Date.now(), corps.empreinte ?? null), "ecriture"]
              : req.method === "POST" && controle ? (corps) => {
                const r = taches.rendreControle(base, Number(controle[1]), corps.resultat);
                signal.emit(`controle:${r.seq}`);
                return [r, null];
              }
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

  // Rend les contrôles en attente tout de suite, ou dès qu'un lancement en demande un, ou une
  // liste vide après l'attente. L'agent rappelle aussitôt : un contrôle arrive en moins d'une
  // seconde, sans trafic quand personne ne lance rien.
  function attendreControles(req, res) {
    const enAttente = taches.controlesEnAttente(base);
    if (enAttente.length) return json(res, 200, { controles: enAttente });
    let fini = false;
    const finir = () => {
      if (fini) return;
      fini = true;
      clearTimeout(minuterie);
      signal.off("controle", finir);
      if (!res.writableEnded && !res.destroyed) json(res, 200, { controles: taches.controlesEnAttente(base) });
    };
    const minuterie = setTimeout(finir, attenteControleMs);
    signal.on("controle", finir);
    req.on("close", () => {
      fini = true;
      clearTimeout(minuterie);
      signal.off("controle", finir);
    });
    return undefined;
  }

  // ---------- actions du Planning (module C) ----------

  async function action(req, res, chemin, qui) {
    if (!dependances) return json(res, 503, { erreur: "Planning du vault non branché sur ce cockpit" });
    if (erreurConfiguration) return json(res, 503, { erreur: `pont vault non configuré : ${erreurConfiguration}` });
    if (!dependances.origineAutorisee(req)) return json(res, 403, { erreur: "origine refusée : cette écriture ne vient pas du cockpit" });
    const magasin = dependances.store();
    if (!magasin) return json(res, 503, { erreur: "event store indisponible" });
    const lancement = chemin.match(/^\/api\/taches\/(T-\d{4,6})\/lancer$/);
    const recette = chemin.match(/^\/api\/taches\/(T-\d{4,6})\/recette$/);
    // Les trois actions écrivent dans les notes, l'ordre des priorités compris.
    if (!dependances.operateur(qui)) return json(res, 403, { erreur: "Action réservée à l'opérateur identifié par le tailnet" });
    const corps = await dependances.corpsJson(req, res);
    if (corps === null) return undefined;
    try {
      if (chemin === "/api/taches/priorites") {
        const r = planning.ordonner(base, corps.ordre);
        if (r.ecrites) prevenir("priorites");
        return json(res, 200, r);
      }
      if (recette) {
        const r = planning.validerRecette(base, recette[1], corps.empreinte);
        prevenir("recette");
        return json(res, 200, r);
      }
      const r = await planning.lancer({ base, store: magasin, id: lancement[1], empreinte: corps.empreinte, qui,
        planificateur: dependances.planificateur, planification: dependances.planification(magasin), signal,
        delaiControleMs: dependances.delaiControleMs });
      prevenir("lancement");
      return json(res, 202, r);
    } catch (err) {
      if (err instanceof planning.RefusLancement || err instanceof taches.RefusTache) return json(res, err.code, { erreur: err.message });
      throw err;
    }
  }

  /** Les tâches et, si l'event store est là, l'état de leur dernier lancement. */
  function listerAvecSuivi() {
    const magasin = dependances ? dependances.store() : null;
    const parTache = magasin ? planning.suivis(magasin) : new Map();
    return taches.lister(base).map(({ cockpitEcrit: _ecrit, ...t }) => {
      const s = parTache.get(t.id) ?? null;
      return { ...t, lancement: s ? { actif: planning.actif(s), runId: s.runId, runStatut: s.runStatut, commandeStatut: s.commandeStatut, livraison: s.livraison } : null };
    });
  }

  /**
   * Écrit les transitions de statut dans les notes, à intervalle. Lecture des bases locales
   * seulement : le vault n'est jamais relu, et une note ne change que sur une vraie transition.
   */
  function demarrerReconciliation(intervalleMs = 15_000) {
    if (!dependances || erreurConfiguration) return () => {};
    const tour = () => {
      try {
        const magasin = dependances.store();
        if (magasin && planning.reconcilier({ base, store: magasin }).length) prevenir("transition");
      } catch (err) {
        console.error(`réconciliation des tâches : ${err.message}`);
      }
    };
    const minuterie = setInterval(tour, intervalleMs);
    minuterie.unref?.();
    return () => clearInterval(minuterie);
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

  async function router(req, res, chemin, qui = null) {
    if (chemin === "/api/taches/vault" || chemin.startsWith("/api/taches/vault/")) {
      await agent(req, res, chemin.slice("/api/taches/vault".length).replace(/^\//, ""));
      return true;
    }
    if (chemin === "/api/taches" && req.method === "GET") {
      if (erreurConfiguration) json(res, 503, { erreur: `pont vault non configuré : ${erreurConfiguration}` });
      else json(res, 200, { taches: listerAvecSuivi() });
      return true;
    }
    if (req.method === "POST" && (chemin === "/api/taches/priorites" || /^\/api\/taches\/T-\d{4,6}\/(lancer|recette)$/.test(chemin))) {
      await action(req, res, chemin, qui);
      return true;
    }
    if (chemin === "/api/taches/flux" && req.method === "GET") {
      flux(req, res);
      return true;
    }
    return false;
  }

  return { router, prevenir, signal, demarrerReconciliation };
}

module.exports = { creerRouteurTaches };
