// La livraison automatique en observation, sur de vrais dépôts git : chaque condition de
// docs/SPEC-livraison-automatique.md (section 3) manque seule et suffit à retenir le départ.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const livreur = require("../src/livreur");
const auto = require("../src/livraison-auto");
const observation = require("../src/observation");

const REGLES = fs.readFileSync(path.join(__dirname, "..", auto.REGLES), "utf-8");
const git = livreur.gitLocal();
const g = (dir, ...args) => execFileSync("git", args, { cwd: dir, encoding: "utf-8" }).trim();
const MIDI = new Date("2026-12-28T11:00:00Z");
const plus = (minutes, de = MIDI) => new Date(de.getTime() + minutes * 60_000);

function monter(regles = REGLES) {
  const racine = fs.mkdtempSync(path.join(os.tmpdir(), "livraison-auto-"));
  test.after(() => fs.rmSync(racine, { recursive: true, force: true }));
  const miroirs = {};
  for (const d of livreur.DEPOTS) {
    miroirs[d] = path.join(racine, d);
    execFileSync("git", ["init", "-q", "-b", "main", miroirs[d]]);
    g(miroirs[d], "config", "user.email", "t@l");
    g(miroirs[d], "config", "user.name", "t");
    miroirs[d] = path.join(miroirs[d], ".git");
  }
  const m = { miroirs, commiter(d, fichiers) {
    const dossier = path.dirname(miroirs[d]);
    for (const [f, contenu] of Object.entries(fichiers)) {
      if (contenu === null) { fs.rmSync(path.join(dossier, f)); continue; }
      fs.mkdirSync(path.dirname(path.join(dossier, f)), { recursive: true });
      fs.writeFileSync(path.join(dossier, f), contenu);
    }
    g(dossier, "add", "-A");
    g(dossier, "commit", "-q", "--allow-empty", "-m", "c");
  }, tetes: () => Object.fromEntries(livreur.DEPOTS.map((d) => [d, g(path.dirname(miroirs[d]), "rev-parse", "HEAD")])) };
  m.commiter("cockpit", { ...(regles === null ? {} : { [auto.REGLES]: regles }), "src/a.js": "1\n", "docker-compose.yaml": "services: {}\n" });
  m.commiter("moteur", { "src/event-store.js": "1\n" });
  m.commiter("registre", { "agents/a.md": "a\n" });
  m.enProduction = m.tetes();
  return m;
}

function observer(m, options = {}) {
  return auto.observer({ git, miroirs: m.miroirs, proposition: { enProduction: m.enProduction, disponible: m.tetes() }, suspendu: false, occupe: false, historique: [], precedent: null, maintenant: MIDI, ...options });
}

/** Deux passages à onze minutes d'écart : le second juge une version stable. */
const stable = (m, options = {}) => observer(m, { precedent: observer(m), maintenant: plus(11), ...options });

test("un changement ordinaire partirait après dix minutes, une seule fois au journal", () => {
  const m = monter();
  m.commiter("cockpit", { "src/a.js": "2\n" });
  const premier = observer(m);
  assert.deepStrictEqual(premier.decision.motifs, ["version disponible depuis moins de 10 minutes"]);
  const second = observer(m, { precedent: premier, maintenant: plus(11) });
  assert.deepStrictEqual([second.decision.part, second.decision.classe, second.decision.motifs], [true, "auto", []]);
  const troisieme = observer(m, { precedent: second, maintenant: plus(12), occupe: true });
  assert.strictEqual(troisieme.journal.length, 1);
  assert.strictEqual(troisieme.journal[0].partiraitLe, plus(11).toISOString());
});

for (const [nom, depot, fichiers, attendu] of [
  ["le compose", "cockpit", { "docker-compose.yaml": "services: {a: {}}\n" }, "docker-compose.yaml"],
  ["un dossier de déploiement", "cockpit", { "deploy/nas/x.sh": "x\n" }, "deploy/nas/x.sh"],
  ["le code d'accès", "cockpit", { "src/acces.js": "x\n" }, "src/acces.js"],
  ["ces règles elles-mêmes", "cockpit", { "src/livraison-auto.js": "x\n" }, "src/livraison-auto.js"],
  ["le compose déplacé", "cockpit", { "docker-compose.yaml": null, "docs/ancien.yaml": "services: {}\n" }, "docker-compose.yaml"],
  ["le schéma des commandes", "moteur", { "packages/schemas/commandes.js": "x\n" }, "packages/schemas/commandes.js"],
  ["une définition d'agent", "registre", { "agents/a.md": "b\n" }, "agents/a.md"],
  ["un pipeline", "registre", { "pipelines/improve-app/v12/pipeline.json": "{}\n" }, "pipelines/improve-app/v12/pipeline.json"],
  ["un skill numéroté", "registre", { "skills/revue-code/v10/SKILL.md": "x\n" }, "skills/revue-code/v10/SKILL.md"],
  ["une ligne ALTER TABLE", "moteur", { "src/event-store.js": "db.exec('alter table runs add x')\n" }, "src/event-store.js"],
]) {
  test(`${nom} attend un clic et nomme le fichier`, () => {
    const m = monter();
    m.commiter(depot, fichiers);
    const { decision } = stable(m);
    assert.strictEqual(decision.part, false);
    assert.deepStrictEqual(decision.motifs, [`clic exigé : ${depot} : ${attendu}`]);
  });
}

