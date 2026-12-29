#!/usr/bin/env node
//
// Cockpit d'approbation. Une page qui lit la boîte de réception, montre les plans en
// attente et écrit les décisions.
//
// Elle n'écoute que sur 127.0.0.1, et c'est une exigence, plus seulement une précaution.
// Dans un conteneur cette adresse la rendrait injoignable, et la publication loopback de
// l'hôte reprend alors le rôle : ce déplacement se déclare par COCKPIT_CONTENEUR=1 et
// n'arrive jamais par défaut. Le téléphone y accède par Tailscale, qui termine le TLS sur
// un vrai nom et relaie vers localhost. Tailscale n'injecte l'identité de l'appelant que
// si le service reste local : ouvrir l'écoute laisserait n'importe qui sur le réseau
// fabriquer cette identité. Le détail est dans src/acces.js.
//
// Les défenses, et l'incident que chacune vise :
//
//   - écoute loopback seule, plus le relais Tailscale au-dessus. Un cockpit d'approbation
//     joignable sans authentification est une porte ouverte sur le compte marchand. La
//     seule exception est le conteneur, où lier la boucle locale rend le service
//     injoignable même publié, et où la publication loopback de l'hôte porte alors le
//     confinement. Elle se déclare, elle ne se devine pas : voir adresseEcoute() ;
//   - liste blanche d'hôtes. Sans elle, un site visité dans le même navigateur fait
//     pointer un nom vers 127.0.0.1 et parle au serveur à ta place ;
//   - vérification de l'origine et du type de contenu sur les écritures. Tant que la page
//     n'était joignable qu'en loopback, aucun site tiers ne pouvait viser une URL stable.
//     Sous un nom de domaine réel, un formulaire hébergé ailleurs le peut, et un POST de
//     formulaire échappe au contrôle préalable CORS ;
//   - le corps de la requête ne fournit plus que le dossier, l'empreinte et les décisions.
//     Il était étalé tel quel dans l'appel à enregistrer(), donc il pouvait redéfinir
//     approvalsDir et faire écrire le registre n'importe où sur le disque. La liaison
//     loopback était tout ce qui empêchait ça ;
//   - la signature vient du canal, jamais du corps. Un champ texte libre laisse écrire
//     n'importe quel nom, y compris par distraction ;
//   - tout texte affiché est échappé. Les justifications sont écrites par un modèle, et
//     du texte de modèle rendu tel quel dans une page est une injection en attente ;
//   - aucune exception ne sort du gestionnaire. Il est `async`, donc ce qui en sortait
//     devenait une promesse rejetée que Node ne rattrape pas : le processus mourait. Une
//     boîte de réception tronquée tuait le cockpit à chaque requête, et systemd finissait
//     par renoncer à le relancer ;
//   - l'identifiant d'une action voyage dans un attribut de données, pas dans un nom de
//     champ à redécouper. Le découpage supposait qu'un nom de dossier tenait en un
//     segment, et rendait un autre identifiant dès qu'il portait un underscore.
const fs = require("fs");
const http = require("http");
const path = require("path");
const { envLoader, EventStore, cockpitRead } = require("agent-orchestrator");
const cockpit = require("../src/cockpit");
const acces = require("../src/acces");
const api = require("../src/api-lecture");
const catalogueModeles = require("../src/modeles");
const conseiller = require("../src/conseiller");
const chatOutils = require("../src/chat-outils");
const { creerRouteurConseiller } = require("../src/api-conseiller");
const { creerRouteurTaches } = require("../src/api-taches-vault");
const { creerRouteurRag } = require("../src/api-rag");
const equipe = require("../src/equipe");
// Le dépôt du cockpit, où le publieur propose les fiches projet modifiées.
const DEPOT_COCKPIT = process.env.COCKPIT_DEPOT || "Raphaelburnier/business-pipelines";
const { creerRouteur: creerRouteurDiscussions } = require("../src/api-discussions-equipe");
const plansMissions = require("../src/api-plans-missions");
const { AIStudioService } = require("../src/ai-studio/service");
const { creerRouteurAIStudio } = require("../src/ai-studio/http");
const { FinanceService } = require("../src/finance/service");
const { MacroSourceService } = require("../src/finance/sources");
const { PriceSourceService } = require("../src/finance/prices");
const { creerRouteurFinance } = require("../src/finance/http");
const { FinanceReportArchive } = require("../src/finance/missions");
const stageHandlersFinance = require("../src/stage-handlers");
const routesSante = require("../src/routes-sante");
const routesWeb = require("../src/routes-web");
const routesApprobations = require("../src/routes-approbations");
const routesQuota = require("../src/routes-quota");
const routesLivraison = require("../src/routes-livraison");
const routesRuns = require("../src/routes-runs");
const routesEquipe = require("../src/routes-equipe");
const routesChat = require("../src/routes-chat");
const routesDecisions = require("../src/routes-decisions");
const routesAnalytics = require("../src/routes-analytics");
const routesRevuesLocales = require("../src/routes-revues-locales");

