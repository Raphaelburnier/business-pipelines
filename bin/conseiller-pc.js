#!/usr/bin/env node
// Pont PC du vault : synchroniser l'index et archiver les décisions humaines.
// Les noms de fichier et réglages CONSEILLER_* restent compatibles avec le service
// installé. Aucun modèle n'est appelé pour les approbations.
//
// Depuis 22.3, le pont traite aussi les questions de la page Analyse (travail « graphique ») :
// Ollama, en local, rend une configuration JSON {sql, chartType, title, xLabel, yLabel, unit}.
// Le NAS la valide et exécute le SQL lui-même ; le PC ne lit aucune donnée du cockpit. Chaque
// appel est inscrit dans le journal Ollama que lit le collecteur de télémétrie.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execFileSyncBorne, configuration: delaiConfigure, sousDelaiHttp } = require("../src/operations-bornees");
const { dansPerimetre } = require("../src/vault-index");
const tachesPc = require("../src/taches-vault-pc");

const RACINE = path.resolve(__dirname, "..");

function lireEnv(fichier) {
  const env = {};
  if (!fs.existsSync(fichier)) return env;
  for (const ligne of fs.readFileSync(fichier, "utf8").split("\n")) {
    const m = ligne.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  return env;
}

const ENV = { ...lireEnv(path.join(RACINE, ".env")), ...process.env };
const COCKPIT = (ENV.CONSEILLER_COCKPIT_URL || "").replace(/\/$/, "");
const JETON = (ENV.CONSEILLER_JETON || "").trim();
const VAULT = ENV.CONSEILLER_VAULT || "";
const PERIODE_MS = Number(ENV.CONSEILLER_PERIODE_S || 20) * 1000;
const SYNCHRO_MS = Number(ENV.CONSEILLER_SYNCHRO_S || 300) * 1000;
// Le vault Agentic OS des tâches (module B) : facultatif, distinct du vault indexé ci-dessus.
const TACHES_VAULT = ENV.TACHES_VAULT || "";
const VERSION = require("../package.json").version;
// Au-delà de ce nombre de travaux d'affilée, on rend la main pour battre et synchroniser.
const TRAVAUX_PAR_TOUR = 5;
const LOT_MAX = 1_500_000;
// La limite du NAS (src/vault-index.js) : au-delà, la note est retirée de l'index.
const TAILLE_MAX = 200_000;

const OLLAMA = (ENV.ANALYTICS_OLLAMA_URL || ENV.CONSEILLER_OLLAMA_URL || "http://127.0.0.1:11434").replace(/\/$/, "");
// Mesuré le 2026-12-17 sur trois questions : le 7B coder excluait les sessions sans raison
// (deux réponses vides) ; le 14B instruct répond juste en 4 s à chaud, 29 s à froid.
const MODELE_GRAPHIQUE = ENV.ANALYTICS_MODELE || "qwen2.5:14b-instruct-q4_K_M";
// Couvre un chargement à froid du modèle (plus de 30 s mesurées pour un 12B).
const DELAI_OLLAMA_MS = 150_000;
const JOURNAL_OLLAMA = ENV.TELEMETRIE_OLLAMA || path.join(require("os").homedir(), ".local/state/telemetrie-ollama/appels.jsonl");

const clientRevue = require("../src/revue-locale-pc").creerClient({ python: ENV.REVUE_LOCALE_PYTHON, tokenizer: ENV.REVUE_LOCALE_TOKENIZER });
let capaciteRevue = null;
const battementCorps = () => ({ version: VERSION, revueCode: capaciteRevue });
const journal = (...m) => console.log(new Date().toISOString(), ...m);

// ---------- le cockpit ----------

function appelAvec({ fetchImpl = fetch, cockpit = COCKPIT, jeton = JETON, delaiMs = null } = {}) {
  return (requete, corps = {}) => sousDelaiHttp({
    operation: "http:conseiller", delaiMs: delaiMs ?? delaiConfigure("http:conseiller"),
  }, async (signal) => {
    const reponse = await fetchImpl(`${cockpit}/api/conseiller/${requete}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${jeton}`, "Content-Type": "application/json" },
      body: JSON.stringify(corps),
      signal,
    });
    if (reponse.status === 204) return null;
    const texte = await reponse.text();
    let donnees = null;
    try {
      donnees = JSON.parse(texte);
    } catch {}
    if (!reponse.ok) throw new Error(`${requete} : HTTP ${reponse.status} ${(donnees && donnees.erreur) || texte.slice(0, 200)}`);
    return donnees;
  });
}

