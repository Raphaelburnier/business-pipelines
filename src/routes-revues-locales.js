const conseiller = require("./conseiller");
const contrat = require("./revue-locale");
const prs = require("./pull-requests");
const droits = require("./api-pull-requests");
const acces = require("./acces");
function instantane(c) {
  const s = prs.lireInstantane(c.PULL_REQUESTS);
  const age = s ? Date.now() - Date.parse(s.releveLe) : Infinity;
  return { s, frais: age >= -60000 && age <= 600000 };
}
async function traiter(req, res, chemin, qui, c) {
  if (!chemin.startsWith("/api/revues-locales")) return false;
  const { json } = c;
  const active =
    c.ENV.REVUE_LOCALE_ACTIVE === "1" && !c.ERREUR_CONFIGURATION_CONSEILLER;
  if (chemin === "/api/revues-locales/etat" && req.method === "GET") {
    const pc = active ? conseiller.etatRevuePc(c.CONSEILLER_BASE) : null;
    return json(res, 200, {
      active: Boolean(active),
      available: pc?.disponible ?? false,
      ...contrat.FIXE,
      pcVuLe: pc?.pcVuLe ?? null,
      reason: !active
        ? "Revue locale désactivée."
        : pc?.disponible
          ? null
          : "PC, client ou modèle attendu indisponible.",
    });
  }
  if (chemin === "/api/revues-locales" && req.method === "POST") {
    if (!droits.peutFusionner(qui, c.LIVRAISON_AUTORISES))
      return json(res, 403, { erreur: "Revue réservée à l'opérateur." });
    if (!acces.origineAutorisee(req.headers, c.PORTEE))
      return json(res, 403, { erreur: "Origine refusée." });
    if (!active) return json(res, 409, { erreur: "Revue locale désactivée." });
    if (!conseiller.etatRevuePc(c.CONSEILLER_BASE).disponible)
      return json(res, 503, {
        erreur: "PC, client ou modèle attendu indisponible.",
      });
    const body = await c.corpsJson(req, res, 2000);
    if (body === null) return undefined;
    if (
      !body ||
      Object.keys(body).sort().join(",") !== "depot,pr" ||
      typeof body.depot !== "string" ||
      !Number.isSafeInteger(body.pr) ||
      body.pr < 1
    )
      return json(res, 400, { erreur: "Dépôt et numéro de PR attendus." });
    const { s, frais } = instantane(c);
    if (!frais)
      return json(res, 409, {
        erreur: "Relevé des PR périmé ; attendre le publieur.",
      });
    const depot = s.depots?.find((d) => d.depot === body.depot);
    const pr = depot?.ouvertes?.find((p) => p.numero === body.pr);
    if (!pr) return json(res, 404, { erreur: "Dépôt ou PR non enregistré." });
    const charge = {
      ...contrat.FIXE,
      depot: depot.depot,
      pr: pr.numero,
      base_sha: pr.baseSha,
      head_sha: pr.sha,
    };
    try {
      contrat.charge(charge);
    } catch {
      return json(res, 409, {
        erreur: "Révisions Git absentes ou invalides dans le relevé.",
      });
    }
    return json(res, 202, conseiller.demanderRevue(c.CONSEILLER_BASE, charge));
  }
  const match = chemin.match(/^\/api\/revues-locales\/([1-9][0-9]*)$/);
  if (match && req.method === "GET") {
    if (c.ERREUR_CONFIGURATION_CONSEILLER)
      return json(res, 503, { erreur: "Pont du PC non configuré." });
    const t = conseiller.lireRevue(c.CONSEILLER_BASE, Number(match[1]));
    if (!t) return json(res, 404, { erreur: "Revue inconnue." });
    const { s, frais } = instantane(c);
    const pr = s?.depots
      ?.find((d) => d.depot === t.charge.depot)
      ?.ouvertes?.find((p) => p.numero === t.charge.pr);
    return json(res, 200, {
      ...t,
      perime:
        !frais ||
        !pr ||
        pr.sha !== t.charge.head_sha ||
        pr.baseSha !== t.charge.base_sha,
    });
  }
  return json(res, 405, { erreur: "Route ou méthode non prise en charge." });
}
module.exports = { traiter };