const RACINE = path.resolve(__dirname, "..");

// Le fichier d'abord, l'environnement du processus par-dessus, comme partout ailleurs
// dans le dépôt : un réglage passé à la main pour un essai doit l'emporter sur le fichier.
const ENV = { ...envLoader.load(RACINE, null, path.join(RACINE, "specs", "cockpit.env")), ...process.env };

const APPROVALS = ENV.APPROVALS_DIR || path.join(RACINE, "approvals");
const PIPELINES = path.join(RACINE, "pipelines");
const PORT = Number(ENV.COCKPIT_PORT || 4600);

// Le nom du tailnet est propre à une installation, donc il vient de l'environnement.
// Non renseigné, le cockpit reste exactement ce qu'il était : joignable en local seul.
const TAILNET = (ENV.COCKPIT_TAILNET || "").trim() || null;
const OPERATEUR = (ENV.COCKPIT_OPERATEUR_LOCAL || "").trim() || null;
const PORTEE = { port: PORT, tailnet: TAILNET };

// L'adresse d'écoute est 127.0.0.1 partout sauf dans un conteneur, où lier la boucle
// locale rend le service injoignable même publié. Le raisonnement complet, et le refus
// qui empêche d'ouvrir le cockpit sur le LAN par mégarde, sont dans src/acces.js.
const CONTENEUR = String(ENV.COCKPIT_CONTENEUR || "").trim() === "1";
const HOTE = acces.adresseEcoute({ hote: ENV.COCKPIT_HOTE, conteneur: CONTENEUR });
// Le socket Unix vers lequel `tailscale serve` relaie (docs/SECURITE-COMMANDES.md). Avec
// COCKPIT_IDENTITE_SOCKET_SEULE=1, une identité Tailscale n'est crue que par ce chemin.
const SOCKET = (ENV.COCKPIT_SOCKET || "").trim() || null;
const SOCKET_SEUL = String(ENV.COCKPIT_IDENTITE_SOCKET_SEULE || "").trim() === "1";
if (SOCKET_SEUL && !SOCKET) {
  console.error("COCKPIT_IDENTITE_SOCKET_SEULE=1 exige COCKPIT_SOCKET : aucune identité Tailscale ne serait acceptée.");
  process.exit(1);
}

// Surchargeable comme APPROVALS_DIR, et pour la même raison : ce qui n'est pas déplaçable
// ne se teste que contre le dossier réel du dépôt.
const APPS_DIR = ENV.COCKPIT_APPS_DIR || path.join(RACINE, "specs");

// L'event store des runs (§9). Le cockpit le LIT, il n'y écrit jamais : ce qui s'est passé
// est écrit par le moteur et par le maître, au moment où ça arrive.
//
// Ouvert une fois, gardé ouvert : SQLite en WAL laisse lire pendant qu'un run écrit, et
// rouvrir la base à chaque requête coûterait un verrou à chaque rafraîchissement de page.
// Une base absente ou illisible ne tue pas le cockpit — les décisions d'approbation, elles,
// ne dépendent pas d'elle et doivent rester accessibles.
// Le front buildé (web/dist). Absent, la racine le dit : un 404 muet laisserait croire
// à une route cassée alors qu'il manque une commande de build.
const WEB = ENV.COCKPIT_WEB_DIR || path.join(RACINE, "web", "dist");
// La livraison depuis le cockpit (docs/SPEC-livraison.md) : la proposition que le livreur
// écrit à côté de l'event store, et qui a le droit de livrer, tenu sur le NAS seulement.
const LIVRAISON_PROPOSITION = path.join(
  ENV.ORCH_EVENT_STORE ? path.dirname(ENV.ORCH_EVENT_STORE) : path.join(RACINE, "etat"),
  "livraison.json"
);
const LIVRAISON_AUTORISES = ENV.LIVRAISON_AUTORISES_FICHIER || path.join(RACINE, "specs", "livraison.json");
// Les PR GitHub relevées par le publieur (src/pull-requests.js), à côté de la proposition.
const PULL_REQUESTS = path.join(path.dirname(LIVRAISON_PROPOSITION), "pull-requests.json");

