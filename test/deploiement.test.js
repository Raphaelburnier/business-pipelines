const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { echecBascule } = require("../src/livreur");
const { recette } = require("./fixtures/deploiement");
const { execFileSync } = require("node:child_process");

for (const scenario of ["restauration-echec", "restauration-malade"]) test(`restauration non confirmée : ${scenario}`, async () => {
  const f = recette(scenario);
  try {
    const fin = await f.lancer();
    assert.notEqual(fin.code, 0, fin.sortie);
    assert.equal(fs.readFileSync(path.join(f.business, "etat/preserve.txt"), "utf8"), "etat vivant");
    assert.ok(fs.existsSync(path.join(f.business, "etat/incident-livraison")), fin.sortie);
    const incident = fs.readFileSync(path.join(f.business, "etat/incident-livraison"), "utf8");
    assert.equal(echecBascule({ ...fin, etape: "restaurer" }, incident).issue, "echec");
    assert.doesNotMatch(fin.sortie, /rollback_code.*(not set|unbound)/);
  } finally { f.nettoyer(); }
});

function arrete(pid) {
  try { return ["Z", "X"].includes(fs.readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1][0]); }
  catch (err) { if (err.code === "ENOENT") return true; throw err; }
}

for (const modeSocket of [0o700, 0o777]) test(`le relais garde un dossier socket privé accessible après chown global (mode initial=${modeSocket.toString(8)})`, async () => {
  const f = recette("socket-prive", { modeSocket });
  try {
    const fin = await f.lancer();
    assert.equal(fin.code, 0, fin.sortie);
    assert.equal(fs.readFileSync(path.join(f.business, "app.txt"), "utf8"), "nouvelle version");
    assert.equal(fs.readFileSync(path.join(f.racine, "socket-owner"), "utf8"), "0:0");
    assert.equal(fs.statSync(path.join(f.business, "run-cockpit")).mode & 0o777, 0o700);
    assert.equal(fs.existsSync(path.join(f.business, "etat/incident-livraison")), false);
  } finally { f.nettoyer(); }
});

