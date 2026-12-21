// Le vrai serveur du cockpit sur un état jetable, pour les parcours de web/e2e/serveur/.
//
// Le cockpit tourne avec les réglages d'identité du NAS (docker-compose.yaml) : conteneur,
// socket Unix seul chemin d'identité, nom de tailnet. Deux relais jouent `tailscale serve` :
// celui de 127.0.0.1 injecte une identité synthétique, celui de [::1] n'en injecte aucune.
// Les deux effacent les en-têtes d'identité reçus, comme le vrai relais. Aucun réglage
// d'authentification n'est assoupli : le refus vient du code de production.
//
// Aucun worker, aucun fournisseur de modèle, aucun appel réseau sortant : l'environnement du
// processus est reconstruit de zéro, HOME compris.
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ICI = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(ICI, "../..");
const RACINE = path.resolve(WEB, "..");

const ETAT = process.env.E2E_ETAT;
const PORT = Number(process.env.E2E_PORT);
const MUTATION = process.env.MUTATION_SERVEUR || "";
if (!ETAT || !path.isAbsolute(ETAT)) throw new Error("E2E_ETAT doit désigner un dossier temporaire absolu");
if (!Number.isInteger(PORT) || PORT < 1024) throw new Error("E2E_PORT invalide");

const IDENTITE = { login: "recette-e2e@example.test", nom: "Recette navigateur" };
// Le jeton de l'agent PC, tiré pour ce passage : les parcours jouent l'agent qui relaie les
// notes du vault. Le cockpit n'en reçoit que l'empreinte, comme sur le NAS.
const JETON_AGENT = crypto.randomBytes(32).toString("hex");

function ecrire(relatif, contenu) {
  const fichier = path.join(ETAT, relatif);
  fs.mkdirSync(path.dirname(fichier), { recursive: true });
  fs.writeFileSync(fichier, typeof contenu === "string" ? contenu : JSON.stringify(contenu, null, 2));
}

// Un projet, un pipeline documentaire d'une étape, un agent et un membre : le minimum que
// l'atelier résout. Rien ici ne désigne un vrai dépôt.
function preparerFixture() {
  fs.mkdirSync(ETAT, { recursive: true });
  ecrire("registre/agents/redacteur/v1/agent.md",
    "---\nname: redacteur\nversion: 1\ndescription: Rédiger une note synthétique\n" +
    "defaultLlm: {via: claude, model: sonnet}\nallowedTools: [Read, Write]\n---\nRédige la note demandée.\n");
  ecrire("registre/pipelines/note-recette/v1/pipeline.json", {
    name: "note-recette", version: 1, title: "Note de recette", workspace: "documents",
    nodes: [{ id: "rediger", type: "agent", agent: "redacteur@1", instruction: "Rédiger la note.", outputs: ["note.md"] }],
    edges: [],
  });
  ecrire("projects/recette/project.json", {
    id: "recette", name: "Projet de recette", business: "test", repo: path.join(ETAT, "depot-absent"),
    pipelines: [{ extends: "note-recette@1" }],
  });
  ecrire("equipe/agents.json", { agents: [
    { id: "ada", nom: "Ada", role: "Rédactrice", famille: "claude", llm: { via: "claude", model: "sonnet" }, registre: ["redacteur"], budgetMensuelUsd: null },
  ] });
  // L'identité injectée par le relais est l'opérateur : écrire dans les notes lui est réservé.
  ecrire("livraison.json", { autorises: [IDENTITE.login] });
  for (const dossier of ["approvals", "etat", "home"]) fs.mkdirSync(path.join(ETAT, dossier), { recursive: true });
  fs.writeFileSync(path.join(ETAT, "jeton-agent"), JETON_AGENT, { mode: 0o600 });
  ecrire("etat/pull-requests.json", { releveLe: new Date().toISOString(), depots: [{ depot: "example/project", ouvertes: [{
    numero: 3, titre: "Corriger une valeur métier", url: "https://example.invalid/pull/3", auteur: "agent-test", branche: "codex/test", base: "main", versDefaut: true,
    sha: "b".repeat(40), baseSha: "a".repeat(40), brouillon: false, fusionnable: true, etatFusion: "CLEAN", ci: { etat: "rouge", details: [] },
    sensibles: [], fichiers: 1, pourquoi: "Corriger une valeur métier.", creeeLe: new Date().toISOString(),
  }], fusionnees: [] }] });
}

