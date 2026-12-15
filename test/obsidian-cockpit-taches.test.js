// Plugin Obsidian cockpit-taches, chargé tel quel avec une API Obsidian factice : les
// renommages et suppressions avant confirmation du NAS doivent partir du chemin que le NAS connaît.
const assert = require("node:assert");
const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");

class TFile {
  constructor(chemin) {
    this.path = chemin;
    this.extension = "md";
  }
}

function chargerPlugin() {
  const envois = [];
  const ecouteurs = {};
  const fichiers = new Map();
  const obsidian = {
    TFile,
    Plugin: class {
      constructor(app) { this.app = app; }
      registerEvent() {}
      addSettingTab() {}
      async loadData() { return {}; }
      async saveData() {}
    },
    PluginSettingTab: class {},
    Setting: class {},
    requestUrl: async ({ body }) => {
      const corps = JSON.parse(body);
      envois.push(corps);
      const resultats = (corps.evenements || []).map((e) => ({ chemin: e.chemin, ok: true }));
      return { status: 200, json: { resultats } };
    },
  };
  const charger = Module._load;
  Module._load = function (demande, ...reste) {
    return demande === "obsidian" ? obsidian : charger.call(this, demande, ...reste);
  };
  const chemin = path.join(__dirname, "..", "obsidian", "cockpit-taches", "main.js");
  delete require.cache[chemin];
  let Classe;
  try {
    Classe = require(chemin);
  } finally {
    Module._load = charger;
  }
  const on = (cible) => (nom, f) => {
    ecouteurs[`${cible}:${nom}`] = f;
    return {};
  };
  const app = {
    metadataCache: { resolved: false, on: on("cache"), offref() {}, getFileCache: (f) => (fichiers.has(f.path) ? { frontmatter: fichiers.get(f.path).includes("cockpit/tache") ? { tags: ["cockpit/tache"] } : {} } : null) },
    vault: { on: on("vault"), read: async (f) => fichiers.get(f.path), getMarkdownFiles: () => [...fichiers.keys()].map((c) => new TFile(c)),
      getAbstractFileByPath: (c) => (fichiers.has(c) ? new TFile(c) : null) },
    workspace: { onLayoutReady: (f) => f() },
  };
  const plugin = new Classe(app);
  return { plugin, envois, ecouteurs, fichiers };
}

async function demarrer() {
  globalThis.window = { setTimeout: () => 0, clearTimeout() {} };
  const p = chargerPlugin();
  p.fichiers.set("a.md", "---\ntags: [cockpit/tache]\nid: T-0001\n---\ncorps\n");
  await p.plugin.onload();
  p.ecouteurs["cache:resolved"]();
  for (let i = 0; i < 100 && p.plugin.inventaireEnAttente; i += 1) await new Promise((r) => setImmediate(r));
  assert.strictEqual(p.plugin.inventaireEnAttente, false, "inventaire du démarrage non envoyé");
  assert.deepStrictEqual(p.envois.map((e) => e.type), ["inventaire"]);
  p.envois.length = 0;
  return p;
}

function renommer(p, de, vers) {
  p.fichiers.set(vers, p.fichiers.get(de));
  p.fichiers.delete(de);
  p.ecouteurs["vault:rename"](new TFile(vers), de);
}

test("deux renommages avant confirmation : le NAS reçoit le chemin final avec le chemin d'origine", async () => {
  const p = await demarrer();
  renommer(p, "a.md", "b.md");
  renommer(p, "b.md", "c.md");
  await p.plugin.vider();
  assert.deepStrictEqual(p.envois[0].evenements.map((e) => [e.type, e.chemin, e.ancienChemin]), [["note", "c.md", "a.md"]]);
});

test("renommée puis supprimée avant confirmation : le retrait vise le chemin d'origine", async () => {
  const p = await demarrer();
  renommer(p, "a.md", "b.md");
  p.fichiers.delete("b.md");
  p.ecouteurs["vault:delete"](new TFile("b.md"));
  await p.plugin.vider();
  assert.deepStrictEqual(p.envois[0].evenements.map((e) => [e.type, e.chemin]), [["retrait", "a.md"]]);
});

test("une note jamais confirmée puis renommée part sans ancien chemin", async () => {
  const p = await demarrer();
  p.fichiers.set("n.md", "---\ntags: [cockpit/tache]\n---\nneuve\n");
  p.ecouteurs["cache:changed"](new TFile("n.md"), "", { frontmatter: { tags: ["cockpit/tache"] } });
  renommer(p, "n.md", "m.md");
  await p.plugin.vider();
  assert.deepStrictEqual(p.envois[0].evenements.map((e) => [e.type, e.chemin, e.ancienChemin]), [["note", "m.md", undefined]]);
});

test("renommée puis privée de son tag avant confirmation : le retrait vise le chemin d'origine", async () => {
  const p = await demarrer();
  renommer(p, "a.md", "b.md");
  p.fichiers.set("b.md", "---\nid: T-0001\n---\ncorps\n");
  p.ecouteurs["cache:changed"](new TFile("b.md"), "", { frontmatter: { id: "T-0001" } });
  await p.plugin.vider();
  assert.deepStrictEqual(p.envois[0].evenements.map((e) => [e.type, e.chemin]), [["retrait", "a.md"]]);
});

test("tag perdu sans événement changed avant l'envoi : vider retire le chemin d'origine", async () => {
  const p = await demarrer();
  renommer(p, "a.md", "b.md");
  p.fichiers.set("b.md", "---\nid: T-0001\n---\ncorps\n");
  await p.plugin.vider();
  assert.deepStrictEqual(p.envois[0].evenements.map((e) => [e.type, e.chemin]), [["retrait", "a.md"]]);
});
