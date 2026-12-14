// « Relancer depuis le blocage » par HTTP : socket tailnet, origine du cockpit, opérateur
// inscrit, run en échec, et un nœud qui vient du moteur, jamais du corps de la requête.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), http = require("node:http");
const { spawn } = require("node:child_process");
const { EventStore } = require("agent-orchestrator");
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

const RELANCE = require("agent-orchestrator/packages/schemas/commandes").KINDS.includes("run.rerun");

test("la relance exige l'opérateur, un run en échec, et ne dépose qu'une commande run.rerun", { skip: !RELANCE && "moteur sans run.rerun" }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "api-relance-")), file = path.join(dir, "events.sqlite"), socket = path.join(dir, "cockpit.sock");
  const store = new EventStore(file);
  const reussi = store.creerRun({ pipelineRef: "recette@1", projectId: "demo" });
  store.statutRun(reussi, "succeeded");
  const echoue = store.creerRun({ pipelineRef: "recette@1", projectId: "demo" });
  const amont = store.creerEtape({ runId: echoue, nodeId: "plan" });
  store.majEtape(amont, { status: "succeeded" });
  const etape = store.creerEtape({ runId: echoue, nodeId: "redaction", machineId: "pc", llmVia: "claude", llmModel: "sonnet" });
  store.emettre({ type: "node.failed", runId: echoue, payload: { node: "redaction", error: "plafond de tours atteint" } });
  store.majEtape(etape, { status: "failed" });
  store.statutRun(echoue, "failed");
  const droits = path.join(dir, "droits.json");
  fs.writeFileSync(droits, JSON.stringify({ autorises: ["operator@example.invalid"] }));
  const fichierCle = path.join(dir, "signature.key");
  fs.writeFileSync(fichierCle, Buffer.from("k".repeat(48)));
  const reserve = http.createServer();
  await new Promise((r) => reserve.listen(0, "127.0.0.1", r));
  const port = reserve.address().port;
  await new Promise((r) => reserve.close(r));
  const child = spawn(process.execPath, [path.resolve(__dirname, "../bin/cockpit.js")], { env: { ...process.env, COMMANDES_CLE_FICHIER: fichierCle,
    COCKPIT_PORT: String(port), COCKPIT_HOTE: "127.0.0.1", COCKPIT_CONTENEUR: "1", COCKPIT_SOCKET: socket, COCKPIT_IDENTITE_SOCKET_SEULE: "1",
    COCKPIT_TAILNET: "cockpit.example.invalid", ORCH_EVENT_STORE: file, LIVRAISON_AUTORISES_FICHIER: droits, APPROVALS_DIR: dir,
    CONSEILLER_BASE: path.join(dir, "conseiller.sqlite") }, stdio: ["ignore", "pipe", "pipe"] });
  let logs = "";
  child.stdout.on("data", (b) => (logs += b));
  child.stderr.on("data", (b) => (logs += b));
  const demander = (chemin, { methode = "GET", qui = "operator@example.invalid", origin, corps = {} } = {}) => new Promise((resolve, reject) => {
    const headers = { Host: "cockpit.example.invalid", ...(qui ? { "Tailscale-User-Login": qui } : {}), ...(origin ? { Origin: origin } : {}), "Content-Type": "application/json" };
    const q = http.request({ socketPath: socket, path: chemin, method: methode, headers }, (r) => {
      let t = "";
      r.on("data", (b) => (t += b));
      r.on("end", () => resolve({ status: r.statusCode, body: JSON.parse(t) }));
    });
    q.on("error", reject);
    q.end(methode === "POST" ? JSON.stringify(corps) : undefined);
  });
  try {
    for (let i = 0; i < 200 && !logs.includes("Cockpit sur"); i++) await pause(25);
    assert.ok(logs.includes("Cockpit sur"), logs);
    const chemin = `/api/runs/${echoue}/relancer`;
    assert.equal((await demander(chemin, { methode: "POST", origin: "https://evil.example.invalid" })).status, 403);
    assert.equal((await demander(chemin, { methode: "POST", qui: "other@example.invalid" })).status, 403);
    assert.equal((await demander("/api/runs/inconnu/relancer", { methode: "POST" })).status, 404);
    assert.equal((await demander(`/api/runs/${reussi}/relancer`, { methode: "POST" })).status, 409);
    assert.equal(store.commandes().length, 0);

    const vue = await demander(`/api/runs/${echoue}`);
    assert.deepEqual([vue.body.echec.noeud, vue.body.echec.message, vue.body.echec.relancable], ["redaction", "plafond de tours atteint", true]);

    const premier = await demander(chemin, { methode: "POST", corps: { depuis: "plan" } });
    assert.equal(premier.status, 202);
    assert.equal(premier.body.depuis, "redaction", "le nœud vient du moteur, pas du corps");
    const commande = store.commande(premier.body.commande.id);
    assert.equal(commande.kind, "run.rerun");
    assert.deepEqual(commande.payload, { runId: echoue, depuis: "redaction" });
    assert.equal(commande.par, "operator@example.invalid");
    assert.equal((await demander(chemin, { methode: "POST" })).status, 409, "une seconde relance attend l'issue de la première");
    assert.equal(store.commandes().length, 1);
    assert.equal(store.run(echoue).status, "failed", "le serveur ne relance rien lui-même : il dépose la commande");
  } finally { child.kill(); store.fermer(); }
});