// Le front servi est construit pour ce passage : la mutation de raccordement n'existe que
// dans ce dossier, jamais dans web/dist.
function construireFront() {
  const sortie = path.join(ETAT, "dist");
  const r = spawnSync("npx", ["vite", "build", "--config", "e2e/vite.config.ts", "--outDir", sortie, "--emptyOutDir", "--logLevel", "warn"], {
    cwd: WEB, stdio: "inherit", env: { ...process.env, MUTATION_SERVEUR: MUTATION, MUTATION_MAQUETTE: "" },
  });
  if (r.status !== 0) throw new Error(`construction du front en échec (${r.status})`);
  return sortie;
}

function demarrerCockpit(dist) {
  const socket = path.join(ETAT, "cockpit.sock");
  const env = {
    PATH: process.env.PATH,
    HOME: path.join(ETAT, "home"),
    NODE_NO_WARNINGS: "1",
    COCKPIT_PORT: String(PORT),
    COCKPIT_HOTE: "127.0.0.2",
    COCKPIT_CONTENEUR: "1",
    COCKPIT_SOCKET: socket,
    COCKPIT_IDENTITE_SOCKET_SEULE: "1",
    COCKPIT_TAILNET: "cockpit.e2e.invalid",
    COCKPIT_OPERATEUR_LOCAL: "processus-local",
    COCKPIT_WEB_DIR: dist,
    COCKPIT_PROJETS_DIR: path.join(ETAT, "projects"),
    COCKPIT_EQUIPE_ROSTER: path.join(ETAT, "equipe/agents.json"),
    ORCH_REGISTRE: path.join(ETAT, "registre"),
    ORCH_EVENT_STORE: path.join(ETAT, "etat/etat.sqlite"),
    LIVRAISON_AUTORISES_FICHIER: path.join(ETAT, "livraison.json"),
    APPROVALS_DIR: path.join(ETAT, "approvals"),
    REVUE_LOCALE_ACTIVE: "1",
    CONSEILLER_BASE: path.join(ETAT, "etat/conseiller.sqlite"),
    CONSEILLER_JETON_SHA256: crypto.createHash("sha256").update(JETON_AGENT).digest("hex"),
  };
  // Son propre groupe de processus : l'arrêt de Playwright vise le lanceur, qui arrête le
  // cockpit puis efface l'état. Sinon le cockpit mourrait en même temps et l'état resterait.
  const enfant = spawn(process.execPath, [path.join(RACINE, "bin/cockpit.js")], { cwd: ETAT, env, stdio: ["ignore", "inherit", "inherit"], detached: true });
  enfant.on("exit", (code, signal) => {
    console.error(`cockpit arrêté (${code ?? signal})`);
    process.exit(1);
  });
  return { enfant, socket };
}

// Ce que fait `tailscale serve` : effacer les en-têtes d'identité reçus, injecter ceux de
// l'appelant authentifié, relayer vers le socket.
function relais(hote, socket, identite) {
  const serveur = http.createServer((req, res) => {
    const entetes = Object.fromEntries(Object.entries(req.headers).filter(([nom]) => !nom.startsWith("tailscale-")));
    if (identite) Object.assign(entetes, { "tailscale-user-login": identite.login, "tailscale-user-name": identite.nom });
    const amont = http.request({ socketPath: socket, method: req.method, path: req.url, headers: entetes }, (r) => {
      res.writeHead(r.statusCode ?? 502, r.headers);
      r.pipe(res);
    });
    amont.on("error", (err) => { res.writeHead(502); res.end(`relais : ${err.message}`); });
    req.pipe(amont);
  });
  return new Promise((ok, ko) => serveur.once("error", ko).listen(PORT, hote, () => ok(serveur)));
}

async function attendreSocket(socket) {
  for (let i = 0; i < 200; i++) {
    if (fs.existsSync(socket)) return;
    await new Promise((ok) => setTimeout(ok, 50));
  }
  throw new Error("le socket du cockpit n'est pas apparu");
}

preparerFixture();
const dist = construireFront();
const { enfant, socket } = demarrerCockpit(dist);
await attendreSocket(socket);
await relais("127.0.0.1", socket, IDENTITE);
await relais("::1", socket, null);
console.log(`Relais prêts : http://127.0.0.1:${PORT} (identité ${IDENTITE.login}), http://[::1]:${PORT} (sans identité)`);
// Playwright arrête le lanceur à la fin du passage. La base n'est gardée que sur demande,
// pour l'inspecter après un échec ; rapports et traces restent dans web/.
function arreter() {
  enfant.removeAllListeners("exit");
  enfant.once("exit", () => {
    if (process.env.E2E_GARDER_ETAT !== "1") fs.rmSync(ETAT, { recursive: true, force: true });
    process.exit(0);
  });
  enfant.kill();
}
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, arreter);
