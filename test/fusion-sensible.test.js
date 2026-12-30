// La fusion des PR sensibles en observation, contre une fausse API GitHub : chaque condition de
// docs/SPEC-livraison-automatique.md (section 7.2) manque seule et suffit à refuser.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const fusion = require("../src/fusion-sensible");
const { estSensible } = require("../src/pull-requests");
const regles = require("../deploy/fusion-sensible.json");

const DEPOT = "Raphaelburnier/business-pipelines";
const [SHA, BASE, MERGE] = ["e", "a", "b"].map((c) => c.repeat(40));
const MIDI = new Date("2026-12-28T11:00:00Z");
const plus = (minutes) => new Date(MIDI.getTime() + minutes * 60_000);
const JOBS = regles.depots[DEPOT].jobs.map((name) => ({ name, head_sha: SHA, conclusion: "success" }));
const revue = (verdict, { sha = SHA, run = 5, login = "github-actions[bot]" } = {}) => ({ user: { login }, body: `<!-- github-review:v1:${sha}:${BASE}:${run}:1 -->\n**Verdict : ${verdict}**.` });
const FICHIER = { filename: "src/api-chat.js", status: "modified", changes: 2, patch: "@@ -1 +1 @@\n-a\n+b" };
const PR = { numero: 7, titre: "feat: chat", url: "u", branche: "claude/x", base: "main", versDefaut: true, interne: true, etat: "open", sha: SHA, baseSha: BASE, brouillon: false, fusionnable: true, etatFusion: "clean", ci: { etat: "verte", raison: null, preuve: { runId: 1, tentative: 1, headSha: SHA, baseSha: BASE, mergeSha: MERGE } }, conversations: { ouvertes: 0, erreur: null }, sensibles: ["src/api-chat.js"], fichiersComplets: true };

function monter({ pr = {}, fichiers = [FICHIER], jobs = JOBS, protegee = true, commentaires = [revue("APPROUVÉ")], revues = [], labels = [], tete = SHA, packages = {}, panne = null } = {}) {
  const appels = [];
  const api = async (methode, chemin) => {
    appels.push(methode);
    if (panne && chemin.includes(panne)) throw new Error("GitHub : 500");
    const route = chemin.split("?")[0].replace(`/repos/${DEPOT}`, "");
    if (route === "/branches/main") return { protected: protegee };
    if (route === "/actions/runs/1/attempts/1/jobs") return { total_count: jobs.length, jobs };
    if (route === "/pulls/7/files") return fichiers;
    if (route === "/issues/7/comments") return commentaires;
    if (route === "/pulls/7/reviews") return revues;
    if (route === "/pulls/7") return { head: { sha: tete }, labels };
    if (route === "/contents/package.json") return { content: Buffer.from(JSON.stringify(packages[chemin.split("ref=")[1]])).toString("base64") };
    throw new Error(`appel inattendu : ${chemin}`);
  };
  return { api, appels, instantane: { depots: [{ depot: DEPOT, parDefaut: "main", ouvertes: [{ ...PR, fichiers: fichiers.length, ...pr }] }] } };
}

/** Deux passages à 31 minutes d'écart : le délai d'opposition est écoulé au second. */
async function apresDelai(options) {
  const m = monter(options);
  const precedent = await fusion.observer({ ...m, precedent: null, maintenant: MIDI });
  const etat = await fusion.observer({ ...m, precedent, maintenant: plus(31) });
  assert.ok(m.appels.every((methode) => methode === "GET"), "aucune écriture sur GitHub");
  return etat.decisions[0];
}

test("une PR admissible complète serait fusionnée après trente minutes", async () => {
  const m = monter();
  const premier = await fusion.observer({ ...m, precedent: null, maintenant: MIDI });
  assert.deepStrictEqual(premier.decisions[0].motifs, ["30 minutes d'opposition en cours"]);
  const d = await apresDelai();
  assert.deepStrictEqual([d.classe, d.part, d.motifs], ["admissible", true, []]);
  assert.ok(d.reserves.length, "les conditions non vérifiées sont dites");
});

