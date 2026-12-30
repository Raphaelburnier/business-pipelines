// « Demander » lit ce qui est ouvert dans les notes du vault, le reste dans l'historique livré.
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const { lireTaskboard } = require("../src/taskboard-chat");
const taches = require("../src/taches-vault");
const pc = require("../src/taches-vault-pc");

const version = { commit: "abc", construiteLe: "2026-12-20" };
const etape = (id, statut, plus = {}) => ({ id, titre: `Titre figé ${id}`, detail: `Détail ${id}`, statut, ...plus });
const feuille = {
  lots: [
    { id: "1", titre: "Premier lot", etapes: [etape("1.1", "fait"), etape("1.2", "fait")] },
    { id: "2", titre: "Second lot", etapes: [] },
  ],
  defauts: [{ id: "R7", titre: "Un défaut corrigé", severite: "haute", correctif: "Corrigé", statut: "fait" }],
};
const tache = (id, titre, plus = {}) => ({ id, titre, objectif: "Le but.", criteres: [], statut: "a-faire", phase: null, recuLe: "2026-12-20T10:00:00.000Z", ...plus });
const notes = [
  tache("T-0001", "1.2 · Titre changé", { statut: "fait", criteres: ["Critère de la note"], objectif: "Nouveau détail.\n\n## Suivi\n\n- Reste à tester.\n- Preuve (fusion) : https://example.test/pull/1" }),
  tache("T-0002", "2.1 · Étape bloquée", { objectif: "Le but.\n\n## Avant de lancer\n\n- Question à trancher : laquelle ?" }),
  tache("T-0004", "R8 · Un défaut ouvert"),
  tache("T-0003", "Idée libre", { statut: "en-cours", phase: "developpement", recuLe: "2026-12-20T11:00:00.000Z" }),
];
const lire = (demande, t = () => notes) => lireTaskboard(demande, { feuille, taches: t, version });

test("la note prime sur l'entrée figée, par numéro d'étape ou de tâche", () => {
  for (const id of ["1.2", "T-0001", "tâche T-0001"]) {
    const [x] = lire({ id }).resultats;
    assert.strictEqual(x.titre, "Titre changé");
    assert.strictEqual(x.statut, "terminé");
    assert.strictEqual(x.phase, "Clos");
    assert.strictEqual(x.lot, "1 · Premier lot");
    assert.strictEqual(x.tache, "T-0001");
    assert.strictEqual(x.detail, "Nouveau détail.");
    assert.deepStrictEqual(x.criteres, ["Critère de la note"]);
    assert.deepStrictEqual(x.preuves, [{ type: "fusion", reference: "https://example.test/pull/1" }]);
    assert.strictEqual(x.resteAFaire, null, "une tâche terminée n'a plus rien à faire");
  }
});

test("l'historique reste lisible et un défaut ouvert se lit dans sa note", () => {
  assert.strictEqual(lire({ id: "1.1" }).resultats[0].statut, "terminé");
  assert.strictEqual(lire({ id: "1.1" }).resultats[0].tache, undefined);
  const defaut = (id) => { const [x] = lire({ id }).resultats; return [x.type, x.statut, x.tache]; };
  assert.deepStrictEqual(defaut("R7"), ["défaut", "terminé", undefined]);
  assert.deepStrictEqual(defaut("R8"), ["défaut", "pas commencé", "T-0004"]);
});

test("la liste des ouverts réunit étapes et défauts suivis par une note", () => {
  const r = lire({ statut: "a-faire" });
  assert.deepStrictEqual(r.resultats.map((x) => x.id), ["2.1", "R8"]);
  assert.strictEqual(r.derniereNoteRecueLe, "2026-12-20T11:00:00.000Z");
});

test("l'historique livré ne contient que du travail terminé, sans doublon", () => {
  const { lots } = require("../src/historique/etapes.json");
  const { defauts } = require("../src/historique/defauts.json");
  const entrees = [...lots.flatMap((l) => l.etapes), ...defauts];
  assert.ok(entrees.length > 0 && entrees.every((e) => e.statut === "fait"));
  assert.strictEqual(new Set(entrees.map((e) => e.id)).size, entrees.length);
  assert.strictEqual(new Set(lots.map((l) => l.id)).size, lots.length);
});

