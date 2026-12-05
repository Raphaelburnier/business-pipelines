// Cartes d'action de la barre de recherche des runs (21.1, docs/SPEC-pont-decisions-rapides.md).
// Le serveur pose une question fixe par carte au service de décision du harness et propose au
// plus une carte. Il ne déclenche rien : la carte ouvre l'écran où l'humain agit déjà.

const DELAI_MS = 3000;
const TEXTE_MAX = 500;
// Le harness rend `actionable` dès que la confiance passe son seuil, y compris pour un « non »
// très sûr : une carte demande aussi que la réponse soit plutôt « oui ».
const SCORE_MIN = 0.5;

const CARTES = Object.freeze([
  { id: "pause", titre: "Mettre les démarrages en pause", question: "Does the person want to pause or stop new agent runs from starting?" },
  { id: "echecs", titre: "Voir les runs en échec", question: "Is the person looking for failed or crashed runs?" },
  { id: "decisions", titre: "Trancher les décisions en attente", question: "Does the person want to review pending approvals or decisions?" },
  { id: "livraisons", titre: "Ouvrir les livraisons", question: "Does the person want to deploy, deliver or roll back a release?" },
]);

const repli = (message) => ({ etat: "repli", message });

/** L'adresse du harness sans barre finale, ou null si HARNESS_URL n'est pas une URL http(s). */
function baseHarness(valeur) {
  let url;
  try {
    url = new URL(valeur);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

function reponseValide(r) {
  return (
    r !== null && typeof r === "object" &&
    Number.isFinite(r.score) && r.score >= 0 && r.score <= 1 &&
    Number.isFinite(r.confidence) && typeof r.provider === "string" && typeof r.actionable === "boolean"
  );
}

/**
 * Interroge le harness pour `texte` et rend l'état à afficher : desactive (pas de HARNESS_URL),
 * repli (injoignable, arrêt actif, délai dépassé, réponse invalide), simulation (fournisseur
 * mock), carte (une carte actionnable) ou aucune.
 */
async function proposer(texte, { url, delaiMs = DELAI_MS, fetch: lireHttp = globalThis.fetch } = {}) {
  if (!url) return { etat: "desactive" };
  const base = baseHarness(url);
  if (!base) return repli("L'adresse HARNESS_URL du service de décision est invalide : recherche texte seule.");

  const signal = AbortSignal.timeout(delaiMs);
  const appel = async (chemin, corps) => {
    const init = corps === undefined
      ? { signal, headers: { accept: "application/json" } }
      : { signal, method: "POST", headers: { accept: "application/json", "content-type": "application/json" }, body: JSON.stringify(corps) };
    const reponse = await lireHttp(`${base}${chemin}`, init);
    if (!reponse.ok) throw new Error(`${chemin} a répondu ${reponse.status}`);
    return reponse.json();
  };

  let arret;
  let reponses;
  try {
    [arret, ...reponses] = await Promise.all([
      appel("/killswitch"),
      ...CARTES.map((c) => appel("/decide", { text: texte, question: c.question })),
    ]);
  } catch (err) {
    if (signal.aborted) return repli(`Le service de décision n'a pas répondu en ${delaiMs / 1000} s : recherche texte seule.`);
    return repli(`Service de décision indisponible (${err.message}) : recherche texte seule.`);
  }

  // Comme le harness : seul un `false` explicite ouvre l'arrêt d'urgence.
  if (!arret || arret.active !== false) return repli("L'arrêt d'urgence du harness est actif : aucune carte proposée.");
  if (!reponses.every(reponseValide)) return repli("Réponse du service de décision illisible : recherche texte seule.");
  if (reponses.some((r) => r.provider === "mock")) {
    return { etat: "simulation", message: "Le harness tourne sur son fournisseur de simulation : aucune carte proposée." };
  }

  let meilleure = 0;
  reponses.forEach((r, i) => {
    if (r.score > reponses[meilleure].score) meilleure = i;
  });
  const r = reponses[meilleure];
  if (!r.actionable || r.score < SCORE_MIN) return { etat: "aucune", fournisseur: r.provider };
  const { id, titre } = CARTES[meilleure];
  return { etat: "carte", fournisseur: r.provider, carte: { id, titre, score: r.score, confiance: r.confidence } };
}

module.exports = { CARTES, DELAI_MS, SCORE_MIN, TEXTE_MAX, baseHarness, proposer };