// Les fiches projet (décision §15, option A) : `projects/<id>/project.json`. La topologie en
// tire les catégories et les projets.
const PROJETS = ENV.COCKPIT_PROJETS_DIR || path.join(RACINE, "projects");
// Le relevé des modèles poussé par le PC, et les backends joignables par chaque machine.
// Sur le NAS, `claude` vient de la clé du runner ; OmniRoute reste local au worker PC.
const CATALOGUE_MODELES = ENV.COCKPIT_CATALOGUE_MODELES || path.join(RACINE, "etat", "modeles.json");
const VIA_PAR_MACHINE = catalogueModeles.lireViaParMachine(ENV.COCKPIT_VIA_MACHINES);
// L'équipe d'agents (src/equipe.js) : le roster versionné, et ses affectations écrites à côté
// de l'event store, avec l'état durable.
const EQUIPE_ROSTER = ENV.COCKPIT_EQUIPE_ROSTER || path.join(RACINE, "equipe", "agents.json");
const EQUIPE_AFFECTATIONS = path.join(
  ENV.ORCH_EVENT_STORE ? path.dirname(ENV.ORCH_EVENT_STORE) : path.join(RACINE, "etat"),
  "equipe-affectations.json"
);
// Le nom et la photo choisis depuis la page Agents : de l'état, comme les affectations. Les
// notes publiques des modèles sont versionnées à côté du roster.
const EQUIPE_PROFILS = path.join(path.dirname(EQUIPE_AFFECTATIONS), "equipe-profils.json");
const EQUIPE_PHOTOS = path.join(path.dirname(EQUIPE_AFFECTATIONS), "equipe-photos");
// Les noms choisis depuis la page Pipelines : de l'état, comme les profils de l'équipe.
const PIPELINES_NOMS = path.join(path.dirname(EQUIPE_AFFECTATIONS), "pipelines-noms.json");
const EQUIPE_BENCHMARKS = ENV.COCKPIT_EQUIPE_BENCHMARKS || path.join(RACINE, "equipe", "benchmarks.json");
const traiterDiscussions = creerRouteurDiscussions({ store, json, corpsJson, projetsDir: PROJETS,
  rosterFichier: EQUIPE_ROSTER, affectationsFichier: EQUIPE_AFFECTATIONS, viaParMachine: VIA_PAR_MACHINE });
// « Demander au cockpit » : Claude via le runner du NAS, dépense plafonnée à part (§11.7).
const CHAT_PLAFOND_USD = Number(ENV.COCKPIT_CHAT_PLAFOND_USD || 10);
const CHAT_MODELE = ENV.COCKPIT_CHAT_MODELE || "sonnet";
// Les répondants du toggle de « Demander », avec les modèles du runner (bin/commande-runner.js).
const CHAT_AGENTS = [
  { id: "cockpit", nom: "Cockpit", modele: CHAT_MODELE },
  { id: "claude", nom: "Claude", modele: ENV.COCKPIT_CHAT_CLAUDE_MODELE || "opus" },
  { id: "codex", nom: "Codex", modele: ENV.COCKPIT_CHAT_CODEX_MODELE || "gpt-5.6-terra:high" },
];
// Pont vault : conserver les anciens réglages, la base et son authentification pour
// garder l’index de Demander et les notes de décisions sans calculer d’avis.
const CONSEILLER_BASE =
  ENV.CONSEILLER_BASE ||
  path.join(ENV.ORCH_EVENT_STORE ? path.dirname(ENV.ORCH_EVENT_STORE) : path.join(RACINE, "etat"), "conseiller.sqlite");
