// Rejoue les routes du cockpit relevées avant le découpage de bin/cockpit.js (étape 18.19).
//
// Chaque requête passe sur un vrai serveur, une base et des dossiers temporaires. On compare
// le code, les en-têtes qui portent une décision, la forme du corps et le message d'erreur à
// test/fixtures/routes-avant-decoupage.json. Un module qui change d'ordre, de contrôle ou de
// message se voit ici. `--enregistrer` réécrit ce relevé : seulement sur le code d'avant un
// déplacement, jamais pour faire passer un découpage.
const assert = require("node:assert");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { EventStore } = require("agent-orchestrator");

const RACINE = path.resolve(__dirname, "..");
const RELEVE = path.join(__dirname, "fixtures", "routes-avant-decoupage.json");
const ENREGISTRER = process.argv.includes("--enregistrer");
const TAILNET = "cockpit.exemple.ts.net";
const OPERATEUR = "raph@exemple.ch";
const UUID_LIBRE = "00000000-0000-4000-8000-000000000000";
const TIERS = { origin: "https://autre.example" };
const TEXTE = { "content-type": "text/plain" };
const SIGNE = { "tailscale-user-login": OPERATEUR, host: TAILNET };

// Serveur local : opérateur de la console. Serveur tailnet : identité par le socket seul,
// opérateur inscrit pour les routes réservées.
const LOCAL = [
  ["GET", "/sante"],
  ["GET", "/api/runs", { entetes: { host: "pirate.example" } }],
  ["GET", "/manifest.webmanifest"], ["GET", "/sw.js"], ["GET", "/icone-192.png"],
  ["GET", "/api/sante"],
  ["GET", "/app/?source=maquette"],
  ["GET", "/"], ["GET", "/taskboard/taches"], ["GET", "/decisions/pipelines"], ["GET", "/assets/app.js"], ["GET", "/assets/absent.js"],
  ["GET", "/api/approbations"],
  ["POST", `/api/approbations-runs/${UUID_LIBRE}`, { corps: {}, entetes: TIERS }],
  ["POST", `/api/approbations-runs/${UUID_LIBRE}`, { corps: { decision: "approved" } }],
  ["GET", "/api/etat"],
  ["POST", "/api/decider", { corps: {}, entetes: TIERS }],
  ["POST", "/api/decider", { brut: "x", entetes: TEXTE }],
  ["POST", "/api/decider", { brut: "{" }],
  ["POST", "/api/decider", { corps: { dossier: "absent", empreinte: "x", decisions: [] } }],
  ["GET", "/api/conseiller/dossiers/x"], ["GET", "/api/conseiller/fils"],
  ["POST", "/api/quota/claude", { corps: {} }],
  ["GET", "/api/quota/reserve-claude"], ["GET", "/api/quota/reserve-codex"],
  ["POST", "/api/quota/reserve-claude", { corps: { active: true, seuilUtilise: 80 } }],
  ["GET", "/api/pull-requests"], ["PUT", "/api/pull-requests", { corps: {} }],
  ["POST", "/api/pull-requests/fusions", { corps: {}, entetes: TIERS }],
  ["POST", "/api/pull-requests/fusions", { corps: { depot: "x", numero: 1 } }],
  ["POST", "/api/pull-requests/ci-relances", { corps: {} }],
  ["GET", "/api/livraison"],
  ["POST", "/api/livraisons", { corps: {}, entetes: TIERS }],
  ["POST", "/api/livraisons", { brut: "x", entetes: TEXTE }],
  ["POST", "/api/livraisons", { brut: "{" }],
  ["POST", "/api/livraisons", { corps: {} }],
  ["GET", "/api/ai-studio/jobs"], ["GET", "/api/finance/snapshots"],
  ["GET", "/api/equipes/marketing/options"], ["GET", "/api/atelier/catalogue"], ["GET", "/api/natures"],
  ["POST", "/api/missions/plan", { corps: {} }],
  ["GET", "/api/projects/marketing/mission"], ["GET", "/api/projects/marketing/mission?pipeline=-1"],
  ["POST", "/api/avenir/objectifs/1.1/priorite", { corps: { priorite: "haute" }, entetes: TIERS }],
  ["POST", "/api/avenir/objectifs/1.1/priorite", { corps: { priorite: "critique" } }],
  ["POST", "/api/avenir/objectifs/1.1/priorite", { corps: { priorite: "haute" } }],
  ["POST", "/api/avenir/objectifs/a%ZZ/priorite", { corps: { priorite: "haute" } }],
  ["POST", "/api/runs/{run}/reprise", { corps: {} }],
  ["GET", "/api/execution"],
  ["POST", "/api/execution/pause", { corps: {} }],
  ["POST", `/api/runs/${UUID_LIBRE}/annuler`, { corps: {} }],
  ["POST", "/api/runs", { corps: {}, entetes: TIERS }],
  ["POST", "/api/runs", { brut: "x", entetes: TEXTE }],
  ["POST", "/api/runs", { brut: "{" }],
  ["POST", "/api/runs", { corps: { demande: {} } }],
  ["POST", "/api/runs", { corps: { projectId: "marketing", pipelineIndex: 0, llmOverrides: { "*": { via: "omniroute", model: "x" } } } }],
  ["POST", "/api/runs", { corps: { projectId: "marketing", pipelineIndex: 0 } }],
  ["GET", "/api/avenir/objectifs?limite=5"],
  ["GET", "/api/commands/{commande}"], ["GET", "/api/commands/inconnue"],
  ["GET", "/api/runs"], ["GET", "/api/runs?project=marketing&status=succeeded"], ["GET", "/api/runs?status=fini"],
  ["GET", "/api/runs/{run}"], ["GET", "/api/runs/inconnu"],
  ["GET", "/api/machines"], ["GET", "/api/topology"], ["GET", "/api/usage"], ["GET", "/api/pipelines/resultats"],
  ["GET", "/api/modeles"],
  ["GET", "/api/stream?run={run}", { flux: true }],
  ["GET", "/api/equipe"], ["GET", "/api/equipe/photos/absente"],
  ["POST", "/api/equipe/profil", { corps: {}, entetes: TIERS }],
  ["POST", "/api/equipe/profil", { corps: { agent: "inconnu" } }],
  ["GET", "/api/pipelines"],
  ["POST", "/api/pipelines/rattacher", { corps: {} }],
  ["POST", "/api/pipelines/nom", { corps: { pipeline: "inconnu@1", nom: "x" } }],
  ["POST", "/api/equipe/affectations", { corps: { agents: [] } }],
  ["GET", "/api/chat"], ["GET", "/api/chat/inconnu"], ["DELETE", "/api/chat"],
  ["POST", "/api/chat", { corps: { contenu: "" } }],
  ["GET", "/api/inconnue"], ["GET", "/inconnue"], ["POST", "/inconnue", { corps: {} }],
];