const appel = (requete, corps = {}) => appelAvec()(requete, corps);

// ---------- question vers graphique (22.3) ----------

const FORMAT_GRAPHIQUE = {
  type: "object",
  properties: {
    sql: { type: "string" },
    chartType: { type: "string", enum: ["kpi", "barres", "ligne", "tableau"] },
    title: { type: "string" },
    xLabel: { type: "string" },
    yLabel: { type: "string" },
    unit: { type: "string" },
  },
  required: ["sql", "chartType", "title", "xLabel", "yLabel", "unit"],
};

// Même format que le journal du harness : compteurs et durées, jamais la question ni la réponse.
function journaliserOllama(ligne) {
  try {
    fs.mkdirSync(path.dirname(JOURNAL_OLLAMA), { recursive: true, mode: 0o700 });
    fs.appendFileSync(JOURNAL_OLLAMA, `${JSON.stringify(ligne)}\n`, { mode: 0o600 });
  } catch {}
}

function ligneOllama(modele, r, dureeMs) {
  const n = (v) => (Number.isFinite(v) && v >= 0 ? v : null);
  const sortie = n(r?.eval_count);
  const evalNs = n(r?.eval_duration);
  return {
    ts: new Date().toISOString(),
    modele,
    tokens_in: n(r?.prompt_eval_count),
    tokens_out: sortie,
    duree_ms: n(r?.total_duration) !== null ? Math.round(r.total_duration / 1e6) : dureeMs,
    ttft_ms: r ? Math.round(((n(r.load_duration) || 0) + (n(r.prompt_eval_duration) || 0)) / 1e6) : null,
    tok_s: sortie !== null && sortie >= 2 && evalNs ? Math.round((sortie / (evalNs / 1e9)) * 100) / 100 : null,
    statut: r ? "ok" : "erreur",
  };
}

async function genererGraphique(demande, fetchImpl = fetch) {
  const question = String(demande?.question || "").slice(0, 500);
  if (!question) throw new Error("question vide");
  const debut = Date.now();
  let donnees = null;
  try {
    const reponse = await fetchImpl(`${OLLAMA}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: MODELE_GRAPHIQUE,
        stream: false,
        format: FORMAT_GRAPHIQUE,
        options: { temperature: 0 },
        messages: [
          { role: "system", content: `Tu traduis une question en requête SQL SQLite et en graphique. Réponds uniquement par l'objet JSON demandé, libellés en français.\n\n${String(demande?.contexte || "")}` },
          { role: "user", content: question },
        ],
      }),
      signal: AbortSignal.timeout(DELAI_OLLAMA_MS),
    });
    if (!reponse.ok) throw new Error(`Ollama a répondu ${reponse.status} : ${(await reponse.text()).slice(0, 200)}`);
    donnees = await reponse.json();
  } catch (err) {
    journaliserOllama(ligneOllama(MODELE_GRAPHIQUE, null, Date.now() - debut));
    throw new Error(`Ollama (${MODELE_GRAPHIQUE}) : ${err.message}`);
  }
  journaliserOllama(ligneOllama(MODELE_GRAPHIQUE, donnees, Date.now() - debut));
  let config;
  try {
    config = JSON.parse(donnees?.message?.content || "");
  } catch {
    throw new Error("le modèle n'a pas rendu de JSON lisible");
  }
  return { config, modele: MODELE_GRAPHIQUE };
}

// ---------- git dans le vault ----------

function git(args, { entree = null, binaire = false } = {}) {
  try {
    const tout = execFileSyncBorne("git", ["-C", VAULT, ...args], {
      operation: "git", input: entree, maxBuffer: 64 * 1024 * 1024,
      stdio: ["pipe", "pipe", "pipe"],
    });
    return Promise.resolve(binaire ? tout : tout.toString());
  } catch (cause) {
    return Promise.reject(Object.assign(new Error(`git ${args[0]} : ${cause.message}`), { cause, sortie: String(cause.stdout || "") }));
  }
}

