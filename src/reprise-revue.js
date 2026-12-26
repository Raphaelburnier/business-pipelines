// Reprise automatique de la revue Claude d'une PR quand un quota ou une panne l'a arrêtée.
//
// Le job de revue ne dit pas si c'est un quota : l'action masque l'erreur et le motif publié est
// `provider_error`. La réponse vient donc des mesures de quota que le PC envoie au cockpit, qui
// portent sur le même compte. Fenêtre épuisée : la revue repart après sa réinitialisation.
// Aucune autre IA ne prend le relais. Le gate ne change pas : il lit le nouveau verdict.
const { FENETRE_QUOTA_MS } = require("agent-orchestrator/src/quota-reprise");
const { SHA, pages } = require("./github-merge-gates");

const WORKFLOW = "claude-code-review.yml";
// Une revue négative, partielle ou refusée pour sa taille porte un autre motif : jamais relancée.
const MOTIF = /Motif : (quota|provider_error)\./;
const RELANCES_MAX = 3;
const PANNE_MS = 30 * 60_000;
const MARGE_RESET_MS = 60_000;
const MESURE_VOISINE_MS = 15 * 60_000;
const EPUISE = 95;
// La fenêtre Opus n'arrête pas la revue, faite avec Sonnet.
const FENETRES = new Set(["five_hour", "seven_day", "seven_day_sonnet"]);

/**
 * La dernière mesure de chaque fenêtre Claude, même ancienne : `etatQuota` l'écarte dès que sa
 * réinitialisation est passée, alors que c'est cette date qui rouvre la revue.
 */
function dernieresFenetres(store, maintenant = Date.now()) {
  const lignes = store.db
    .prepare("SELECT payload_json FROM events WHERE type='runtime.quota_snapshot' AND json_extract(payload_json,'$.runtime')='claude' ORDER BY id DESC LIMIT 1000")
    .all();
  const fenetres = new Map();
  for (const { payload_json } of lignes) {
    let p;
    try { p = JSON.parse(payload_json); } catch { continue; }
    const observeLe = Date.parse(p.observeLe);
    if (!Number.isFinite(observeLe) || observeLe > maintenant + 60_000 || !Array.isArray(p.fenetres)) continue;
    for (const f of p.fenetres) {
      if (!FENETRES.has(f?.id) || fenetres.has(f.id) || !Number.isFinite(f.utilisation)) continue;
      fenetres.set(f.id, { id: f.id, utilisation: f.utilisation, reinitialisation: Date.parse(f.reinitialisation), observeLe });
    }
    if (fenetres.size === FENETRES.size) break;
  }
  return [...fenetres.values()];
}

/**
 * Quand relancer. `relances` compte les tentatives déjà faites après la première, lues sur
 * GitHub : un redémarrage du publieur ne remet rien à zéro.
 * @returns {{ etat: "attente"|"arretee", cause: "quota"|"panne"|"inconnue", repriseLe: string|null, relances: number, max: number }}
 */
function decider({ motif, echecLe, relances, fenetres }) {
  const suite = { relances, max: RELANCES_MAX };
  const epuisees = fenetres.filter((f) => f.utilisation >= EPUISE && f.reinitialisation > echecLe);
  const cinqHeures = fenetres.find((f) => f.id === "five_hour");
  // Mesure basse au moment de l'échec : ce n'était pas le quota. Si la revue dit elle-même
  // « quota », seule une mesure prise après l'échec prouve qu'il est revenu.
  const disponible = !epuisees.length && cinqHeures && cinqHeures.observeLe >= echecLe - (motif === "quota" ? 0 : MESURE_VOISINE_MS);
  const cause = epuisees.length || motif === "quota" ? "quota" : disponible ? "panne" : "inconnue";
  if (relances >= RELANCES_MAX) return { etat: "arretee", cause, repriseLe: null, ...suite };
  const reprise = epuisees.length
    ? Math.max(...epuisees.map((f) => f.reinitialisation)) + MARGE_RESET_MS
    : echecLe + (disponible && relances === 0 ? PANNE_MS : FENETRE_QUOTA_MS);
  return { etat: "attente", cause, repriseLe: new Date(reprise).toISOString(), ...suite };
}

const dernierRun = (runs) => [...runs].sort((a, b) => a.run_number - b.run_number || a.run_attempt - b.run_attempt).at(-1) || null;