test("un manque passager ou un nouveau commit remet le délai à zéro", async () => {
  const bon = monter();
  const premier = await fusion.observer({ ...bon, precedent: null, maintenant: MIDI });
  const coupe = await fusion.observer({ ...monter({ labels: [{ name: "Bloquer" }] }), precedent: premier, maintenant: plus(20) });
  assert.deepStrictEqual(coupe.decisions[0].motifs, ["opposition : étiquette bloquer"]);
  const repris = await fusion.observer({ ...bon, precedent: coupe, maintenant: plus(35) });
  assert.deepStrictEqual(repris.decisions[0].motifs, ["30 minutes d'opposition en cours"]);
  const autre = "d".repeat(40);
  const pousse = monter({ pr: { sha: autre, ci: { ...PR.ci, preuve: { ...PR.ci.preuve, headSha: autre } } }, tete: autre, jobs: JOBS.map((j) => ({ ...j, head_sha: autre })), commentaires: [revue("APPROUVÉ", { sha: autre })] });
  assert.deepStrictEqual((await fusion.observer({ ...pousse, precedent: premier, maintenant: plus(35) })).decisions[0].motifs, ["30 minutes d'opposition en cours"]);
});

for (const [nom, options, motif] of [
  ["branche non protégée", { protegee: false }, /non protégée/],
  ["job sauté", { jobs: JOBS.map((j) => (j.name === "navigateur" ? { ...j, conclusion: "skipped" } : j)) }, /navigateur/],
  ["job absent", { jobs: JOBS.slice(1) }, /test \(1\)/],
  ["brouillon", { pr: { brouillon: true } }, /brouillon/],
  ["CI rouge", { pr: { ci: { etat: "rouge" } } }, /CI rouge/],
  ["conversation ouverte", { pr: { conversations: { ouvertes: 1, erreur: null } } }, /non résolues/],
  ["branche inconnue", { pr: { branche: "essai" } }, /préfixes/],
  ["revue absente", { commentaires: [] }, /revue absente/],
  ["revue d'une ancienne tête", { commentaires: [revue("APPROUVÉ", { sha: BASE })] }, /revue absente/],
  ["revue écrite par un autre compte", { commentaires: [revue("APPROUVÉ", { login: "x" })] }, /revue absente/],
  ["corrections demandées ensuite", { revues: [revue("CORRECTIONS DEMANDÉES", { run: 6 })] }, /corrections demandées/],
  ["PR déplacée", { tete: BASE }, /bougé/],
  ["preuves illisibles", { panne: "/reviews" }, /illisibles/],
  ["liste incomplète", { pr: { fichiers: 2 } }, /incomplète/],
  ["diff absent", { fichiers: [{ ...FICHIER, patch: undefined }] }, /diff incomplet/],
  ["test supprimé", { fichiers: [FICHIER, { filename: "test/a.test.js", status: "removed", changes: 1, patch: "-a" }] }, /test supprimé/],
  ["test renommé", { fichiers: [FICHIER, { filename: "vieux.js", previous_filename: "test/a.test.js", status: "renamed", changes: 0 }] }, /test supprimé/],
  ["test sauté", { fichiers: [{ ...FICHIER, patch: "+test.skip('a')" }] }, /affaibli/],
  ["schéma de base", { fichiers: [{ ...FICHIER, patch: "-ALTER TABLE x" }] }, /schéma/],
  ["trop de lignes", { fichiers: [{ ...FICHIER, changes: 401 }] }, /trop grande/],
  ["trop de fichiers", { fichiers: Array.from({ length: 11 }, (_, i) => ({ ...FICHIER, filename: `src/x${i}.js` })) }, /trop grande/],
  ["test des règles de fusion", { fichiers: [FICHIER, { ...FICHIER, filename: "test/agent-gated-merge.test.js" }] }, /réservé/],
]) {
  test(`refusée : ${nom}`, async () => {
    const d = await apresDelai(options);
    assert.strictEqual(d.part, false);
    assert.strictEqual(d.motifs.length, 1, d.motifs.join(" ; "));
    assert.match(d.motifs[0], motif);
  });
}

test("package.json : seuls des scripts ajoutés passent", async () => {
  const avant = { name: "x", scripts: { a: "1" }, dependencies: { z: "1" } };
  const cas = async (apres) => (await apresDelai({ pr: { sensibles: ["package.json"] }, fichiers: [{ ...FICHIER, filename: "package.json" }], packages: { [BASE]: avant, [SHA]: apres } })).part;
  assert.strictEqual(await cas({ ...avant, scripts: { a: "1", b: "2" } }), true);
  assert.strictEqual(await cas({ ...avant, scripts: { a: "2" } }), false);
  assert.strictEqual(await cas({ ...avant, dependencies: { z: "2" } }), false);
  for (const nom of ["preinstall", "install", "postinstall", "prepare", "prepublishOnly", "prepack", "dependencies", "prea", "posta"]) {
    assert.strictEqual(await cas({ ...avant, scripts: { a: "1", [nom]: "2" } }), false, nom);
  }
});

