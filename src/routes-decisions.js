// Route des cartes d'action rapides (21.1). Lecture seule : elle n'écrit rien et ne modifie
// jamais l'arrêt d'urgence du harness. `traiter` rend false quand la route n'est pas la sienne.

const decisionsRapides = require("./decisions-rapides");

async function traiter(req, res, chemin, _qui, c) {
  if (chemin !== "/api/decisions-rapides") return false;
  const { ENV, json } = c;
  if (req.method !== "GET") return json(res, 405, { erreur: "méthode non prise en charge" });
  const texte = (new URL(req.url, "http://cockpit.local").searchParams.get("q") ?? "").trim();
  if (!texte) return json(res, 400, { erreur: "paramètre q absent" });
  if (texte.length > decisionsRapides.TEXTE_MAX) return json(res, 400, { erreur: `q dépasse ${decisionsRapides.TEXTE_MAX} caractères` });
  return json(res, 200, await decisionsRapides.proposer(texte, { url: ENV.HARNESS_URL }));
}

module.exports = { traiter };
