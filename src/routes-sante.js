// Routes de santé du cockpit, déplacées de bin/cockpit.js sans changer leur ordre ni leurs contrôles (18.19).
// `traiter` rend false quand la route n'est pas la sienne ; sinon la réponse est partie.
const path = require("path");

const etatsSanteJournalises = new Map();
function journaliserSante(sante, correlationId) {
  const codes = Object.fromEntries(Object.entries(sante.composants).map(([k, v]) => [k, v.code]));
  const signature = JSON.stringify(codes);
  if (etatsSanteJournalises.get(sante.portee) === signature) return;
  etatsSanteJournalises.set(sante.portee, signature);
  console.log(JSON.stringify({ event: "plateforme.sante", niveau: sante.ok ? "info" : "warn", correlationId, portee: sante.portee, codes }));
}

async function traiter(req, res, chemin, qui, c) {
  const { ENV, RACINE, json } = c;
  if (req.method === "GET" && chemin === "/api/sante") {
    const sante = require("./sante-plateforme").sonderPlateforme({ fichier: ENV.ORCH_EVENT_STORE,
      plateforme: ENV.COCKPIT_SANTE_PLATEFORME === "1", release: path.join(RACINE, ".release") });
    const id = require("node:crypto").randomUUID(); res.setHeader("X-Request-Id", id);
    journaliserSante(sante, id);
    res.setHeader("Cache-Control", "no-store");
    return json(res, sante.ok ? 200 : 503, sante);
  }
  return false;
}

async function locale(req, res, c) {
  const { json } = c;
  // Seule information anonyme : disponibilité locale, sans identité ni détail d'état.
  // Une identité envoyée par TCP reste refusée sur toutes les routes /api/.
  if (req.method === "GET" && req.url.split("?")[0] === "/sante" &&
      (req.viaSocketTailscale === true || ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress))) {
    const id = require("node:crypto").randomUUID(); res.setHeader("X-Request-Id", id);
    const etat = require("./sante-plateforme").sonderBase(c.ENV.ORCH_EVENT_STORE);
    journaliserSante({ ok: etat.ok, portee: "locale", composants: { etat } }, id);
    return json(res, etat.ok ? 200 : 503, { ok: etat.ok });
  }
  return false;
}

module.exports = { traiter, locale };