const PAR_TAILNET = [
  ["GET", "/sante", { socket: true }],
  ["GET", "/api/runs", { entetes: { host: TAILNET } }],
  ["GET", "/api/runs", { entetes: SIGNE }],
  ["GET", "/api/runs", { socket: true, entetes: { host: TAILNET } }],
  ["GET", "/api/execution", { socket: true, entetes: SIGNE }],
  ["POST", "/api/execution/pause", { socket: true, entetes: SIGNE, corps: { pause: true }, origine: true }],
  ["POST", `/api/runs/${UUID_LIBRE}/annuler`, { socket: true, entetes: SIGNE, corps: {}, origine: true }],
  ["GET", "/api/quota/reserve-claude", { socket: true, entetes: SIGNE }],
  ["POST", "/api/quota/reserve-claude", { socket: true, entetes: SIGNE, corps: { active: true }, origine: true }],
  ["POST", "/api/livraisons", { socket: true, entetes: SIGNE, corps: { cible: "x" }, origine: true }],
  ["POST", "/api/pull-requests/fusions", { socket: true, entetes: SIGNE, corps: { depot: "x", numero: 1 }, origine: true }],
  ["POST", "/api/pipelines/rattacher", { socket: true, entetes: SIGNE, corps: {}, origine: true }],
  ["GET", "/api/pipelines", { socket: true, entetes: SIGNE }],
  ["GET", "/api/approbations", { socket: true, entetes: SIGNE }],
];

