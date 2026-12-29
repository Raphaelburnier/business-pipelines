const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const BIN = path.resolve(__dirname, "..", "bin", "verifier-suites.js");

function creerDossier() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "verifier-suites-"));
}

function ecrireProjet(racine, { scripts, suites, packageJson, ci }) {
  fs.mkdirSync(path.join(racine, "test"), { recursive: true });
  const contenu = packageJson !== undefined ? packageJson : { name: "essai", private: true, scripts };
  fs.writeFileSync(path.join(racine, "package.json"), typeof contenu === "string" ? contenu : JSON.stringify(contenu, null, 2));
  for (const suite of suites || []) fs.writeFileSync(path.join(racine, "test", suite), "");
  for (const [nom, lignes] of Object.entries(ci || {})) {
    fs.mkdirSync(path.join(racine, ".github", "workflows"), { recursive: true });
    fs.writeFileSync(path.join(racine, ".github", "workflows", nom), lignes);
  }
}

function lancer(racine, ...args) {
  const r = spawnSync(process.execPath, [BIN, racine, ...args], { encoding: "utf8" });
  assert.equal(r.error, undefined);
  return r;
}

function verifierEchecLecture(r, cause) {
  assert.equal(r.status, 2);
  assert.equal(r.stdout, "");
  assert.ok(r.stderr.length > 0, "un message d'erreur est attendu sur stderr");
  assert.ok(r.stderr.includes(cause), `stderr doit nommer ${cause} : ${r.stderr}`);
}

test("aucun oubli : sortie vide et code 0", () => {
  const racine = creerDossier();
  try {
    ecrireProjet(racine, {
      scripts: { test: "node --test test/a.test.js test/b.test.js && python3 test/c_test.py" },
      suites: ["a.test.js", "b.test.js", "c_test.py"],
    });
    const r = lancer(racine);
    assert.equal(r.status, 0);
    assert.equal(r.stdout, "");
  } finally {
    fs.rmSync(racine, { recursive: true, force: true });
  }
});

test("un fichier oublié : une ligne par oubli et code 1", () => {
  const racine = creerDossier();
  try {
    ecrireProjet(racine, {
      scripts: { test: "node --test test/a.test.js" },
      suites: ["a.test.js", "b.test.js", "c_test.py"],
    });
    const r = lancer(racine);
    assert.equal(r.status, 1);
    assert.ok(r.stdout.includes("test/b.test.js"));
    assert.ok(r.stdout.includes("test/c_test.py"));
    assert.equal(r.stdout.trim().split("\n").length, 2);
  } finally {
    fs.rmSync(racine, { recursive: true, force: true });
  }
});

test("sortie --json : liste des oublis, code 1", () => {
  const racine = creerDossier();
  try {
    ecrireProjet(racine, {
      scripts: { test: "node --test test/a.test.js" },
      suites: ["a.test.js", "b.test.js"],
    });
    const r = lancer(racine, "--json");
    assert.equal(r.status, 1);
    assert.deepEqual(JSON.parse(r.stdout), { oublies: ["test/b.test.js"] });
  } finally {
    fs.rmSync(racine, { recursive: true, force: true });
  }
});

test("sortie --json sans oubli : liste vide et code 0", () => {
  const racine = creerDossier();
  try {
    ecrireProjet(racine, {
      scripts: { test: "node --test test/a.test.js" },
      suites: ["a.test.js"],
    });
    const r = lancer(racine, "--json");
    assert.equal(r.status, 0);
    assert.deepEqual(JSON.parse(r.stdout), { oublies: [] });
  } finally {
    fs.rmSync(racine, { recursive: true, force: true });
  }
});

test("un nom contenu dans un autre n'est pas marqué lancé pour autant", () => {
  const racine = creerDossier();
  try {
    ecrireProjet(racine, {
      scripts: { test: "node --test test/ba.test.js" },
      suites: ["a.test.js", "ba.test.js"],
    });
    const r = lancer(racine);
    assert.equal(r.status, 1);
    assert.deepEqual(r.stdout.trim().split("\n"), ["ni package.json ni la CI ne lance test/a.test.js"]);
  } finally {
    fs.rmSync(racine, { recursive: true, force: true });
  }
});