test("un package.json de sous-dossier refuse la PR, même absent des fichiers sensibles", async () => {
  const { part, motifs } = await apresDelai({ fichiers: [FICHIER, { ...FICHIER, filename: "web/package.json" }] });
  assert.strictEqual(part, false);
  assert.ok(motifs.includes("réservé à Raphaël : web/package.json"), motifs.join(", "));
});

test("deux fusions simulées par jour au plus", async () => {
  const parti = (n) => ({ cle: `x${n}`, partiraitLe: MIDI.toISOString() });
  const m = monter();
  const precedent = await fusion.observer({ ...m, precedent: null, maintenant: MIDI });
  const etat = await fusion.observer({ ...m, precedent: { journal: [...precedent.journal, parti(1), parti(2)] }, maintenant: plus(31) });
  assert.deepStrictEqual(etat.decisions[0].motifs, ["deux fusions sensibles déjà comptées aujourd'hui"]);
});

test("aucune configuration n'ouvre les fichiers réservés à Raphaël", () => {
  const ouvertes = { version: 1, depots: { [DEPOT]: { jobs: [], admissibles: [".*"] } } };
  for (const f of [
    ".github/workflows/ci.yml", "deploy/fusion-sensible.json", "deploy/fichiers-sensibles.json", "docker-compose.yaml", "Dockerfile", "deploy.sh",
    "src/acces.js", "src/routes-approbations.js", "src/signature-commandes.js", "src/livreur.js", "src/routes-livraison.js", "src/api-livraison.js", "src/livraison-auto.js", "src/fusion-sensible.js",
    "src/pull-requests.js", "src/github-merge-gates.js", "bin/publieur.js", "bin/livrer.sh", "bin/commande-runner.js", "bin/cockpit.js", "bin/modele-livraison.js", "packages/schemas/commandes.js",
    "AGENTS.md", "CLAUDE.md", ".claude/settings.json", "agents/a.md", ".env", "specs/marketing.env", "src/token.js", "a.sql", "package-lock.json", "web/package.json", "src/worker.js", "src/agent-runner.js",
  ]) assert.strictEqual(fusion.classer({ depot: DEPOT, sensibles: [f], regles: ouvertes }).classe, "humain", f);
});

test("la configuration réelle : trois classes, et un dépôt absent reste humain", () => {
  const classe = (sensibles, depot = DEPOT) => fusion.classer({ depot, sensibles }).classe;
  assert.strictEqual(classe([]), "ordinaire");
  assert.strictEqual(classe(["src/routes-chat.js", "src/conseiller.js"]), "admissible");
  assert.strictEqual(classe(["src/routes-chat.js", "bin/cockpit.js"]), "humain", "un seul fichier réservé suffit");
  assert.strictEqual(classe(["src/routes-chat.js", "src/routes-livraison.js"]), "humain");
  assert.strictEqual(classe(["src/chat.js"]), "humain", "sensible hors liste");
  assert.strictEqual(classe(["src/api-chat.js"], "Raphaelburnier/agent-orchestrator"), "humain");
});

test("tout fichier sensible réel du dépôt est admissible par la liste ou humain", () => {
  const { execFileSync } = require("child_process");
  let suivis;
  try { suivis = execFileSync("git", ["ls-files"], { cwd: path.join(__dirname, ".."), encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] }).split("\n").filter(Boolean); } catch { return; }
  const admissibles = suivis.filter(estSensible).filter((f) => fusion.classer({ depot: DEPOT, sensibles: [f] }).classe === "admissible");
  assert.ok(admissibles.includes("package.json"));
  assert.ok(admissibles.every((f) => /^(src\/(routes-[^/]+|api-chat|conseiller)\.js|package\.json)$/.test(f)), admissibles.join(", "));
  assert.ok(fs.existsSync(path.join(__dirname, "..", "src/routes-livraison.js")) && !admissibles.includes("src/routes-livraison.js"));
});