test("retirer une ligne de schéma attend aussi un clic", () => {
  const m = monter();
  m.commiter("moteur", { "src/store.js": "CREATE TABLE x (a)\n" });
  m.enProduction = m.tetes();
  m.commiter("moteur", { "src/store.js": "rien\n" });
  assert.strictEqual(stable(m).decision.classe, "humain");
});

test("une PR qui assouplit les règles reste jugée par celles de la production", () => {
  const m = monter();
  const souples = JSON.parse(REGLES);
  souples.humain.cockpit = [];
  m.commiter("cockpit", { [auto.REGLES]: JSON.stringify(souples), "docker-compose.yaml": "services: {a: {}}\n" });
  assert.match(stable(m).decision.motifs[0], /docker-compose\.yaml/);
});

test("des règles absentes ou illisibles exigent un clic", () => {
  for (const regles of [null, "{", '{"version":2}']) {
    const m = monter(regles);
    m.commiter("cockpit", { "src/a.js": "2\n" });
    assert.match(stable(m).decision.motifs[0], /absentes ou illisibles/);
  }
});

test("la documentation seule ne livre rien, un skill de session si, sans clic", () => {
  const m = monter();
  m.commiter("cockpit", { "docs/a.md": "ALTER TABLE cité dans une doc\n" });
  assert.deepStrictEqual(stable(m).decision.motifs, ["aucun effet en production : rien à livrer"]);
  m.commiter("registre", { "skills/agentic-os/SKILL.md": "b\n" });
  assert.strictEqual(stable(m).decision.part, true);
});

test("chaque condition de moment retient seule le départ", () => {
  const m = monter();
  m.commiter("cockpit", { "src/a.js": "2\n" });
  const cible = m.tetes();
  const seul = (options, motif) => assert.deepStrictEqual(stable(m, options).decision.motifs, [motif]);
  seul({ suspendu: true }, "incident ou maintenance en cours");
  seul({ occupe: true }, "un travail est en cours");
  seul({ historique: [{ cible, issue: "echec" }, { cible, issue: "echec" }] }, "cette version a déjà échoué deux fois");
  assert.strictEqual(stable(m, { historique: [{ cible, issue: "echec" }] }).decision.part, true);
  seul({ historique: [{ cible: m.enProduction, issue: "restauree" }] }, "la dernière livraison a été restaurée : réactivation par Raphaël");
  const nuit = new Date("2026-12-28T19:30:00Z");
  seul({ maintenant: nuit }, "hors de la plage 9 h à 20 h");
  const parti = (cle, minutes) => ({ cle, partiraitLe: plus(minutes).toISOString() });
  const avec = (...autres) => ({ precedent: { version: 1, journal: [...observer(m).journal, ...autres] } });
  seul(avec(parti("a", -60)), "moins de deux heures depuis la précédente");
  seul({ ...avec(parti("a", -170), parti("b", -150)) }, "deux livraisons automatiques déjà comptées aujourd'hui");
  assert.strictEqual(stable(m, avec(parti("a", -1500), parti("b", -1400))).decision.part, true);
});

test("production à jour ou inconnue : rien ne part et le journal ne bouge pas", () => {
  const m = monter();
  assert.deepStrictEqual(auto.observer({ git, miroirs: m.miroirs, proposition: { enProduction: m.enProduction, disponible: null }, occupe: false, historique: [], precedent: null }).journal, []);
  m.commiter("cockpit", { "src/a.js": "2\n" });
  const { decision, journal } = observer(m, { proposition: { enProduction: { ...m.enProduction, moteur: null }, disponible: m.tetes() } });
  assert.deepStrictEqual([decision.part, journal], [false, []]);
});

test("le journal illisible repart de zéro et l'heure suit Zurich, été compris", () => {
  const fichier = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "observation-")), "o.json");
  test.after(() => fs.rmSync(path.dirname(fichier), { recursive: true, force: true }));
  assert.strictEqual(observation.lire(fichier), null);
  fs.writeFileSync(fichier, "{");
  assert.strictEqual(observation.lire(fichier), null);
  observation.ecrire(fichier, { version: 1, journal: [] });
  assert.deepStrictEqual(observation.lire(fichier).journal, []);
  assert.deepStrictEqual(observation.heureZurich(new Date("2026-07-01T22:30:00Z")), { jour: "2026-07-02", heure: 0 });
  assert.deepStrictEqual(observation.heureZurich(new Date("2026-12-28T08:00:00Z")), { jour: "2026-12-28", heure: 9 });
});

test("chaque décision qui change laisse une seule ligne au journal du service", () => {
  const lignes = [];
  const d = { cle: "a", classe: "auto", part: false, motifs: ["x"] };
  const tracer = (...liste) => observation.tracer("essai", liste, (l) => lignes.push(JSON.parse(l)));
  tracer(d);
  tracer(d);
  tracer({ ...d, part: true, motifs: [] });
  assert.deepStrictEqual(lignes.map((l) => l.part), [false, true]);
});