const CONSEILLER_JETON_SHA256 = (ENV.CONSEILLER_JETON_SHA256 || "").trim() || null;
const ERREUR_CONFIGURATION_CONSEILLER = conseiller.erreurConfiguration({
  base: CONSEILLER_BASE,
  approvalsDir: APPROVALS,
  jetonSha256: CONSEILLER_JETON_SHA256,
});
// Qwen dans « Demander » (28.3) : éteint par défaut, et sans pont configuré il n'a pas de chemin.
const QWEN_ACTIF = ENV.QWEN_ACTIF === "1" && !ERREUR_CONFIGURATION_CONSEILLER;
if (ERREUR_CONFIGURATION_CONSEILLER) console.error(`pont vault désactivé : ${ERREUR_CONFIGURATION_CONSEILLER}`);
// Le quota Claude poussé par le PC (mod quota-barre de Claude Code). Le PC n'a qu'une identité :
// par défaut la même empreinte que l'agent conseiller, un jeton dédié reste possible.
const QUOTA_JETON_SHA256 = (ENV.QUOTA_JETON_SHA256 || "").trim() || CONSEILLER_JETON_SHA256;

// Le corps JSON d'une écriture du front, avec les contrôles de POST /api/runs : origine du
// cockpit, JSON seul, 20 ko au plus. Rend `null` après avoir répondu en cas de refus.
async function lireCorpsJson(req, res, maximum, { controleOrigine }) {
  if (controleOrigine && !acces.origineAutorisee(req.headers, PORTEE)) {
    json(res, 403, { erreur: "origine refusée : cette écriture ne vient pas du cockpit" });
    return null;
  }
  const type = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
  if (type !== "application/json") {
    json(res, 415, { erreur: "type de contenu refusé : application/json attendu" });
    return null;
  }
  const morceaux = [];
  let taille = 0;
  for await (const morceau of req) {
    const buffer = Buffer.isBuffer(morceau) ? morceau : Buffer.from(morceau);
    taille += buffer.length;
    if (taille > maximum) {
      json(res, 413, { erreur: "corps trop gros" });
      req.resume();
      return null;
    }
    morceaux.push(buffer);
  }
  let corps;
  try {
    corps = JSON.parse(Buffer.concat(morceaux).toString("utf8") || "{}");
  } catch {
    json(res, 400, { erreur: "JSON illisible" });
    return null;
  }
  // `null` signifie « réponse déjà envoyée » pour les appelants : un corps `null` laisserait
  // la requête ouverte sans réponse.
  if (corps === null || typeof corps !== "object" || Array.isArray(corps)) {
    json(res, 400, { erreur: "objet JSON attendu" });
    return null;
  }
  return corps;
}

// Une écriture humaine est protégée contre les requêtes inter-sites. Le bearer de l'agent PC
// est une autre preuve, sans origine navigateur : les deux protocoles ne se mélangent pas.
function corpsJson(req, res, maximum = 20_000) {
  return lireCorpsJson(req, res, maximum, { controleOrigine: true });
}

function corpsAgent(req, res, maximum = 200_000) {
  if (req.headers.origin && !acces.origineAutorisee(req.headers, PORTEE)) {
    json(res, 403, { erreur: "origine refusée pour l'agent" });
    return Promise.resolve(null);
  }
  return lireCorpsJson(req, res, maximum, { controleOrigine: false });
}

let magasin = null;
let magasinErreur = null;
function store() {
  if (magasin || magasinErreur) return magasin;
  try {
    magasin = new EventStore(ENV.ORCH_EVENT_STORE || undefined);
  } catch (err) {
    magasinErreur = err.message;
    console.error(`event store indisponible : ${err.message}`);
  }
  return magasin;
}


// Une page qui affiche des prix d'achat, des marges et l'adresse de celui qui décide n'a
// rien à faire dans un cache, ni à être devinée par reniflage de type.
const DURCISSEMENT = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

function json(res, code, corps) {
  const t = JSON.stringify(corps);
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(t),
    ...DURCISSEMENT,
  });
  res.end(t);
}

// AI Studio partage le serveur, l'identité Tailscale et les contrôles d'origine du
// Cockpit. Seul ce service backend parle à ComfyUI ; le navigateur ne voit jamais son URL.
let AI_STUDIO = null;
let erreurAIStudio = null;
try {
  AI_STUDIO = new AIStudioService({
    storageRoot: ENV.AI_STUDIO_STORAGE_ROOT || path.join(RACINE, "ai-studio-data"),
    archiveRoot: ENV.AI_STUDIO_ARCHIVE_ROOT || path.join(RACINE, "ai-studio-archive"),
    modelsRoot: ENV.AI_STUDIO_MODELS_ROOT || path.join(RACINE, "ai-studio-models"),
    templatesDir: path.join(RACINE, "workflows", "ai-studio"),
    comfyuiUrl: ENV.COMFYUI_URL || "http://comfyui:8188",
    maxConcurrent: Number(ENV.AI_STUDIO_MAX_CONCURRENT_JOBS || 2),
  });
} catch (err) {
  erreurAIStudio = err.message;
  console.error(`AI Studio indisponible : ${err.message}`);
}
const traiterAIStudioActif = AI_STUDIO
  ? creerRouteurAIStudio({ service: AI_STUDIO, json, corpsJson, durcissement: DURCISSEMENT,
    origineAutorisee: (entetes) => acces.origineAutorisee(entetes, PORTEE) })
  : null;