function bac() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "rejeu-")));
  const base = path.join(dir, "etat", "events.sqlite");
  fs.mkdirSync(path.dirname(base));
  const store = new EventStore(base);
  store.majMachine({ id: "pc", state: "online", heartbeat: true, meta: { mac: "aa:bb:cc:dd:ee:ff" } });
  const run = store.creerRun({ pipelineRef: "marketing@1", projectId: "marketing", trigger: "test" });
  const etape = store.creerEtape({ runId: run, nodeId: "economie", type: "agent", machineId: "pc" });
  store.majEtape(etape, { status: "succeeded", estCostUsd: 0.2 });
  store.statutRun(run, "succeeded");
  store.emettre({ type: "run.started", runId: run, payload: {} });
  const commande = store.creerCommande({ kind: "run.start", payload: { projectId: "marketing", pipelineIndex: 0 }, par: "test", canal: "local" });
  store.fermer();
  const web = path.join(dir, "web");
  fs.mkdirSync(path.join(web, "assets"), { recursive: true });
  fs.writeFileSync(path.join(web, "index.html"), "<!doctype html><title>cockpit</title>");
  fs.writeFileSync(path.join(web, "assets", "app.js"), "console.log(1);");
  fs.writeFileSync(path.join(dir, "autorises.json"), JSON.stringify({ autorises: [OPERATEUR] }));
  for (const d of ["approvals", "registre", "ai", "finance"]) fs.mkdirSync(path.join(dir, d));
  return { dir, base, web, valeurs: { run, commande: commande.id } };
}

function demarrer(b, port, env) {
  const enfant = spawn(process.execPath, [path.join(RACINE, "bin", "cockpit.js")], {
    cwd: b.dir,
    env: {
      PATH: process.env.PATH, HOME: b.dir, COCKPIT_PORT: String(port), APPROVALS_DIR: path.join(b.dir, "approvals"),
      ORCH_EVENT_STORE: b.base, ORCH_REGISTRE: path.join(b.dir, "registre"), COCKPIT_WEB_DIR: b.web,
      COCKPIT_CATALOGUE_MODELES: path.join(b.dir, "modeles.json"), LIVRAISON_AUTORISES_FICHIER: path.join(b.dir, "autorises.json"),
      AI_STUDIO_STORAGE_ROOT: path.join(b.dir, "ai"), AI_STUDIO_ARCHIVE_ROOT: path.join(b.dir, "ai"), AI_STUDIO_MODELS_ROOT: path.join(b.dir, "ai"),
      FINANCE_STORAGE_ROOT: path.join(b.dir, "finance"), ...env,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  return new Promise((resoudre, rejeter) => {
    const minuterie = setTimeout(() => rejeter(new Error("le cockpit n'a pas démarré")), 10_000);
    enfant.stdout.on("data", (d) => {
      if (String(d).includes("Cockpit sur")) { clearTimeout(minuterie); resoudre(enfant); }
    });
    enfant.on("exit", (code) => rejeter(new Error(`cockpit arrêté avant d'écouter (code ${code})`)));
  });
}

// Ce qui varie d'un passage à l'autre (dossiers, identifiants, dates) devient un repère.
function normaliser(texte, b) {
  return String(texte)
    .split(b.dir).join("<BAC>")
    .split(RACINE).join("<RACINE>")
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<uuid>")
    .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z/g, "<date>");
}

function forme(v, b) {
  if (Array.isArray(v)) return [...new Set(v.map((e) => JSON.stringify(forme(e, b))))].sort().map((e) => JSON.parse(e));
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.keys(v).map((k) => [normaliser(k, b), forme(v[k], b)]).sort(([a], [c]) => a.localeCompare(c)));
  }
  return v === null ? null : typeof v;
}

// Le livreur ajoute le manifeste au contexte Docker après l'export Git. Les versions
// correspondent à ce manifeste, tandis que le reste du contrat reste comparé au relevé.
function versionsAttendues() {
  const manifeste = fs.readFileSync(path.join(RACINE, ".release"), { encoding: "utf8", flag: "r" });
  const entrees = [...manifeste.matchAll(/^(cockpit|moteur|registre)=([0-9a-f]{40})$/gm)];
  return Object.fromEntries(entrees.map(([, depot, sha]) => [depot, sha]));
}

