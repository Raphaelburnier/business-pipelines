const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { schemas } = require("agent-orchestrator/packages/schemas");
const { resoudreProjet } = require("agent-orchestrator/src/registre");

const fiche = path.join(__dirname, "../projects/agent-orchestrator/project.json");
const projet = schemas.projet.parse(JSON.parse(fs.readFileSync(fiche, "utf8")));
assert.equal(projet.pipelines[0].extends, "improve-app@11");
assert.equal(projet.verification.prepareNetwork, true);
assert.deepEqual(projet.verification.prepare[0].args, ["ci"]);
assert.equal(projet.verification.checks[0].kind, "typecheck");
assert.ok(projet.verification.checks.some(c => c.kind === "test"));
assert.match(projet.repoWorkers, /:\/volume1\/docker\/git\/agent-orchestrator\.git$/);

const root = fs.mkdtempSync(path.join(os.tmpdir(), "profil-projet-"));
try {
  const d = path.join(root, "pipelines/improve-app/v11"); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, "pipeline.json"), JSON.stringify({ name: "improve-app", version: 11, nodes: [
    { id: "verify", type: "script", handler: "verify-project", runsOn: "pc", params: { verification: { checks: [{ command: "false", kind: "test" }] } },
      outcomeFrom: { report: "test-report.json", field: "verdict", items: "failures" } }], edges: [] }));
  // Les surcharges d'agents (plan, review-security) demanderaient leurs définitions ;
  // seul le passage du profil de vérification vers le nœud verify est testé ici.
  const copie = path.join(root, "project.json");
  const brut = JSON.parse(fs.readFileSync(fiche, "utf8"));
  brut.pipelines[0].overrides = { ...brut.pipelines[0].overrides, nodes: {} };
  fs.writeFileSync(copie, JSON.stringify(brut));
  const { pipeline } = resoudreProjet(copie, { registre: root });
  assert.deepEqual(pipeline.nodes[0].params.verification, projet.verification);
  assert.ok(pipeline.nodes[0].params.exchangeFiles.includes("test-report.json"));
  // Le run doit recevoir le profil navigateur de la fiche, avec le même stockage
  // dans prepare et checks : HOME est jetable à chaque commande Bubblewrap.
  const cockpit = JSON.parse(fs.readFileSync(path.join(__dirname, "../projects/business-pipelines/project.json"), "utf8"));
  schemas.projet.parse(cockpit);
  const v10 = path.join(root, "pipelines/improve-app/v10");
  fs.mkdirSync(v10, { recursive: true });
  const modele = JSON.parse(fs.readFileSync(path.join(d, "pipeline.json"), "utf8"));
  modele.version = 10;
  fs.writeFileSync(path.join(v10, "pipeline.json"), JSON.stringify(modele));
  cockpit.pipelines[0].overrides.nodes = {};
  fs.writeFileSync(copie, JSON.stringify(cockpit));
  const verification = resoudreProjet(copie, { registre: root }).pipeline.nodes[0].params.verification;
  assert.deepEqual(verification, schemas.verification.parse(cockpit.verification));
  assert.equal(verification.prepareNetwork, true);
  assert.equal(verification.moteurEnLecture, "/agent-orchestrator");
  const installation = verification.prepare.find(c => c.args.includes("playwright"));
  assert.ok(installation, "Chromium doit être préparé avant les parcours");
  assert.equal(installation.command, "env");
  assert.equal(installation.args[0], "PLAYWRIGHT_BROWSERS_PATH=0");
  assert.ok(installation.args.includes("--only-shell"));
  assert.ok(!installation.args.includes("--with-deps"), "le run ne modifie pas les bibliothèques du poste");
  assert.equal(installation.cwd, "web/e2e");
  assert.ok(verification.prepare.some(c => c.command === "npm" && c.args[0] === "ci" && c.cwd === installation.cwd));
  const navigateur = verification.checks.filter(c => c.args.includes("test:e2e"));
  assert.equal(navigateur.length, 2, "maquette et vrai serveur sont obligatoires");
  assert.equal(navigateur.filter(c => c.args.includes("serveur/playwright.config.ts")).length, 1);
  for (const c of navigateur) {
    assert.equal(c.kind, "test");
    assert.equal(c.command, "env");
    assert.equal(c.args[0], installation.args[0]);
    assert.equal(c.cwd, "web");
    assert.ok(c.timeoutMs >= 600000 && c.timeoutMs <= 900000);
  }
  assert.ok(verification.checks.some(c => c.kind === "typecheck"));
  assert.ok(verification.checks.some(c => c.command === "npm" && c.args[0] === "test"));
  console.log("Cockpit : profil navigateur transmis au verify-project, préparation persistante et deux suites obligatoires OK");
  const yaml = require("node:module").createRequire(require.resolve("agent-orchestrator"))("yaml");
  const compose = yaml.parse(fs.readFileSync(path.join(__dirname, "../docker-compose.yaml"), "utf8"));
  const runner = compose.services.runner;
  const dockerfile = fs.readFileSync(path.join(__dirname, "../Dockerfile"), "utf8");
  const env = Object.fromEntries(runner.environment.map(v => {
    const i = v.indexOf("="); return [v.slice(0, i), v.slice(i + 1)];
  }));
  const autorises = Array.from({ length: Number(env.GIT_CONFIG_COUNT) }, (_, i) => {
    assert.equal(env[`GIT_CONFIG_KEY_${i}`], "safe.directory");
    return env[`GIT_CONFIG_VALUE_${i}`];
  });
  for (const id of fs.readdirSync(path.join(__dirname, "../projects"))) {
    const p = JSON.parse(fs.readFileSync(path.join(__dirname, `../projects/${id}/project.json`), "utf8"));
    if (p.repoWorkers) assert.equal(p.repoWorkers, `agenticos-git:/volume1/docker${p.repo}`,
      `${id} : passer par l'alias SSH du PC, sans adresse ni compte dans la fiche`);
  }
  for (const id of ["agent-registry", "agent-secrets"]) {
    const fichier = path.join(__dirname, `../projects/${id}/project.json`);
    const p = schemas.projet.parse(JSON.parse(fs.readFileSync(fichier, "utf8")));
    assert.equal(p.homeMachine, "pc");
    assert.equal(p.publier, true);
    assert.equal(p.pipelines[0].overrides.nodes["review-security"].enabled, true);
    assert.ok(p.verification.checks.some(c => c.kind === "test"));
    assert.ok(runner.volumes.includes(`/volume1/docker/git/${id}.git:${p.repo}`),
      `${id} exige une copie de travail montée en écriture pour les checkpoints`);
    assert.equal(p.repoWorkers, `agenticos-git:/volume1/docker${p.repo}`,
      `${id} : le PC doit pousser vers le même dépôt de travail que celui du runner`);
    assert.ok(autorises.includes(p.repo), `${id} doit être clonable malgré son propriétaire hôte`);
    assert.ok(dockerfile.includes(`git config --system --add safe.directory ${p.repo}`),
      `${id} : la réception des checkpoints exige aussi la confiance système de l’image, hors de l’environnement du client Git`);
  }
  assert.ok(runner.volumes.includes("./agent-registry:/app/agent-registry:ro"));
  const montagesGit = runner.volumes.filter(v => v.split(":")[1]?.startsWith("/git"));
  assert.ok(montagesGit.every(v => /^\/volume1\/docker\/git\/[^/:]+\.git:\/git\/[^/:]+\.git$/.test(v)),
    "seuls les dépôts de travail individuels sont accessibles, jamais /git entier ni /git/systeme");
  assert.equal(autorises.length, montagesGit.length);
  assert.equal(new Set(autorises).size, autorises.length);
  console.log("Projets système : profils valides et copies de travail partagées, isolées des miroirs de confiance OK");
  const sansProfil = path.join(root, "project.json"); const p = { ...brut }; delete p.verification;
  fs.writeFileSync(sansProfil, JSON.stringify(p));
  assert.throws(() => resoudreProjet(sansProfil, { registre: root }), /verification requise/);
  console.log("Profil de vérification : schema, placement, commandes operateur et refus sans profil OK");
} finally { fs.rmSync(root, { recursive: true, force: true }); }