async function traiterAIStudio(req, res) {
  if (!req.url.startsWith("/api/ai-studio")) return false;
  if (!traiterAIStudioActif) {
    json(res, 503, { erreur: `stockage AI Studio indisponible : ${erreurAIStudio}` });
    return true;
  }
  return traiterAIStudioActif(req, res);
}

// Finance partage les contrôles d'identité et d'origine du serveur principal.
let traiterFinanceActif = null;
let rapportsFinance = null;
let serviceFinance = null;
const stockageFinance = ENV.FINANCE_STORAGE_ROOT || path.join(RACINE, "etat", "finance");
let sourcesMacro = null;
let sourcesCours = null;
try {
  sourcesMacro = new MacroSourceService({ storageRoot: stockageFinance });
} catch (err) {
  console.error(`Sources macro indisponibles : ${err.message}`);
}
try {
  sourcesCours = new PriceSourceService({ storageRoot: stockageFinance, token: ENV.EODHD_API_TOKEN });
} catch (err) {
  console.error(`Sources cours indisponibles : ${err.message}`);
}
try {
  rapportsFinance = new FinanceReportArchive({ root: ENV.FINANCE_REPORTS_ROOT || path.join(stockageFinance, "reports") });
  serviceFinance = new FinanceService({ storageRoot: stockageFinance });
  traiterFinanceActif = creerRouteurFinance({
    service: serviceFinance,
    macro: sourcesMacro,
    prices: sourcesCours,
    reports: rapportsFinance,
    json, corpsJson, durcissement: DURCISSEMENT,
  });
} catch (err) {
  console.error(`Finance indisponible : ${err.message}`);
}
const financeDisponible = (handler, machine) =>
  machine === "nas" &&
  ["finance-snapshot", "finance-report-check", "finance-report-validate", "finance-report-publish"].includes(handler) &&
  typeof stageHandlersFinance.handlers[handler] === "function" &&
  rapportsFinance !== null &&
  serviceFinance !== null &&
  traiterFinanceActif !== null &&
  sourcesMacro !== null &&
  sourcesCours !== null;
async function traiterFinance(req, res) {
  if (!/^\/api\/finance(?:\/|\?|$)/.test(req.url)) return false;
  if (traiterFinanceActif) return traiterFinanceActif(req, res);
  json(res, 503, { erreur: "Stockage Finance indisponible. Consulter les logs serveur." });
  return true;
}

const traiterConseiller = creerRouteurConseiller({
  base: CONSEILLER_BASE,
  revueLocaleActive: ENV.REVUE_LOCALE_ACTIVE === "1",
  qwenActif: QWEN_ACTIF,
  outilsQwen: () => {
    const magasin = store();
    if (!magasin) throw new Error(`event store indisponible : ${magasinErreur}`);
    return cockpitRead.definitionsOutils(chatOutils.sources(magasin, { env: ENV }));
  },
  jetonSha256: CONSEILLER_JETON_SHA256,
  json,
  corpsAgent,
  erreurConfiguration: ERREUR_CONFIGURATION_CONSEILLER,
});
// Tâches du vault Agentic OS (module B) : même base et même jeton que le pont vault.
const routesTaches = creerRouteurTaches({
  base: CONSEILLER_BASE,
  jetonSha256: CONSEILLER_JETON_SHA256,
  json,
  corpsAgent,
  erreurConfiguration: ERREUR_CONFIGURATION_CONSEILLER,
  // Planning (module C) : lancement par le planificateur, sans choix de pipeline ni d'agents.
  planning: {
    store,
    corpsJson,
    origineAutorisee: (r) => acces.origineAutorisee(r.headers, PORTEE),
    operateur: (qui) => require("../src/api-pull-requests").peutFusionner(qui, LIVRAISON_AUTORISES),
    planificateur: require("../src/planificateur"),
    planification: (magasin) => {
      const roster = equipe.rosterAvecSecours(EQUIPE_ROSTER, EQUIPE_PROFILS);
      const affectations = equipe.lireAffectations(EQUIPE_AFFECTATIONS);
      const machines = api.machines(magasin);
      return {
        params: { projetsDir: PROJETS, roster, affectations, financeDisponible },
        etat: plansMissions.etatPlanification({ store: magasin, machines, viaParMachine: VIA_PAR_MACHINE, roster, affectations }),
        verifierBackend: plansMissions.verifierBackend({ viaParMachine: VIA_PAR_MACHINE, machines }),
      };
    },
  },
});
const traiterRag = creerRouteurRag({ store, jetonSha256: CONSEILLER_JETON_SHA256, erreurConfiguration: ERREUR_CONFIGURATION_CONSEILLER, json, corpsAgent });
routesTaches.demarrerReconciliation();