const estRevueEchouee = (run, depot, sha) =>
  Boolean(run) && run.path === `.github/workflows/${WORKFLOW}` && run.event === "pull_request_target" && run.head_sha === sha &&
  run.head_repository?.full_name?.toLowerCase() === depot.toLowerCase() && run.status === "completed" && run.conclusion === "failure" &&
  Number.isInteger(run.id) && Number.isInteger(run.run_attempt);

/** La revue arrêtée par le fournisseur sur la tête de la PR, ou null. */
async function lireArret({ api, depot, pr }) {
  let lu;
  try {
    lu = await api("GET", `/repos/${depot}/actions/workflows/${WORKFLOW}/runs?head_sha=${pr.sha}&event=pull_request_target&per_page=100`);
  } catch (err) {
    if (/ : 404\b/.test(String(err.message))) return null; // dépôt sans revue automatique
    throw err;
  }
  const run = dernierRun(lu?.workflow_runs || []);
  if (!estRevueEchouee(run, depot, pr.sha)) return null;
  const commentaires = await pages({ api, chemin: `/repos/${depot}/issues/${pr.numero}/comments?since=${encodeURIComponent(run.created_at)}` });
  const publie = commentaires.find((c) =>
    c.user?.login === "github-actions[bot]" && c.body?.startsWith(`<!-- github-review:v1:${pr.sha}:`) &&
    c.body.split("\n", 1)[0].endsWith(`:${run.id}:${run.run_attempt} -->`));
  const motif = MOTIF.exec(publie?.body || "")?.[1];
  const echecLe = Date.parse(publie?.created_at);
  return motif && Number.isFinite(echecLe) ? { runId: run.id, tentative: run.run_attempt, motif, echecLe } : null;
}

// Une base dépassée change bientôt la tête, donc la revue : la relancer ne servirait à rien.
const aSuivre = (pr) => pr.etat === "open" && !pr.brouillon && pr.interne && pr.versDefaut && SHA.test(String(pr.sha)) && !pr.ci?.basePerimee;

/**
 * Ajoute `revue` aux PR de l'instantané dont la revue attend. Ne lève jamais : le relevé des PR
 * s'écrit juste après et ne doit pas dépendre de cette reprise.
 */
async function annoter({ api, store, instantane, maintenant = Date.now(), journal = () => {} }) {
  let fenetres;
  try {
    fenetres = dernieresFenetres(store, maintenant);
  } catch (err) {
    // Sans les mesures, un quota épuisé passerait pour une cause inconnue : on attend le passage suivant.
    journal(`mesures de quota illisibles, reprise des revues reportée : ${String(err.message).split("\n")[0]}`);
    return;
  }
  for (const d of instantane?.depots || []) {
    for (const pr of (d.ouvertes || []).filter(aSuivre)) {
      try {
        const arret = await lireArret({ api, depot: d.depot, pr });
        if (!arret) continue;
        const { runId, tentative, motif, echecLe } = arret;
        pr.revue = { runId, tentative, ...decider({ motif, echecLe, relances: tentative - 1, fenetres }) };
      } catch (err) {
        journal(`revue de ${d.depot}#${pr.numero} illisible : ${String(err.message).split("\n")[0]}`);
      }
    }
  }
}

/** Les revues dont l'heure de reprise est passée. */
function aRelancer(instantane, maintenant = Date.now()) {
  return (instantane?.depots || []).flatMap((d) => (d.ouvertes || [])
    .filter((pr) => pr.revue?.etat === "attente" && Date.parse(pr.revue.repriseLe) <= maintenant)
    .map((pr) => ({ depot: d.depot, numero: pr.numero, sha: pr.sha, runId: pr.revue.runId, tentative: pr.revue.tentative })));
}

/** Relance la revue après avoir relu la PR et le run : la même tentative, sur la même tête. */
async function relancer({ api, depot, numero, sha, runId, tentative }) {
  const pr = await api("GET", `/repos/${depot}/pulls/${numero}`);
  if (pr.state !== "open" || pr.draft || pr.head?.sha !== sha) throw new Error("la PR est fermée, en brouillon ou sa tête a changé");
  const run = await api("GET", `/repos/${depot}/actions/runs/${runId}`);
  if (!estRevueEchouee(run, depot, sha) || run.run_attempt !== tentative) throw new Error("la revue a changé depuis le relevé");
  await api("POST", `/repos/${depot}/actions/runs/${runId}/rerun-failed-jobs`);
}

module.exports = { RELANCES_MAX, dernieresFenetres, decider, lireArret, annoter, aRelancer, relancer };