// Chemin, blob et contenu de chaque note du périmètre telle qu'elle est sur le disque, commitée
// ou non : le vault n'est pas commité à chaque session, et l'index restait figé sur un commit
// vieux de trois semaines. Un brouillon en cours de frappe peut passer, il sera remplacé au
// tour suivant. Le blob est calculé ici comme git le ferait : aucun processus par fichier,
// et une note dont la taille et la date n'ont pas bougé n'est pas relue.
const vus = new Map();

async function arbre() {
  const brut = await git(["ls-files", "-z", "--cached", "--others", "--exclude-standard"]);
  const out = new Map();
  for (const chemin of new Set(brut.split("\0"))) {
    if (!chemin || !dansPerimetre(chemin)) continue;
    let stat;
    try {
      stat = fs.statSync(path.join(VAULT, chemin));
    } catch {
      continue; // supprimée du disque, encore dans l'index git
    }
    if (!stat.isFile()) continue;
    const connu = vus.get(chemin);
    if (connu && connu.taille === stat.size && connu.modifie === stat.mtimeMs) {
      out.set(chemin, connu);
      continue;
    }
    const octets = fs.readFileSync(path.join(VAULT, chemin));
    const blob = crypto.createHash("sha1").update(`blob ${octets.length}\0`).update(octets).digest("hex");
    const fiche = { blob, taille: stat.size, modifie: stat.mtimeMs, contenu: octets.length > TAILLE_MAX ? null : octets.toString("utf8") };
    vus.set(chemin, fiche);
    out.set(chemin, fiche);
  }
  for (const chemin of vus.keys()) if (!out.has(chemin)) vus.delete(chemin);
  return out;
}

// L'état publié : une empreinte de l'inventaire, puisqu'il n'y a plus de commit à nommer.
function empreinteArbre(local) {
  const h = crypto.createHash("sha256");
  for (const chemin of [...local.keys()].sort()) h.update(`${chemin}\0${local.get(chemin).blob}\n`);
  return h.digest("hex");
}

async function synchroniser() {
  const local = await arbre();
  const head = empreinteArbre(local);
  const distant = await appel("vault/inventaire");
  const supprimes = new Set(Object.keys(distant.blobs).filter((c) => !local.has(c)));
  const changes = [...local].filter(([c, f]) => distant.blobs[c] !== f.blob);
  if (!changes.length && !supprimes.size && distant.head === head) return;

  const envoyables = [];
  for (const [chemin, { blob, contenu }] of changes) {
    // Une note devenue trop grosse doit disparaître de l'index publié, plutôt que laisser le
    // NAS répondre avec sa version précédente.
    if (contenu === null) {
      supprimes.add(chemin);
      continue;
    }
    envoyables.push({ chemin, blob, contenu });
  }

  let lot = [];
  let taille = 0;
  let debut = true;
  const envoyer = async (fin) => {
    // Un lot du vault s'indexe côté cockpit : il garde son délai propre de 120 s.
    await appelAvec({ delaiMs: 120_000 })("vault/lot", { head, debut, fin, fichiers: lot, supprimes: fin ? [...supprimes] : [] });
    debut = false;
    lot = [];
    taille = 0;
  };
  for (const fichier of envoyables) {
    const octets = Buffer.byteLength(fichier.contenu, "utf8");
    if (taille + octets > LOT_MAX && lot.length) await envoyer(false);
    lot.push(fichier);
    taille += octets;
  }
  await envoyer(true);
  journal(`vault envoyé : ${envoyables.length} note(s) changée(s), ${supprimes.size} retirée(s), état ${head.slice(0, 7)}`);
}

// ---------- les travaux ----------

// L'entrée est remplacée si le fichier la porte déjà (une note ajoutée après coup), ajoutée
// en fin de fichier sinon. Seul ce fichier est commité, même si d'autres attendent.
function noteValide(note) {
  const dossier = String(note?.dossier || "");
  const jour = String(note?.jour || "");
  const marqueur = String(note?.marqueur || "");
  if (!/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(dossier) || !/^\d{4}-\d{2}-\d{2}$/.test(jour)) return null;
  const empreinte = String(note.empreinte || "");
  const chemin = `_context/projects/business-pipelines/decisions/${jour.slice(0, 7)}.md`;
  const marqueurAttendu = `dossier:${dossier}:${empreinte.slice(0, 16)}`;
  if (!/^[0-9a-f]{16,}$/i.test(empreinte) || note.chemin !== chemin || marqueur !== marqueurAttendu) return null;
  if (typeof note.entree !== "string" || note.entree.length > 12_000) return null;
  const debut = `<!-- ${marqueur} -->`;
  const fin = `<!-- /${marqueur} -->`;
  if (!note.entree.startsWith(`${debut}\n`) || !note.entree.endsWith(fin) || !note.entree.includes(`dossier ${dossier} tranché`)) return null;
  return { chemin, jour, dossier, marqueur, entree: note.entree, titre: String(note.titre || "Décisions des pipelines").slice(0, 160) };
}