for (const [scenario, nouveau, restaure] of [["succes", true, false], ["avant-echec", false, false], ["apres-echec", false, true]]) {
  test(`vrai script de déploiement : ${scenario}`, async () => {
    const f = recette(scenario);
    try {
      const fin = await f.lancer();
      assert.equal(fin.signal, null, fin.sortie);
      assert.equal(fin.code === 0, nouveau, fin.sortie);
      assert.equal(fs.readFileSync(path.join(f.business, "app.txt"), "utf8"), nouveau ? "nouvelle version" : "ancienne version");
      assert.equal(fs.readFileSync(path.join(f.business, "etat/preserve.txt"), "utf8"), "etat vivant");
      assert.equal(fs.readFileSync(path.join(f.business, "codex/session-recette.json"), "utf8"), '{"session":"factice"}\n');
      const sauvegardes = path.join(f.racine, "docker/business-pipelines-backups");
      for (const fichier of fs.readdirSync(sauvegardes)) {
        const contenu = execFileSync("tar", ["-tzf", path.join(sauvegardes, fichier)], { encoding: "utf8" });
        assert.doesNotMatch(contenu, /business-pipelines\/(codex|specs|etat)\//);
      }
      assert.equal(fs.existsSync(path.join(f.business, "etat/incident-livraison")), false, fin.sortie);
      if (restaure) {
        assert.match(fin.sortie, /Restauration confirmée/);
        assert.equal(echecBascule({ ...fin, etape: "restaurer", dernieres: fin.sortie.split("\n") }).issue, "restauree");
        assert.equal(echecBascule({ ...fin, etape: "restaurer", dernieres: [] }).issue, "echec");
      }
    } finally { f.nettoyer(); }
  });
}

for (const scenario of ["avant-bloque", "restauration-bloquee", "signal", "signal-apres", "signal-sante"]) {
  test(`arrêt effectif du parent et du descendant : ${scenario}`, async () => {
    const f = recette(scenario);
    try {
      const debut = performance.now();
      const fin = await f.lancer({ env: scenario === "avant-bloque" ? { LIVRAISON_BUILD_TIMEOUT_SEC: "4" } :
        scenario === "restauration-bloquee" ? { LIVRAISON_ROLLBACK_TIMEOUT_SEC: "6" } : {}, interrompre: scenario.startsWith("signal") });
      assert.equal(fin.signal, null, fin.sortie);
      assert.notEqual(fin.code, 0, fin.sortie);
      assert.ok(performance.now() - debut < 20000, `arrêt trop tardif : ${fin.sortie}`);
      assert.ok(fs.existsSync(f.pids), `la commande bloquée a été atteinte : ${fin.sortie}`);
      for (const pid of JSON.parse(fs.readFileSync(f.pids))) assert.ok(arrete(pid), `descendant ${pid} encore actif\n${fin.sortie}`);
      assert.equal(fs.readFileSync(path.join(f.business, "app.txt"), "utf8"), "ancienne version");
      const incident = fs.existsSync(path.join(f.business, "etat/incident-livraison"));
      assert.equal(incident, scenario === "restauration-bloquee", fin.sortie);
      if (incident) {
        const suite = await f.lancer();
        assert.notEqual(suite.code, 0);
        assert.match(suite.sortie, /Livraison suspendue/);
      }
    } finally { f.nettoyer(); }
  });
}

test("un délai invalide est refusé avant toute commande Docker", async () => {
  const f = recette("succes");
  try {
    const fin = await f.lancer({ env: { LIVRAISON_ROLLBACK_TIMEOUT_SEC: "0" } });
    assert.notEqual(fin.code, 0);
    assert.match(fin.sortie, /Budget invalide/);
    assert.equal(fs.existsSync(path.join(f.racine, "docker.log")), false);
  } finally { f.nettoyer(); }
});

test("le budget de construction limite la phase cumulée, même avec des commandes courtes", async () => {
  const f = recette("phase-epuisee");
  try {
    const fin = await f.lancer({ env: { LIVRAISON_BUILD_TIMEOUT_SEC: "3" } });
    assert.equal(fin.signal, null, fin.sortie);
    assert.notEqual(fin.code, 0, fin.sortie);
    assert.doesNotMatch(fin.sortie, /Bascule\.\.\./);
    assert.equal(fs.readFileSync(path.join(f.business, "app.txt"), "utf8"), "ancienne version");
  } finally { f.nettoyer(); }
});

test("une interruption avant lecture de l'accusé setsid ne démarre pas la commande", async () => {
  const f = recette("signal-handshake");
  try {
    const debut = performance.now();
    const fin = await f.lancer();
    assert.equal(fin.signal, null, fin.sortie);
    assert.notEqual(fin.code, 0, fin.sortie);
    assert.ok(performance.now() - debut < 8000, fin.sortie);
    assert.equal(fs.existsSync(f.pids), false, `la commande ne doit pas avoir été autorisée\n${fin.sortie}`);
    assert.equal(fs.readFileSync(path.join(f.business, "app.txt"), "utf8"), "ancienne version");
  } finally { f.nettoyer(); }
});

for (const dejaIsole of [false, true]) test(`la bascule et sa restauration couvrent les services séparés (déjà isolé=${dejaIsole})`, async () => {
  const f = recette("apres-echec", { dejaIsole });
  try {
    const fin = await f.lancer();
    assert.notEqual(fin.code, 0, fin.sortie);
    assert.match(fin.sortie, /Restauration confirmée/);
    const commandes = fs.readFileSync(path.join(f.racine, "docker.log"), "utf8").trim().split("\n").filter(Boolean).map(l => JSON.parse(l));
    const lancements = commandes.filter(a => a[0] === "compose" && a[1] === "up");
    assert.equal(lancements.length, 2);
    assert.ok(lancements[0].includes("maitre")); assert.ok(lancements[0].includes("cockpit-relais"));
    assert.equal(lancements[1].includes("maitre"), dejaIsole);
    assert.equal(lancements[1].includes("cockpit-relais"), dejaIsole);
    const tags = commandes.filter(a => a[0] === "tag");
    assert.equal(tags.some(a => a[1] === "image-ancienne-business_maitre"), dejaIsole);
    assert.equal(tags.some(a => a[1] === "image-ancienne-business_cockpit_relais"), dejaIsole);
    assert.equal(fs.existsSync(path.join(f.business, "etat/incident-livraison")), false);
  } finally { f.nettoyer(); }
});

test("un maître séparé malade déclenche la restauration même si le cockpit répond", async () => {
  const f = recette("maitre-malade");
  try {
    const fin = await f.lancer({ env: { LIVRAISON_SWITCH_TIMEOUT_SEC: "4" } });
    assert.notEqual(fin.code, 0, fin.sortie);
    assert.match(fin.sortie, /Restauration confirmée/);
    assert.equal(fs.readFileSync(path.join(f.business, "app.txt"), "utf8"), "ancienne version");
  } finally { f.nettoyer(); }
});

test("une création partielle des nouveaux conteneurs permet encore le retour arrière", async () => {
  const f = recette("creation-partielle");
  try {
    const fin = await f.lancer();
    assert.notEqual(fin.code, 0, fin.sortie);
    assert.match(fin.sortie, /Restauration confirmée/);
    assert.equal(fs.readFileSync(path.join(f.business, "app.txt"), "utf8"), "ancienne version");
    assert.equal(fs.existsSync(path.join(f.business, "etat/incident-livraison")), false);
  } finally { f.nettoyer(); }
});

test("HARNESS_URL ne vient que de specs/compose.env, par motif strict", () => {
  const modele = fs.readFileSync(path.join(__dirname, "../deploy/nas/deploy.sh.modele"), "utf8");
  const debut = modele.indexOf("HARNESS_URL=\n");
  const fin = modele.indexOf("export HARNESS_URL\n");
  assert.ok(debut > 0 && fin > debut, "bloc HARNESS_URL introuvable dans le modèle");
  const bloc = `${modele.slice(debut, fin)}export HARNESS_URL\nprintf '%s' "$HARNESS_URL"\n`;
  const os = require("node:os");
  const lire = (contenu, envHerite = {}) => {
    const business = fs.mkdtempSync(path.join(os.tmpdir(), "harness-url-"));
    try {
      fs.mkdirSync(path.join(business, "specs"));
      if (contenu !== null) fs.writeFileSync(path.join(business, "specs/compose.env"), contenu);
      return execFileSync("sh", ["-c", bloc], { env: { PATH: process.env.PATH, BUSINESS: business, ...envHerite }, encoding: "utf8" });
    } finally { fs.rmSync(business, { recursive: true, force: true }); }
  };
  assert.equal(lire(null), "", "sans fichier, la fonction reste éteinte");
  assert.equal(lire(null, { HARNESS_URL: "http://autre.example:1" }), "", "une valeur héritée de l'environnement est ignorée");
  assert.equal(lire("COCKPIT_IDENTITE_SOCKET_SEULE=1\nHARNESS_URL=http://pc.exemple.ts.net:8765\n"), "http://pc.exemple.ts.net:8765");
  assert.equal(lire("HARNESS_URL=https://pc.exemple.ts.net:443\n"), "https://pc.exemple.ts.net:443");
  assert.equal(lire("HARNESS_URL=http://a.example:1\nHARNESS_URL=http://b.example:2\n"), "http://b.example:2", "la dernière ligne valide l'emporte");
  for (const piege of [
    "HARNESS_URL=http://pc.exemple.ts.net:8765/chemin",
    "HARNESS_URL=http://pc.exemple.ts.net:8765;id",
    "HARNESS_URL=http://$(id):8765",
    "HARNESS_URL=\"http://pc.exemple.ts.net:8765\"",
    "HARNESS_URL=ftp://pc.exemple.ts.net:21",
    "HARNESS_URL=http://pc.exemple.ts.net",
    "HARNESS_URL=http://pc.exemple.ts.net:8765 ",
    " HARNESS_URL=http://pc.exemple.ts.net:8765",
  ]) assert.equal(lire(`${piege}\n`), "", `valeur refusée : ${piege}`);
});