// Ce que les modules de routes (src/routes-*.js) partagent avec le serveur. `magasinErreur`
// est lu au moment de la réponse : il n'est connu qu'après la première ouverture de la base.
const contexte = {
  ENV, RACINE, APPROVALS, PIPELINES, PORTEE, WEB, APPS_DIR, DURCISSEMENT, LIVRAISON_PROPOSITION, LIVRAISON_AUTORISES,
  PULL_REQUESTS, PROJETS, CATALOGUE_MODELES, VIA_PAR_MACHINE, EQUIPE_ROSTER, EQUIPE_AFFECTATIONS, EQUIPE_PROFILS,
  EQUIPE_PHOTOS, PIPELINES_NOMS, EQUIPE_BENCHMARKS, CHAT_PLAFOND_USD, CHAT_MODELE, CHAT_AGENTS, CONSEILLER_BASE, QWEN_ACTIF,
  ERREUR_CONFIGURATION_CONSEILLER, QUOTA_JETON_SHA256, DEPOT_COCKPIT,
  json, corpsJson, corpsAgent, store, financeDisponible,
  get magasinErreur() { return magasinErreur; },
};

async function traiter(req, res) {
  // Défense contre le rebinding DNS : un nom d'hôte que je n'ai pas prévu ne parle pas au
  // serveur, même s'il résout vers 127.0.0.1.
  if (!acces.hoteAutorise(req.headers, PORTEE)) {
    return json(res, 403, { erreur: "hôte refusé : ce cockpit ne répond qu'en local ou par son tailnet" });
  }

  if ((await routesSante.locale(req, res, contexte)) !== false) return undefined;

  let qui;
  try {
    qui = acces.identite(req.headers, { tailnet: TAILNET, operateurLocal: OPERATEUR, viaSocket: req.viaSocketTailscale === true, socketSeul: SOCKET_SEUL });
    acces.verifierEcriture(qui, { methode: req.method, conteneur: CONTENEUR });
  } catch (err) {
    // Refus d'identité avant même de lire la boîte : si on ne sait pas à qui on parle, on
    // ne lui montre pas non plus les prix, les marges et les annonces.
    if (err instanceof cockpit.Refus) return json(res, 403, { erreur: err.message });
    throw err;
  }

  const chemin = req.url.split("?")[0];
  if (await traiterRag(req, res, chemin)) return undefined;
  // Un module de routes rend false quand la route n'est pas la sienne. Aucun chemin n'est
  // servi par deux familles : leur ordre ne change aucune réponse (test/rejeu-routes.test.js).
  if ((await routesWeb.traiter(req, res, chemin, qui, contexte)) !== false) return undefined;
  if ((await routesSante.traiter(req, res, chemin, qui, contexte)) !== false) return undefined;
  if ((await routesApprobations.traiter(req, res, chemin, qui, contexte)) !== false) return undefined;
  // Pont vault : routes historiques de l’agent PC ; les anciens fils répondent 410.
  if (chemin.startsWith("/api/conseiller/")) {
    if (await traiterConseiller(req, res, chemin, qui)) return undefined;
  }
  if (chemin === "/api/taches" || chemin.startsWith("/api/taches/")) {
    if (await routesTaches.router(req, res, chemin, qui)) return undefined;
  }
  if ((await routesQuota.traiter(req, res, chemin, qui, contexte)) !== false) return undefined;
  if ((await routesLivraison.traiter(req, res, chemin, qui, contexte)) !== false) return undefined;
  if ((await routesDecisions.traiter(req, res, chemin, qui, contexte)) !== false) return undefined;
  if ((await routesAnalytics.traiter(req, res, chemin, qui, contexte)) !== false) return undefined;
  if ((await routesRevuesLocales.traiter(req, res, chemin, qui, contexte)) !== false) return undefined;

  if (await traiterAIStudio(req, res)) return undefined;
  if (await traiterFinance(req, res)) return undefined;
  if (await traiterDiscussions(req, res, chemin, qui)) return undefined;

  if (await require("../src/api-atelier").traiter({ req, res, chemin, json, corps: () => corpsJson(req, res, 256_000), store, qui,
    params: () => ({ projetsDir: PROJETS, roster: equipe.rosterAvecSecours(EQUIPE_ROSTER, EQUIPE_PROFILS), affectations: equipe.lireAffectations(EQUIPE_AFFECTATIONS) }),
    origineAutorisee: (r) => acces.origineAutorisee(r.headers, PORTEE) })) return undefined;

  // Le planificateur de missions (src/planificateur.js) : une spec, un plan, un lancement.
  if (await plansMissions.traiter({ req, res, chemin, json, corps: () => corpsJson(req, res, 128_000), store, qui,
    params: () => ({ projetsDir: PROJETS, roster: equipe.rosterAvecSecours(EQUIPE_ROSTER, EQUIPE_PROFILS), affectations: equipe.lireAffectations(EQUIPE_AFFECTATIONS), financeDisponible }),
    machines: api.machines, viaParMachine: VIA_PAR_MACHINE, origineAutorisee: (r) => acces.origineAutorisee(r.headers, PORTEE) })) return undefined;

  if ((await routesRuns.traiter(req, res, chemin, qui, contexte)) !== false) return undefined;
  if ((await routesEquipe.traiter(req, res, chemin, qui, contexte)) !== false) return undefined;
  if ((await routesChat.traiter(req, res, chemin, qui, contexte)) !== false) return undefined;

  return json(res, 404, { erreur: "route inconnue" });
}