function horsDe(racine, cible) {
  const relatif = path.relative(racine, cible);
  return relatif === ".." || relatif.startsWith(`..${path.sep}`) || path.isAbsolute(relatif);
}

function cheminDansVault(chemin) {
  const racine = fs.realpathSync(VAULT);
  const absolu = path.resolve(racine, chemin);
  if (horsDe(racine, absolu)) throw new Error(`chemin de note refusé : ${chemin}`);
  // Un dossier du vault peut être un lien symbolique : on résout l'ancêtre existant avant de
  // créer quoi que ce soit, sinon mkdir fabriquerait des répertoires hors du vault.
  let existant = path.dirname(absolu);
  while (!fs.existsSync(existant)) existant = path.dirname(existant);
  if (horsDe(racine, fs.realpathSync(existant))) throw new Error(`parent de note hors vault : ${chemin}`);
  fs.mkdirSync(path.dirname(absolu), { recursive: true });
  if (horsDe(racine, fs.realpathSync(path.dirname(absolu)))) {
    throw new Error(`parent de note hors vault : ${chemin}`);
  }
  if (fs.existsSync(absolu) && fs.lstatSync(absolu).isSymbolicLink()) throw new Error(`lien symbolique refusé : ${chemin}`);
  return absolu;
}

async function ecrireNote(brute) {
  const note = noteValide(brute);
  if (!note) throw new Error("note du NAS refusée : forme ou destination invalide");
  const absolu = cheminDansVault(note.chemin);
  const actuel = fs.existsSync(absolu) ? fs.readFileSync(absolu, "utf8") : null;
  const sale = (await git(["status", "--porcelain=v1", "--", note.chemin])).trim() !== "";
  // Un fichier modifié n'est accepté que s'il porte exactement notre écriture d'un essai
  // interrompu (crash entre l'écriture et le commit) : on reprend alors le commit.
  const commite = sale ? await git(["show", `HEAD:./${note.chemin}`]).catch(() => null) : actuel;
  const apres = avecEntree(commite ?? `# ${note.titre}\n`, note);
  if (sale && actuel !== apres) {
    throw new Error(`note non écrite : ${note.chemin} contient déjà une modification humaine`);
  }
  // Déjà commitée par un essai dont le résultat n'a pas atteint le NAS.
  if (!sale && actuel === apres) return (await git(["log", "-1", "--format=%H", "--", note.chemin])).trim();
  if (!sale) remplacer(absolu, apres);
  try {
    await git(["add", "--", note.chemin]);
    await git(["commit", "-m", `chore(vault): decision business-pipelines/${note.dossier}`, "--", note.chemin]);
  } catch (err) {
    // Sans ce retour arrière, le fichier resterait modifié et chaque essai suivant le
    // prendrait pour une modification humaine.
    await git(["reset", "-q", "--", note.chemin]).catch(() => undefined);
    if (commite === null) fs.rmSync(absolu, { force: true });
    else remplacer(absolu, commite);
    throw err;
  }
  return (await git(["rev-parse", "HEAD"])).trim();
}

function avecEntree(avant, note) {
  const echappe = note.marqueur.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const bloc = new RegExp(`<!-- ${echappe} -->[\\s\\S]*?<!-- /${echappe} -->`);
  return bloc.test(avant) ? avant.replace(bloc, () => note.entree) : `${avant.replace(/\n*$/, "\n")}\n${note.entree}\n`;
}

function remplacer(absolu, contenu) {
  const temporaire = path.join(path.dirname(absolu), `.${path.basename(absolu)}.${process.pid}.tmp`);
  try {
    fs.writeFileSync(temporaire, contenu, { mode: 0o600 });
    fs.renameSync(temporaire, absolu);
  } finally {
    fs.rmSync(temporaire, { force: true });
  }
}