test("une note sans numéro d'étape compte comme tâche sans lot, et un doublon n'écrase rien", () => {
  assert.strictEqual(lire({ id: "T-0003" }).resultats[0].lot, "hors-lot · Tâches sans lot");
  const bilan = lire({}).lots;
  assert.deepStrictEqual(bilan.map((l) => [l.id, l.etapes, l.terminees, l.enCours]), [["1", 2, 2, 0], ["2", 1, 0, 0], ["hors-lot", 1, 0, 1]]);
  const double = () => [...notes, tache("T-0009", "1.2 · Copie")];
  assert.strictEqual(lire({ id: "1.2" }, double).resultats[0].tache, "T-0001");
  assert.strictEqual(lire({ id: "T-0009" }, double).resultats[0].titre, "1.2 · Copie");
});

test("les filtres et la recherche portent sur la note ; ce qui bloque le lancement est dit", () => {
  assert.deepStrictEqual(lire({ phase: "recette-attendue" }).resultats, []);
  assert.deepStrictEqual(lire({ phase: "developpement" }).resultats.map((x) => x.id), ["T-0003"]);
  assert.strictEqual(lire({ recherche: "bloquée" }).resultats[0].id, "2.1");
  assert.match(lire({ id: "2.1" }).resultats[0].resteAFaire, /Question à trancher/);
});

test("sans note ou avec une base illisible, l'historique répond avec un avertissement", () => {
  for (const [t, motif] of [[() => [], /aucune note/], [() => { throw new Error("base abîmée"); }, /base abîmée/], [null, /aucune note/]]) {
    const r = lireTaskboard({ id: "1.2" }, { feuille, taches: t, version });
    assert.match(r.avertissement, motif);
    assert.match(r.avertissement, /étapes et défauts ouverts manquent/);
    assert.strictEqual(r.resultats[0].statut, "terminé");
  }
});

test("l'outil du chat lit la base du pont vault, et n'en crée pas si elle manque", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "taskboard-chat-"));
  const base = path.join(dir, "conseiller.sqlite");
  const outil = () => require("../src/chat-outils").sources({}, { env: { ORCH_EVENT_STORE: path.join(dir, "events.sqlite") } }).taskboard;
  assert.ok(outil()({ id: "1.3" }).avertissement);
  assert.strictEqual(fs.existsSync(base), false);
  const chemin = "Tâches/Idée.md";
  const texte = "---\ntags: [cockpit/tache]\nid: T-0042\n---\n# Idée neuve\n\nLe but.\n";
  taches.recevoirNote(base, { chemin, empreinte: pc.empreinteTexte(texte), frontmatter: { tags: ["cockpit/tache"], id: "T-0042" }, ...pc.titreEtObjectif(texte, chemin) });
  const r = outil()({ id: "T-0042" });
  assert.strictEqual(r.avertissement, undefined);
  assert.strictEqual(r.resultats[0].titre, "Idée neuve");
});

test("une étape créée seulement par une note se trouve par son numéro et par celui de son lot", () => {
  const avec = () => [...notes, tache("T-0108", "28.3 · Répondant Qwen", { statut: "en-cours", phase: "developpement" }), tache("T-0110", "2.3 · Ajoutée au lot")];
  for (const id of ["28.3", "étape 28.3", "T-0108"]) {
    const [x] = lire({ id }, avec).resultats;
    assert.deepStrictEqual([x.id, x.tache, x.titre, x.statut, x.lot], ["28.3", "T-0108", "Répondant Qwen", "en cours", "28 · Lot 28"]);
  }
  assert.deepStrictEqual(lire({ id: "lot 28" }, avec).resultats.map((x) => x.id), ["28.3"]);
  assert.deepStrictEqual(lire({ id: "2" }, avec).resultats.map((x) => x.id), ["2.1", "2.3"]);
  assert.strictEqual(lire({}, avec).lots.find((l) => l.id === "hors-lot").etapes, 1);
});
