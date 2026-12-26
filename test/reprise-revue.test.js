// La revue Claude arrêtée par un quota ou une panne repart seule, sans autre relecteur.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { EventStore } = require("agent-orchestrator");
const reprise = require("../src/reprise-revue");

const DEPOT = "Raphaelburnier/business-pipelines";
const SHA = "e".repeat(40);
const BASE = "a".repeat(40);
const ECHEC = Date.parse("2026-12-24T10:00:00Z");
const MIN = 60_000;
const H = 60 * MIN;
const iso = (t) => new Date(t).toISOString();

const mesure = (utilisation, { observeLe = ECHEC, reset = ECHEC + 2 * H, id = "five_hour" } = {}) => ({ id, utilisation, reinitialisation: reset, observeLe });
const decider = (o) => reprise.decider({ motif: "provider_error", echecLe: ECHEC, relances: 0, fenetres: [], ...o });

test("quota épuisé : la revue attend la réinitialisation de la fenêtre, puis repart", () => {
  const d = decider({ fenetres: [mesure(98)] });
  assert.deepStrictEqual([d.etat, d.cause, d.repriseLe], ["attente", "quota", iso(ECHEC + 2 * H + MIN)]);
});

test("deux fenêtres épuisées : la plus tardive commande", () => {
  const d = decider({ fenetres: [mesure(100), mesure(96, { id: "seven_day", reset: ECHEC + 50 * H })] });
  assert.strictEqual(d.repriseLe, iso(ECHEC + 50 * H + MIN));
});

test("quota disponible à l'échec : c'est une panne, relance à trente minutes puis à cinq heures", () => {
  const fenetres = [mesure(40)];
  assert.deepStrictEqual([decider({ fenetres }).cause, decider({ fenetres }).repriseLe], ["panne", iso(ECHEC + 30 * MIN)]);
  assert.strictEqual(decider({ fenetres, relances: 1 }).repriseLe, iso(ECHEC + 5 * H));
});

test("aucune mesure, ou trop ancienne : cinq heures de prudence", () => {
  for (const fenetres of [[], [mesure(40, { observeLe: ECHEC - H })]]) {
    const d = decider({ fenetres });
    assert.deepStrictEqual([d.cause, d.repriseLe], ["inconnue", iso(ECHEC + 5 * H)]);
  }
});

test("motif « quota » explicite : une mesure basse d'avant l'échec ne prouve pas son retour", () => {
  assert.strictEqual(decider({ motif: "quota", fenetres: [mesure(40, { observeLe: ECHEC - MIN })] }).repriseLe, iso(ECHEC + 5 * H));
});

test("après trois relances, la revue s'arrête et le dit", () => {
  const d = decider({ relances: 3, fenetres: [mesure(40)] });
  assert.deepStrictEqual([d.etat, d.repriseLe, d.relances], ["arretee", null, 3]);
});

const commentaire = (motif, { tentative = 1, auteur = "github-actions[bot]" } = {}) => ({
  user: { login: auteur }, created_at: iso(ECHEC),
  body: `<!-- github-review:v1:${SHA}:${BASE}:77:${tentative} -->\n## Revue Claude\n\nAucune approbation. Motif : ${motif}. Relais Codex indisponible. Une absence de constat ne prouve pas une revue réussie.`,
});

function monter({ run = {}, commentaires = [commentaire("provider_error")], pr = {}, revue = true } = {}) {
  const appels = [];
  const leRun = { id: 77, run_number: 5, run_attempt: 1, path: ".github/workflows/claude-code-review.yml", event: "pull_request_target", head_sha: SHA, head_repository: { full_name: DEPOT }, status: "completed", conclusion: "failure", created_at: iso(ECHEC - 2 * MIN), ...run };
  const api = async (methode, chemin) => {
    appels.push(`${methode} ${chemin}`);
    if (chemin.includes("/actions/workflows/claude-code-review.yml/runs")) {
      if (!revue) throw new Error(`GitHub GET ${chemin} : 404 Not Found`);
      return { total_count: 1, workflow_runs: [leRun] };
    }
    if (chemin.includes("/issues/60/comments")) return commentaires;
    if (chemin.endsWith("/pulls/60")) return { state: "open", draft: false, head: { sha: SHA } };
    if (chemin.endsWith("/actions/runs/77")) return leRun;
    if (methode === "POST" && chemin.endsWith("/actions/runs/77/rerun-failed-jobs")) return null;
    throw new Error(`appel inattendu : ${methode} ${chemin}`);
  };
  const instantane = { depots: [{ depot: DEPOT, ouvertes: [{ numero: 60, sha: SHA, etat: "open", interne: true, versDefaut: true, brouillon: false, ci: {}, ...pr }] }] };
  return { api, appels, instantane, leRun, laPR: instantane.depots[0].ouvertes[0] };
}

