// Routes du quota et des réserves, déplacées de bin/cockpit.js sans changer leur ordre ni leurs contrôles (18.19).
// `traiter` rend false quand la route n'est pas la sienne ; sinon la réponse est partie.
const apiPullRequests = require("./api-pull-requests");
const conseiller = require("./conseiller");
const quota = require("./quota");

async function traiter(req, res, chemin, qui, c) {
  const { LIVRAISON_AUTORISES, QUOTA_JETON_SHA256, json, corpsJson, corpsAgent, store } = c;
  // Le quota Claude du PC : un snapshot par mesure, le même événement que celui du moteur.
  if (chemin === "/api/quota/claude") {
    if (!conseiller.jetonValide(req.headers, QUOTA_JETON_SHA256)) {
      return json(res, 401, { erreur: "jeton du PC absent ou faux" });
    }
    if (req.method !== "POST") return json(res, 405, { erreur: "méthode non prise en charge" });
    const corps = await corpsAgent(req, res, 10_000);
    if (corps === null) return undefined;
    const magasinOuvert = store();
    if (!magasinOuvert) return json(res, 503, { erreur: `event store indisponible : ${c.magasinErreur}` });
    try {
      const snapshot = quota.snapshotClaude(corps);
      magasinOuvert.emettre({ type: "runtime.quota_snapshot", payload: snapshot });
      return json(res, 202, { observeLe: snapshot.observeLe });
    } catch (err) {
      if (err instanceof quota.RefusQuota) return json(res, 400, { erreur: err.message });
      throw err;
    }
  }
  if (["GET", "POST"].includes(req.method) && ["/api/quota/reserve-claude", "/api/quota/reserve-codex"].includes(chemin)) {
    const runtime = chemin.endsWith('codex') ? 'codex' : 'claude';
    const autorise = apiPullRequests.peutFusionner(qui, LIVRAISON_AUTORISES);
    if (req.method === "POST" && !autorise) return json(res, 403, { erreur: "Réglage réservé à l’opérateur" });
    const s = store();
    if (!s?.reserveQuota) return json(res, 503, { erreur: "Réserve de quota indisponible" });
    if (req.method === "GET") return json(res, 200, s.reserveQuota.vue(autorise, Date.now(), runtime));
    const demande = await corpsJson(req, res);
    if (demande === null) return;
    try {
      const signature = require('./signature-commandes');
      const configuration = require('agent-orchestrator/packages/schemas/quota-reserve').configurationReserve.parse(demande);
      const payload = runtime === 'codex' ? { ...configuration, runtime } : configuration;
      const c = s.creerCommande({ kind: "quota.reserve.set", payload, par: qui.par, canal: qui.canal,
        signer: signature.signataire(signature.cleEnv(), 'quota.reserve.set') });
      return json(res, 202, { id: c.id, statut: c.status });
    } catch (err) { return json(res, 400, { erreur: err.message }); }
  }
  return false;
}

module.exports = { traiter };
