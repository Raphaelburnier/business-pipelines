const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const net = require("node:net");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { lireListe, lireMaitre, creerProxy } = require("../src/sortie-runner");

const LISTE = path.join(__dirname, "../deploy/nas/sorties-runner.json");

function ecrireListe(domaines) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sortie-"));
  const fichier = path.join(dir, "liste.json");
  fs.writeFileSync(fichier, JSON.stringify({ domaines }));
  return { fichier, nettoyer: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test("la liste versionnée est valide et chaque domaine porte sa raison", () => {
  const domaines = lireListe(LISTE);
  assert.ok(domaines.has("api.anthropic.com"));
  for (const d of domaines) assert.doesNotMatch(d, /[*:\s]/);
});

test("la liste refuse joker, doublon, raison absente et liste vide", () => {
  const cas = [
    [[{ domaine: "*.openai.com", raison: "raison assez longue" }], /domaine invalide/],
    [[{ domaine: "Api.Anthropic.com", raison: "raison assez longue" }], /domaine invalide/],
    [[{ domaine: "exemple.org:443", raison: "raison assez longue" }], /domaine invalide/],
    [[{ domaine: "exemple.org", raison: "" }], /raison/],
    [[{ domaine: "exemple.org", raison: "raison assez longue" }, { domaine: "exemple.org", raison: "raison assez longue" }], /en double/],
    [[], /non vide/],
  ];
  for (const [domaines, motif] of cas) {
    const l = ecrireListe(domaines);
    try { assert.throws(() => lireListe(l.fichier), motif); } finally { l.nettoyer(); }
  }
});

test("l'adresse du maître est hôte:port, sinon refusée", () => {
  assert.deepEqual(lireMaitre("Maitre.local:650"), { hote: "maitre.local", port: 650 });
  assert.equal(lireMaitre(""), null);
  for (const mauvais of ["maitre", "maitre:0", "maitre:99999", "-x:650", "a b:650"]) assert.throws(() => lireMaitre(mauvais), /hôte:port/);
});

async function demarrer(options) {
  const journal = [];
  const serveur = creerProxy({ journal: (e) => journal.push(e), ...options });
  await new Promise((r) => serveur.listen(0, "127.0.0.1", r));
  return { serveur, journal, port: serveur.address().port };
}

function connecter(port, cible) {
  return new Promise((resolve, reject) => {
    const s = net.connect(port, "127.0.0.1", () => s.write(`CONNECT ${cible} HTTP/1.1\r\nHost: ${cible}\r\n\r\n`));
    let recu = "";
    s.on("data", (b) => {
      recu += b;
      if (recu.includes("\r\n\r\n")) resolve({ statut: Number(recu.split(" ")[1]), socket: s, reste: recu.split("\r\n\r\n")[1] });
    });
    s.on("error", reject);
  });
}

test("un tunnel vers le maître passe, un domaine hors liste est refusé et journalisé", async () => {
  const echo = net.createServer((s) => s.pipe(s));
  await new Promise((r) => echo.listen(0, "127.0.0.1", r));
  const maitre = { hote: "127.0.0.1", port: echo.address().port };
  const p = await demarrer({ domaines: new Set(["api.anthropic.com"]), maitre });
  try {
    const ok = await connecter(p.port, `127.0.0.1:${maitre.port}`);
    assert.equal(ok.statut, 200);
    const retour = new Promise((r) => ok.socket.once("data", (b) => r(String(b))));
    ok.socket.write("ping");
    assert.equal(await retour, "ping");
    ok.socket.destroy();

    const refus = await connecter(p.port, "exemple.org:443");
    assert.equal(refus.statut, 403);
    refus.socket.destroy();
    const portInterdit = await connecter(p.port, "api.anthropic.com:80");
    assert.equal(portInterdit.statut, 403);
    portInterdit.socket.destroy();
    assert.deepEqual(p.journal.filter((e) => e.event === "sortie.refus").map((e) => [e.cible, e.raison]),
      [["exemple.org:443", "hors-liste"], ["api.anthropic.com:80", "hors-liste"]]);
  } finally { p.serveur.close(); echo.close(); }
});

test("une requête HTTP en clair est refusée", async () => {
  const p = await demarrer({ domaines: new Set(["api.anthropic.com"]) });
  try {
    const r = await fetch(`http://127.0.0.1:${p.port}/http://api.anthropic.com/`);
    assert.equal(r.status, 403);
    assert.equal(p.journal.at(-1).raison, "methode");
  } finally { p.serveur.close(); }
});

test("deploy.sh tire l'adresse du maître de deploiement.env par motif strict", () => {
  const modele = fs.readFileSync(path.join(__dirname, "../deploy/nas/deploy.sh.modele"), "utf8");
  const debut = modele.indexOf("ORCH_SORTIE_MAITRE=\n"), fin = modele.indexOf("export ORCH_SORTIE_MAITRE\n");
  assert.ok(debut > 0 && fin > debut, "bloc ORCH_SORTIE_MAITRE introuvable");
  const bloc = `${modele.slice(debut, fin)}printf '%s' "$ORCH_SORTIE_MAITRE"\n`;
  const lire = (contenu) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sortie-env-"));
    try {
      const env = path.join(dir, "deploiement.env");
      if (contenu !== null) fs.writeFileSync(env, contenu);
      return execFileSync("sh", ["-c", bloc], { env: { PATH: process.env.PATH, ENV: env }, encoding: "utf8" });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  };
  assert.equal(lire("JETON=secret\nORCH_MAITRE_HOTE=maitre.exemple\nORCH_MAITRE_PORT=650\n"), "maitre.exemple:650");
  assert.equal(lire('ORCH_MAITRE_HOTE="maitre.exemple"\n'), "maitre.exemple:650");
  assert.equal(lire("ORCH_MAITRE_HOTE=maitre;rm -rf /\n"), "");
  assert.equal(lire(null), "");
});

test("le compose isole le runner derrière le proxy de sortie", () => {
  const { createRequire } = require("node:module");
  const { parse } = createRequire(require.resolve("agent-orchestrator"))("yaml");
  const c = parse(fs.readFileSync(path.join(__dirname, "../docker-compose.yaml"), "utf8"));
  const runner = c.services.runner, sortie = c.services["sortie-runner"];
  assert.equal(c.networks["execution-interne"].internal, true);
  assert.deepEqual(runner.networks, ["execution-interne"]);
  assert.deepEqual([...sortie.networks].sort(), ["execution-interne", "sortie"]);
  for (const [nom, s] of Object.entries(c.services)) if (nom !== "sortie-runner") assert.ok(!(s.networks || []).includes("sortie"), `${nom} ne doit pas joindre le réseau sortie`);
  for (const cle of ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy"]) assert.ok(runner.environment.includes(`${cle}=http://sortie-runner:8888`), cle);
  assert.ok(runner.environment.includes("NODE_USE_ENV_PROXY=1"));
  assert.equal(sortie.env_file, undefined);
  assert.equal(sortie.volumes, undefined);
  assert.equal(sortie.read_only, true);
  assert.deepEqual(sortie.cap_drop, ["ALL"]);
  assert.equal(sortie.user, "1100:1100");
});
