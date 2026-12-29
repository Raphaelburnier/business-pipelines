const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");
const yaml = require("node:module").createRequire(require.resolve("agent-orchestrator"))("yaml");
const { convertir } = require("../src/feuille-vers-vault");
const { decouper, titreEtObjectif, empreinteTexte } = require("../src/taches-vault-pc");
const vaultNas = require("../src/taches-vault");

const etape = (id, extra = {}) => ({ id, titre: `Étape ${id}`, detail: `Faire ${id}.`, fichiers: ["BP src/x.js"], statut: "a-faire", ...extra });
const lot = (id, etapes) => ({ id, titre: `Lot ${id}`, but: "But du lot.", prerequis: null, etapes });
const front = (n) => yaml.parse(decouper(n.texte).frontmatter);

test("la vraie feuille se convertit en notes que le NAS accepte sans anomalie", (t) => {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), "feuille-vault-"));
  t.after(() => fs.rmSync(dossier, { recursive: true, force: true }));
  const feuille = require("../web/src/avenir/feuille.json");
  const { notes, avertissements } = convertir({ feuille, archive: require("../web/src/avenir/feuille-archive.json") });
  assert.equal(notes.length, feuille.lots.flatMap((l) => l.etapes).filter((e) => e.statut !== "fait").length);
  assert.deepEqual(avertissements, []);
  const base = path.join(dossier, "taches.db");
  vaultNas.remplacerInventaire(base, notes.map((n) => ({ chemin: n.chemin, empreinte: empreinteTexte(n.texte), frontmatter: front(n), ...titreEtObjectif(n.texte, n.chemin) })));
  const recues = notes.map((n) => vaultNas.tache(base, n.id));
  for (const [i, r] of recues.entries()) {
    assert.deepEqual(r.anomalies, [], notes[i].chemin);
    assert.ok(r.objectif && r.projet, notes[i].chemin);
  }
});

test("dépendances traduites, terminées retirées, inconnues signalées ; en cours d'abord", () => {
  const feuille = { lots: [lot("1", [
    etape("1.1"),
    etape("1.2", { statut: "en-cours", fichiers: ["AO src/y.js"], cadrage: { criteres: ["Un : # critère"], dependances: ["1.1", "0.1", "9.9"], cloture: { recetteRequise: false } }, suivi: { phase: "bloque", attente: "Un accord." } }),
  ])] };
  const r = convertir({ feuille, archive: { lots: [lot("0", [etape("0.1", { statut: "fait" })])] } });
  assert.deepEqual(r.notes.map((n) => n.ref), ["1.2", "1.1"]);
  const f = front(r.notes[0]);
  assert.deepEqual([f.id, f.depend, f.projet, f.phase, f.recette, f.criteres], ["T-0002", ["T-0001"], "agent-orchestrator", "bloque", false, ["Un : # critère"]]);
  assert.match(r.notes[0].texte, /- Un accord\./);
  assert.deepEqual(r.avertissements, ["1.2 : dépendance 9.9 introuvable"]);
});

test("à blanc rien n'est écrit ; une note présente n'est ni remplacée ni dupliquée", (t) => {
  const vault = fs.mkdtempSync(path.join(os.tmpdir(), "vault-"));
  t.after(() => fs.rmSync(vault, { recursive: true, force: true }));
  fs.mkdirSync(path.join(vault, ".obsidian"));
  const lancer = (...a) => execFileSync(process.execPath, [path.join(__dirname, "../bin/feuille-vers-vault.js"), "--vault", vault, ...a], { encoding: "utf8" });
  assert.match(lancer(), /à écrire/);
  assert.equal(fs.existsSync(path.join(vault, "Tâches")), false);
  lancer("--ecrire");
  const [premiere, ...autres] = fs.readdirSync(path.join(vault, "Tâches"));
  const f = path.join(vault, "Tâches", premiere);
  fs.appendFileSync(f, "ajout à la main\n");
  assert.match(lancer("--ecrire"), /^0 note\(s\) écrite/m);
  assert.match(fs.readFileSync(f, "utf8"), /ajout à la main/);
  assert.equal(fs.readdirSync(path.join(vault, "Tâches")).length, autres.length + 1);
});

test("un fichier sans le tag au nom prévu arrête tout avant la première écriture", (t) => {
  const vault = fs.mkdtempSync(path.join(os.tmpdir(), "vault-"));
  t.after(() => fs.rmSync(vault, { recursive: true, force: true }));
  fs.mkdirSync(path.join(vault, ".obsidian"));
  fs.mkdirSync(path.join(vault, "Tâches"));
  const { notes } = convertir({ feuille: require("../web/src/avenir/feuille.json"), archive: require("../web/src/avenir/feuille-archive.json") });
  fs.writeFileSync(path.join(vault, notes.at(-1).chemin), "brouillon");
  for (const options of [[], ["--ecrire"]]) {
    const r = spawnSync(process.execPath, [path.join(__dirname, "../bin/feuille-vers-vault.js"), "--vault", vault, ...options], { encoding: "utf8" });
    assert.equal(r.status, 1);
    assert.ok(r.stderr.includes(notes.at(-1).chemin));
  }
  assert.equal(fs.readdirSync(path.join(vault, "Tâches")).length, 1);
});