async function avecMagasin(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reprise-revue-"));
  const store = new EventStore(path.join(dir, "events.sqlite"));
  try { return await fn(store); } finally { store.fermer(); fs.rmSync(dir, { recursive: true, force: true }); }
}
const mesurer = (store, observeLe, utilisation, reset) => store.emettre({ type: "runtime.quota_snapshot", payload: {
  runtime: "claude", source: "claude_code.mod_quota", machine: "pc", observeLe: iso(observeLe),
  fenetres: [{ id: "five_hour", utilisation, restant: 100 - utilisation, reinitialisation: iso(reset) }] } });

test("du quota épuisé à la relance : attente visible, puis reprise à la réinitialisation, PC éteint compris", () => avecMagasin(async (store) => {
  mesurer(store, ECHEC - 5 * MIN, 99, ECHEC + H);
  const m = monter();
  await reprise.annoter({ api: m.api, store, instantane: m.instantane, maintenant: ECHEC + 10 * MIN });
  assert.deepStrictEqual(m.laPR.revue, { runId: 77, tentative: 1, etat: "attente", cause: "quota", repriseLe: iso(ECHEC + H + MIN), relances: 0, max: 3 });
  assert.deepStrictEqual(reprise.aRelancer(m.instantane, ECHEC + H), []);
  const [due] = reprise.aRelancer(m.instantane, ECHEC + H + 2 * MIN);
  await reprise.relancer({ api: m.api, ...due });
  assert.strictEqual(m.appels.filter((a) => a.startsWith("POST")).length, 1);
}));

test("revue négative, partielle, trop grande, en cours ou annulée : jamais relancée", () => avecMagasin(async (store) => {
  const cas = [
    { commentaires: [commentaire("revue partielle")] }, { commentaires: [commentaire("limite de lecture dépassée")] },
    { commentaires: [commentaire("incomplete")] }, { commentaires: [] },
    { commentaires: [commentaire("provider_error", { auteur: "quelquun" })] }, { commentaires: [commentaire("provider_error", { tentative: 2 })] },
    { run: { conclusion: "success" } }, { run: { conclusion: "cancelled" } }, { run: { status: "in_progress", conclusion: null } },
    { run: { event: "workflow_dispatch" } }, { pr: { brouillon: true } }, { pr: { interne: false } }, { pr: { ci: { basePerimee: true } } }, { revue: false },
  ];
  for (const c of cas) {
    const m = monter(c);
    const erreurs = [];
    await reprise.annoter({ api: m.api, store, instantane: m.instantane, maintenant: ECHEC + 24 * H, journal: (l) => erreurs.push(l) });
    assert.strictEqual(m.laPR.revue, undefined, JSON.stringify(c));
    assert.deepStrictEqual(erreurs, [], JSON.stringify(c));
  }
}));

test("mesures illisibles : le relevé des PR continue, aucune revue n'est relancée à l'aveugle", async () => {
  const m = monter();
  const erreurs = [];
  const store = { db: { prepare() { throw new Error("database is locked"); } } };
  await reprise.annoter({ api: m.api, store, instantane: m.instantane, maintenant: ECHEC + 24 * H, journal: (l) => erreurs.push(l) });
  assert.match(erreurs.join(), /reprise des revues reportée : database is locked/);
  assert.deepStrictEqual([m.laPR.revue, reprise.aRelancer(m.instantane, ECHEC + 24 * H)], [undefined, []]);
});

test("la relance relit GitHub : tête déplacée ou revue déjà repartie, rien ne part", async () => {
  const demande = { depot: DEPOT, numero: 60, runId: 77, tentative: 1 };
  const m = monter();
  await assert.rejects(reprise.relancer({ api: m.api, ...demande, sha: "b".repeat(40) }), /tête a changé/);
  const n = monter({ run: { run_attempt: 2 } });
  await assert.rejects(reprise.relancer({ api: n.api, ...demande, sha: SHA }), /la revue a changé/);
  assert.ok(![...m.appels, ...n.appels].some((a) => a.startsWith("POST")));
});