async function servir(req, res) {
  try {
    await traiter(req, res);
  } catch (err) {
    // Un gestionnaire `async` passé à createServer ne remonte pas ses exceptions au
    // serveur : elles deviennent des promesses rejetées que personne ne rattrape, et le
    // défaut de Node est alors de tuer le processus.
    //
    // Constaté en tronquant EN-ATTENTE.json, ce que laisse une écriture interrompue : un
    // seul GET suffisait à faire mourir le cockpit. Le service systemd le relançait, il
    // remourait au rechargement suivant, et après cinq démarrages en dix secondes systemd
    // passait l'unité en échec et cessait de la relancer. L'accès depuis le téléphone
    // finissait donc par exiger de retourner taper une commande sur la machine, ce qu'il
    // était censé éviter.
    //
    // Un fichier illisible doit produire une réponse qui NOMME le fichier, pas un arrêt.
    console.error(err);
    if (!res.headersSent) json(res, 500, { erreur: `panne du cockpit : ${err.message}` });
    else res.end();
  }
}

const serveur = http.createServer(servir);

if (SOCKET) {
  // Même application, un seul signe distinctif : la requête est arrivée par le socket.
  const parSocket = http.createServer((req, res) => {
    req.viaSocketTailscale = true;
    return servir(req, res);
  });
  try {
    fs.unlinkSync(SOCKET);
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
  }
  parSocket.listen(SOCKET, () => {
    fs.chmodSync(SOCKET, 0o600);
    console.log(`Relais tailscale serve attendu sur unix:${SOCKET}${SOCKET_SEUL ? " (seul chemin d'identité)" : ""}`);
  });
}

serveur.listen(PORT, HOTE, () => {
  console.log(`Cockpit sur http://${HOTE}:${PORT}`);
  if (HOTE !== "127.0.0.1") {
    console.log(
      "Écoute hors boucle locale, déclarée par COCKPIT_CONTENEUR=1 : " +
        "ce qui confine le cockpit est désormais la publication loopback de l'hôte."
    );
  }
  if (TAILNET) {
    console.log(`Depuis le téléphone : https://${TAILNET}`);
    console.log("Ce nom ne répond que si le relais est monté : npm run cockpit:tailnet");
  } else {
    console.log("COCKPIT_TAILNET non renseigné : accès local seulement.");
  }
  console.log(`Approbations lues dans ${APPROVALS}`);
  console.log("Ctrl+C pour arrêter.");
});