async function traiter(travail) {
  try {
    if (travail.perime) return await appel("resultat", { id: travail.id, bail: travail.bail, erreur: "dossier tranché ou replanifié" });
    if (travail.genre === "note") {
      const commit = await ecrireNote(travail.note);
      await synchroniser();
      journal(`note du vault commitée et synchronisée : ${travail.note.chemin} (${commit.slice(0, 7)})`);
      return await appel("resultat", { id: travail.id, bail: travail.bail, commit });
    }
    if (travail.genre === "revue-code") {
      const resultat = await clientRevue.revoir(travail.charge);
      return await appel("resultat", { id: travail.id, bail: travail.bail, resultat });
    }
    if (travail.genre === "graphique") {
      const resultat = await genererGraphique(travail.demande);
      journal(`question de la page Analyse traitée par ${resultat.modele} (travail ${travail.id})`);
      return await appel("resultat", { id: travail.id, bail: travail.bail, resultat });
    }
    return await appel("resultat", { id: travail.id, bail: travail.bail, erreur: "genre de travail inconnu : seuls les notes et les graphiques sont traités" });
  } catch (err) {
    journal(`travail ${travail.id} en échec : ${err.message}`);
    return appel("resultat", { id: travail.id, bail: travail.bail, erreur: err.message }).catch(() => undefined);
  }
}

// ---------- la boucle ----------

let derniereSynchro = 0;

// Un appel Ollama ou une première synchronisation du vault peut durer plus qu'un battement.
// Le NAS sait alors que l'agent calcule encore, sans ouvrir de port sur le PC.
async function avecBattement(travail) {
  const battre = () =>
    appel("battement", battementCorps()).catch((err) => {
      journal(`battement en échec : ${err.message}`);
    });
  const minuterie = setInterval(battre, PERIODE_MS);
  try {
    return await travail();
  } finally {
    clearInterval(minuterie);
  }
}

async function tour() {
  capaciteRevue = await clientRevue.etat();
  const b = await appel("battement", battementCorps());
  if (Date.now() - derniereSynchro > SYNCHRO_MS || !b.vault.head) {
    await avecBattement(synchroniser);
    derniereSynchro = Date.now();
  }
  // Le battement annonce les écritures de tâches en attente : aucune requête de plus sinon.
  if (TACHES_VAULT && b.taches && b.taches.ecritures > 0) {
    await tachesPc.traiterEcritures({
      vault: TACHES_VAULT,
      nas: tachesPc.clientNas({ cockpit: COCKPIT, jeton: JETON }),
      journal,
    }).catch((err) => journal(`écritures de tâches en échec : ${err.message}`));
  }
  for (let i = 0; i < TRAVAUX_PAR_TOUR; i += 1) {
    const travail = await appel("travail", { genres: ["note", "graphique", ...(capaciteRevue?.available ? ["revue-code"] : [])] });
    if (!travail) break;
    await avecBattement(() => traiter(travail));
    await appel("battement", battementCorps());
  }
}

function verifierConfiguration() {
  if (!JETON) return "CONSEILLER_JETON manquant dans .env";
  if (!COCKPIT || !/^https:\/\//.test(COCKPIT)) return "CONSEILLER_COCKPIT_URL HTTPS manquant ou invalide dans .env";
  if (!VAULT || !fs.existsSync(VAULT)) return "CONSEILLER_VAULT manquant ou introuvable dans .env";
  if (!fs.existsSync(path.join(VAULT, ".git"))) return "CONSEILLER_VAULT doit désigner un dépôt Git";
  try {
    delaiConfigure("http:conseiller");
  } catch (err) {
    return err.message;
  }
  return null;
}

async function main() {
  const erreur = verifierConfiguration();
  if (erreur) {
    console.error(`pont vault PC arrêté : ${erreur}`);
    process.exit(1);
  }
  journal(`pont vault PC : ${COCKPIT}, vault ${VAULT}`);
  for (;;) {
    try {
      await tour();
    } catch (err) {
      journal(`tour en échec : ${err.message}`);
    }
    await new Promise((r) => setTimeout(r, PERIODE_MS));
  }
}

if (require.main === module) main();

module.exports = { lireEnv, noteValide, verifierConfiguration, appelAvec, genererGraphique, ligneOllama };