function envoyer(port, socket, [methode, gabarit, o = {}], b) {
  const chemin = gabarit.replace(/\{(\w+)\}/g, (_, cle) => b.valeurs[cle]);
  const brut = o.brut ?? (o.corps === undefined ? null : JSON.stringify(o.corps));
  const entetes = { host: `127.0.0.1:${port}`, ...(brut === null ? {} : { "content-type": "application/json" }),
    ...(o.origine ? { origin: `https://${TAILNET}` } : {}), ...(o.entetes || {}) };
  if (brut !== null) entetes["content-length"] = Buffer.byteLength(brut);
  return new Promise((resoudre, rejeter) => {
    const cible = o.socket ? { socketPath: socket } : { host: "127.0.0.1", port };
    const req = http.request({ ...cible, method: methode, path: chemin, headers: entetes }, (res) => {
      const reponse = { code: res.statusCode, type: res.headers["content-type"] ?? null, cache: res.headers["cache-control"] ?? null,
        location: res.headers.location ?? null };
      if (o.flux) { res.destroy(); return resoudre(reponse); }
      const morceaux = [];
      res.on("data", (d) => morceaux.push(d));
      res.on("end", () => {
        const corps = Buffer.concat(morceaux);
        if (/json/.test(reponse.type || "")) {
          const lu = JSON.parse(corps.toString("utf8"));
          if (methode === "GET" && chemin === "/api/sante") {
            reponse.versions = lu.versions;
            delete lu.versions;
          }
          reponse.forme = forme(lu, b);
          if (typeof lu.erreur === "string") reponse.erreur = normaliser(lu.erreur, b);
        } else if (/text\/plain/.test(reponse.type || "")) reponse.texte = normaliser(corps.toString("utf8"), b);
        else reponse.octets = corps.length;
        resoudre(reponse);
      });
    });
    req.on("error", rejeter);
    req.setTimeout(10_000, () => req.destroy(new Error(`${methode} ${chemin} sans réponse`)));
    req.end(brut ?? undefined);
  });
}

async function rejouer(liste, port, socket, b) {
  const sortie = [];
  for (const [methode, chemin, options] of liste) {
    const requete = `${methode} ${chemin}${options?.socket ? " (socket)" : ""}`;
    const { versions, ...reponse } = await envoyer(port, socket, [methode, chemin, options], b);
    if (methode === "GET" && chemin === "/api/sante") {
      assert.deepStrictEqual(versions, b.versions, `${requete} : versions publiées par le manifeste`);
    }
    sortie.push({ requete, reponse });
  }
  return sortie;
}

test("chaque route répond comme avant le découpage de bin/cockpit.js", async () => {
  const b = bac();
  if (fs.existsSync(path.join(RACINE, ".release"))) b.versions = versionsAttendues();
  const socket = path.join(b.dir, "cockpit.sock");
  const local = await demarrer(b, 4711, { COCKPIT_OPERATEUR_LOCAL: "test" });
  let releve;
  try { releve = { local: await rejouer(LOCAL, 4711, null, b) }; } finally { local.kill(); }
  const tailnet = await demarrer(b, 4712, { COCKPIT_OPERATEUR_LOCAL: "test", COCKPIT_TAILNET: TAILNET, COCKPIT_SOCKET: socket, COCKPIT_IDENTITE_SOCKET_SEULE: "1" });
  try { releve.tailnet = await rejouer(PAR_TAILNET, 4712, socket, b); } finally { tailnet.kill(); }

  if (ENREGISTRER) {
    fs.writeFileSync(RELEVE, JSON.stringify(releve, null, 1) + "\n");
    return;
  }
  const attendu = JSON.parse(fs.readFileSync(RELEVE, "utf8"));
  for (const serveur of ["local", "tailnet"]) {
    assert.deepStrictEqual(releve[serveur].map((r) => r.requete), attendu[serveur].map((r) => r.requete), `liste ${serveur} modifiée`);
    releve[serveur].forEach((r, i) => assert.deepStrictEqual(r.reponse, attendu[serveur][i].reponse, `${serveur} : ${r.requete}`));
  }
});
