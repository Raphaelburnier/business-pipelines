// La raison d'un run en échec vient de run.finished, pas du code de sortie de orch.js
// (run 0.7 du 22 octobre : « processus terminé en code 1 » pour un plafond de tours).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { EventStore } = require("agent-orchestrator");
const { raisonEchec } = require("../src/echec-run");

function storeNeuf() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "echec-run-"));
  return new EventStore(path.join(dir, "events.sqlite"));
}

test("un run en échec rend l'erreur écrite par le moteur, sur sa première ligne", () => {
  const store = storeNeuf();
  const runId = store.creerRun({ pipelineRef: "demo@1" });
  const debut = new Date(Date.now() - 1000).toISOString();
  store.emettre({ type: "run.finished", runId, payload: { status: "failed", error: "Agent \"plan\" a épuisé son plafond de 35 turns\ndétail" } });
  assert.equal(raisonEchec(store, runId, { code: 1, debut }), "Agent \"plan\" a épuisé son plafond de 35 turns");
});

test("sans fin écrite depuis ce lancement, le code de sortie reste la raison", () => {
  const store = storeNeuf();
  const runId = store.creerRun({ pipelineRef: "demo@1" });
  // Un segment précédent d'un run repris : son erreur ne décrit pas ce lancement.
  store.emettre({ type: "run.finished", runId, payload: { status: "failed", error: "ancienne erreur" } });
  const debut = new Date(Date.now() + 60_000).toISOString();
  assert.equal(raisonEchec(store, runId, { code: 1, debut }), "processus terminé en code 1");
  assert.equal(raisonEchec(store, null, { code: 2 }), "processus terminé en code 2");
});

test("une erreur de lancement et une fin réussie ne sont pas remplacées", () => {
  const store = storeNeuf();
  const runId = store.creerRun({ pipelineRef: "demo@1" });
  store.emettre({ type: "run.finished", runId, payload: { status: "succeeded" } });
  assert.equal(raisonEchec(store, runId, { code: 1 }), "processus terminé en code 1");
  assert.equal(raisonEchec(store, runId, { code: 1, erreur: "spawn ENOENT" }), "spawn ENOENT");
});

const { detailEchec } = require("../src/echec-run");
// Le moteur de la branche par défaut peut précéder `run.rerun` : la CI du cockpit construit avec.
const RELANCE = require("agent-orchestrator/packages/schemas/commandes").KINDS.includes("run.rerun");
const { cockpit } = require("agent-orchestrator/packages/schemas/cockpit");
const api = require("../src/api-lecture");

function runEchoue(store, { erreurNoeud = "Agent \"code\" : tests rouges" } = {}) {
  const runId = store.creerRun({ pipelineRef: "demo@1", projectId: "demo" });
  const plan = store.creerEtape({ runId, nodeId: "plan" });
  store.majEtape(plan, { status: "succeeded" });
  const code = store.creerEtape({ runId, nodeId: "code", llmVia: "claude", llmModel: "sonnet", machineId: "pc", agentRef: "dev@3" });
  store.emettre({ type: "node.failed", runId, stepId: code, payload: { node: "code", error: erreurNoeud } });
  store.majEtape(code, { status: "failed" });
  store.statutRun(runId, "failed");
  store.emettre({ type: "run.finished", runId, payload: { status: "failed", error: "Le pipeline s'est arrêté" } });
  return runId;
}

test("le détail d'un échec nomme le nœud, l'agent, le runtime et l'erreur du nœud", () => {
  const store = storeNeuf();
  const runId = runEchoue(store);
  const echec = detailEchec(store, store.run(runId), store.evenements({ runId }));
  assert.deepEqual([echec.noeud, echec.agent, echec.runtime, echec.modele, echec.machine, echec.message],
    ["code", "dev@3", "claude", "sonnet", "pc", "Agent \"code\" : tests rouges"]);
  assert.equal(echec.relancable, RELANCE);
  if (!RELANCE) assert.match(echec.motifNonRelancable, /moteur installé/);
  const detail = api.run(store, runId);
  assert.equal(detail.echec.noeud, "code");
  if (cockpit.runDetaille.shape.echec) assert.deepEqual(cockpit.runDetaille.parse(detail).echec, detail.echec);
});

test("l'erreur affichée est masquée et bornée", () => {
  const store = storeNeuf();
  const runId = runEchoue(store, { erreurNoeud: `push refusé pour ghp_${"a".repeat(36)} vers 100.64.1.2 ${"x".repeat(3000)}` });
  const { message } = detailEchec(store, store.run(runId), store.evenements({ runId }));
  assert.ok(!message.includes("ghp_") && !message.includes("100.64.1.2"));
  assert.ok(message.includes("[secret masqué]") && message.length <= 2000);
});

test("un run qui n'est pas en échec n'a pas de détail ; un échec hors nœud n'est pas relançable", () => {
  const store = storeNeuf();
  const reussi = store.creerRun({ pipelineRef: "demo@1" });
  store.statutRun(reussi, "succeeded");
  assert.equal(detailEchec(store, store.run(reussi), []), null);
  assert.equal(api.run(store, reussi).echec, undefined);
  const prepa = store.creerRun({ pipelineRef: "demo@1" });
  store.statutRun(prepa, "failed");
  store.emettre({ type: "run.finished", runId: prepa, payload: { status: "failed", error: "clone impossible" } });
  const echec = detailEchec(store, store.run(prepa), store.evenements({ runId: prepa }));
  assert.equal(echec.noeud, null);
  assert.equal(echec.message, "clone impossible");
  assert.equal(echec.relancable, false);
  assert.match(echec.motifNonRelancable, /pas dans une étape/);
});

test("une relance en file rend le run non relançable jusqu'à son issue", { skip: !RELANCE && "moteur sans run.rerun" }, () => {
  const store = storeNeuf();
  const runId = runEchoue(store);
  store.demanderRelance({ runId, depuis: "code", par: "raphael@example.com", canal: "tailnet" });
  const echec = detailEchec(store, store.run(runId), store.evenements({ runId }));
  assert.equal(echec.relancable, false);
  assert.match(echec.motifNonRelancable, /déjà en cours/);
});