test("un script qui cite les tests entre guillemets ne les marque pas oubliés", () => {
  const racine = creerDossier();
  try {
    ecrireProjet(racine, {
      scripts: { test: "node --test \"test/a.test.js\" 'test/b.test.js'; python3 \"test/c_test.py\"" },
      suites: ["a.test.js", "b.test.js", "c_test.py"],
    });
    const r = lancer(racine);
    assert.equal(r.status, 0);
    assert.equal(r.stdout, "");
  } finally {
    fs.rmSync(racine, { recursive: true, force: true });
  }
});

test("un fichier cité seulement par la CI, avec guillemets, n'est pas oublié", () => {
  const racine = creerDossier();
  try {
    ecrireProjet(racine, {
      scripts: { test: "node --test test/a.test.js" },
      suites: ["a.test.js", "b_test.py"],
      ci: { "ci.yml": "run: python -m unittest discover -s test -p 'b_test.py' -v\n" },
    });
    const r = lancer(racine);
    assert.equal(r.status, 0);
    assert.equal(r.stdout, "");
  } finally {
    fs.rmSync(racine, { recursive: true, force: true });
  }
});

test("un fichier cité seulement dans une ligne de commentaire YAML reste oublié", () => {
  const racine = creerDossier();
  try {
    ecrireProjet(racine, {
      scripts: { test: "node --test test/a.test.js" },
      suites: ["a.test.js", "b_test.py"],
      ci: { "ci.yml": "# python -m unittest discover -s test -p 'b_test.py' -v\n" },
    });
    const r = lancer(racine);
    assert.equal(r.status, 1);
    assert.deepEqual(r.stdout.trim().split("\n"), ["ni package.json ni la CI ne lance test/b_test.py"]);
  } finally {
    fs.rmSync(racine, { recursive: true, force: true });
  }
});

test("dossier .github/workflows/ absent : pas une erreur", () => {
  const racine = creerDossier();
  try {
    ecrireProjet(racine, {
      scripts: { test: "node --test test/a.test.js" },
      suites: ["a.test.js", "b.test.js"],
    });
    assert.ok(!fs.existsSync(path.join(racine, ".github")), "le projet témoin n'a pas de .github");
    const r = lancer(racine);
    assert.equal(r.status, 1);
    assert.deepEqual(r.stdout.trim().split("\n"), ["ni package.json ni la CI ne lance test/b.test.js"]);
  } finally {
    fs.rmSync(racine, { recursive: true, force: true });
  }
});

test("package.json sans scripts : tous les tests oubliés, code 1", () => {
  const racine = creerDossier();
  try {
    ecrireProjet(racine, { packageJson: { name: "essai" }, suites: ["a.test.js", "b_test.py"] });
    const r = lancer(racine);
    assert.equal(r.status, 1);
    assert.equal(r.stdout.trim().split("\n").length, 2);
  } finally {
    fs.rmSync(racine, { recursive: true, force: true });
  }
});

test("dossier test/ absent : code 2, erreur sur stderr", () => {
  const racine = creerDossier();
  try {
    fs.writeFileSync(path.join(racine, "package.json"), JSON.stringify({ scripts: { test: "node --test" } }));
    verifierEchecLecture(lancer(racine), "test");
    verifierEchecLecture(lancer(racine, "--json"), "test");
  } finally {
    fs.rmSync(racine, { recursive: true, force: true });
  }
});

test("package.json absent : code 2, erreur sur stderr", () => {
  const racine = creerDossier();
  try {
    fs.mkdirSync(path.join(racine, "test"));
    fs.writeFileSync(path.join(racine, "test", "a.test.js"), "");
    verifierEchecLecture(lancer(racine), "package.json");
    verifierEchecLecture(lancer(racine, "--json"), "package.json");
  } finally {
    fs.rmSync(racine, { recursive: true, force: true });
  }
});

test("package.json invalide : code 2, erreur sur stderr", () => {
  const racine = creerDossier();
  try {
    ecrireProjet(racine, { packageJson: "{ pas du json", suites: ["a.test.js"] });
    verifierEchecLecture(lancer(racine), "package.json");
    verifierEchecLecture(lancer(racine, "--json"), "package.json");
  } finally {
    fs.rmSync(racine, { recursive: true, force: true });
  }
});

test("package.json qui n'est pas un objet : code 2, erreur sur stderr", () => {
  const racine = creerDossier();
  try {
    ecrireProjet(racine, { packageJson: JSON.stringify(["un", "tableau"]), suites: ["a.test.js"] });
    verifierEchecLecture(lancer(racine), "package.json");
  } finally {
    fs.rmSync(racine, { recursive: true, force: true });
  }
});
