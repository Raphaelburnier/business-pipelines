#!/usr/bin/env node
// Collecteur de télémétrie du PC (lot 22.2) : relit les journaux de session de Claude Code et
// de Codex, relève la VRAM d'Ollama, et pousse le tout au cockpit (POST /api/analytics/ingest).
//
//   collecter-telemetrie            relève et envoie ce qui a changé depuis le dernier passage
//   collecter-telemetrie --essai    relève et affiche un résumé, sans rien envoyer ni retenir
//   collecter-telemetrie --tout     ignore le filigrane : renvoie toutes les sessions
//
// Ce qui part : des compteurs (tokens, modèle, heure, nom court du projet). Jamais le texte d'un
// prompt, ni un chemin complet, ni un identifiant de compte.
//
// Appels Ollama : le harness (et plus tard le pont d'ask-to-chart) ajoute une ligne JSON par appel
// à ~/.local/state/telemetrie-ollama/appels.jsonl (modèle, compteurs, durées, jamais le texte).
// Le collecteur lit ce journal à partir d'un repère d'octet, une ligne devenant une ligne `ollama`.
//
// Agrégation : Claude Code et Codex par session, modèle et heure (leurs journaux ne donnent
// aucune latence par appel). Un fichier modifié est relu en entier et toutes ses tranches sont
// renvoyées : l'`event_uid` est stable, le cockpit remplace donc les totaux au lieu d'ajouter.
// Le filigrane d'un fichier n'avance qu'après l'acceptation de toutes ses lignes : une coupure
// ne perd rien, le passage suivant renvoie.
//
// Sans dépendance : ce fichier se copie seul dans ~/.local/bin (deploy/systemd/telemetrie-pc.*).
"use strict";
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const readline = require("readline");

const MAISON = os.homedir();
const ENV = process.env;
const ETAT = ENV.TELEMETRIE_ETAT || path.join(MAISON, ".local/state/collecteur-telemetrie/etat.json");
const RACINE_CLAUDE = ENV.TELEMETRIE_CLAUDE || path.join(MAISON, ".claude/projects");
const RACINE_CODEX = ENV.TELEMETRIE_CODEX || path.join(MAISON, ".codex/sessions");
const JOURNAL_OLLAMA = ENV.TELEMETRIE_OLLAMA || path.join(MAISON, ".local/state/telemetrie-ollama/appels.jsonl");
const OLLAMA = (ENV.OLLAMA_HOST || "http://127.0.0.1:11434").replace(/\/$/, "");
const TAILLE_LOT = 500;
const MACHINE = (ENV.TELEMETRIE_MACHINE || os.hostname()).replace(/[^\w.-]/g, "-").slice(0, 64);

const empreinte = (texte) => crypto.createHash("sha256").update(texte).digest("hex").slice(0, 16);
const heure = (iso) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(Math.floor(t / 3_600_000) * 3_600_000).toISOString() : null;
};
const propre = (texte) => String(texte).replace(/[^\w.:@/-]/g, "_").slice(0, 80);

// Nom court du projet : le dossier du dépôt, même depuis un worktree ; « ~ » pour le dossier personnel.
// Les dossiers techniques (observateur claude-mem, espaces de run, essais en dossier
// temporaire) sont regroupés, sinon chaque numéro deviendrait un « projet ».
const DOSSIERS_TECHNIQUES = [
  [/\/\.claude-mem\//, "claude-mem"],
  [/\/runs\/[0-9a-f-]{36}(\/|$)/, "runs-moteur"],
  [/\/\.claude\/jobs\/|^(file:\/\/)?\/tmp(\/|$)/, "temporaire"],
];

function projetDe(cwd) {
  if (!cwd) return null;
  for (const [motif, nom] of DOSSIERS_TECHNIQUES) if (motif.test(cwd)) return nom;
  const sansWorktree = cwd.split(/\/\.(?:claude|codex)\/worktrees\//)[0];
  if (path.resolve(sansWorktree) === MAISON) return "~";
  return path.basename(sansWorktree).slice(0, 80) || null;
}

function* fichiers(racine, filtre) {
  let entrees;
  try { entrees = fs.readdirSync(racine, { withFileTypes: true }); } catch { return; }
  for (const e of entrees) {
    const p = path.join(racine, e.name);
    if (e.isDirectory()) yield* fichiers(p, filtre);
    else if (e.isFile() && filtre(e.name)) yield p;
  }
}

async function* lignesJson(fichier) {
  const flux = readline.createInterface({ input: fs.createReadStream(fichier), crlfDelay: Infinity });
  for await (const texte of flux) {
    if (!texte) continue;
    try { yield JSON.parse(texte); } catch { /* ligne en cours d'écriture */ }
  }
}

function ajouter(tranches, cle, base, tokens) {
  const t = tranches.get(cle) || { ...base, tokens_in: 0, tokens_out: 0, tokens_cache_read: 0 };
  t.tokens_in += tokens.entree;
  t.tokens_out += tokens.sortie;
  t.tokens_cache_read += tokens.cache;
  tranches.set(cle, t);
}

// Claude Code répète un même message sur plusieurs lignes (une par bloc de contenu) : on garde
// la dernière occurrence de chaque `message.id`. Entrée = tokens frais + écriture en cache.
//
// Une session reprise recopie l'historique de la précédente dans un nouveau fichier, avec le
// nouveau sessionId et l'heure d'origine : rien sur la ligne ne trahit la copie (mesuré le
// 2026-12-15 : 30 % des tokens comptés deux fois). `proprietaires` retient donc à quel fichier
// chaque message appartient ; les fichiers sont lus du plus ancien au plus récent, la copie
// d'une reprise arrive toujours après l'original.
async function lireClaude(fichier, proprietaires) {
  const messages = new Map();
  let cwd = null;
  for await (const l of lignesJson(fichier)) {
    if (l.cwd && !cwd) cwd = l.cwd;
    const m = l.message;
    if (l.type !== "assistant" || !m?.id || !m.usage || !m.model || m.model.startsWith("<")) continue;
    const premier = messages.get(m.id);
    messages.set(m.id, { ts: premier?.ts || l.timestamp, modele: m.model, usage: m.usage, annexe: !!l.isSidechain, session: l.sessionId });
  }
  const relatif = path.relative(RACINE_CLAUDE, fichier);
  const sousAgent = relatif.includes(`${path.sep}subagents${path.sep}`);
  const tranches = new Map();
  for (const [id, { ts, modele, usage, annexe, session }] of messages) {
    const proprietaire = proprietaires[id];
    if (proprietaire && proprietaire[0] !== relatif) continue;
    proprietaires[id] = [relatif, Date.parse(ts) || Date.now()];
    const h = heure(ts);
    if (!h) continue;
    const cle = `${modele}|${h}`;
    ajouter(tranches, cle, {
      event_uid: `claude_code:${empreinte(relatif)}:${propre(modele)}:${h}`,
      source: "claude_code", timestamp: h, run_id: session ? String(session).slice(0, 80) : null,
      project_id: projetDe(cwd), step_type: sousAgent || annexe ? "sous-agent" : "session", model_name: modele,
    }, {
      entree: (usage.input_tokens || 0) + (usage.cache_creation_input_tokens || 0),
      sortie: usage.output_tokens || 0,
      cache: usage.cache_read_input_tokens || 0,
    });
  }
  return duMoteur(cwd) ? [] : [...tranches.values()];
}

// Une session ouverte dans l'espace d'un run est déjà comptée par le moteur (`moteur:step:*`) :
// la renvoyer doublerait ses tokens. Ses messages restent retenus, pour les reprises.
const duMoteur = (cwd) => projetDe(cwd) === "runs-moteur";

// Codex répète parfois un `token_count` identique : on ne compte un relevé que si le total
// cumulé a bougé. `input_tokens` inclut la part lue en cache (convention OpenAI).
async function lireCodex(fichier) {
  let session = null, cwd = null, modele = null, dernierTotal = -1;
  const tranches = new Map();
  for await (const l of lignesJson(fichier)) {
    const p = l.payload || {};
    if (l.type === "session_meta") { session = p.id || session; cwd = p.cwd || cwd; }
    if (l.type === "turn_context") { modele = p.model || modele; cwd = p.cwd || cwd; }
    if (l.type !== "event_msg" || p.type !== "token_count" || !p.info?.last_token_usage) continue;
    const total = p.info.total_token_usage?.total_tokens;
    if (typeof total === "number" && total === dernierTotal) continue;
    dernierTotal = total;
    const h = heure(l.timestamp);
    if (!h) continue;
    const u = p.info.last_token_usage;
    const nom = modele || "inconnu";
    const cache = u.cached_input_tokens || 0;
    ajouter(tranches, `${nom}|${h}`, {
      event_uid: `codex:${empreinte(path.relative(RACINE_CODEX, fichier))}:${propre(nom)}:${h}`,
      source: "codex", timestamp: h, run_id: session ? String(session).slice(0, 80) : null,
      project_id: projetDe(cwd), step_type: "session", model_name: nom,
    }, { entree: Math.max(0, (u.input_tokens || 0) - cache), sortie: u.output_tokens || 0, cache });
  }
  return duMoteur(cwd) ? [] : [...tranches.values()].map((t) => ({ ...t, project_id: t.project_id ?? projetDe(cwd) }));
}

// Un relevé par modèle chargé ; Ollama ne garde aucun historique, on ne voit que l'instant.
async function releverVram() {
  try {
    const r = await fetch(`${OLLAMA}/api/ps`, { signal: AbortSignal.timeout(2000) });
    if (!r.ok) return [];
    const { models = [] } = await r.json();
    const minute = new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString();
    return models.filter((m) => m.name).map((m) => ({
      event_uid: `ollama:vram:${propre(MACHINE)}:${propre(m.name)}:${minute}`,
      source: "ollama", timestamp: minute, step_type: "vram", status: "echantillon", model_name: m.name,
      vram_mb: Math.round((m.size_vram || 0) / 1_048_576),
    }));
  } catch {
    return [];
  }
}

// Journal des appels Ollama : relu à partir du dernier octet envoyé, lignes complètes seulement.
// Une ligne illisible ou hors format est ignorée sans bloquer les suivantes.
const nombre = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);
const entier = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : undefined);

function ligneOllama(brut) {
  let j;
  try { j = JSON.parse(brut); } catch { return null; }
  if (!j || typeof j !== "object" || typeof j.modele !== "string" || !Number.isFinite(Date.parse(j.ts))) return null;
  const ligne = {
    event_uid: `ollama:appel:${propre(MACHINE)}:${crypto.createHash("sha1").update(brut).digest("hex").slice(0, 20)}`,
    source: "ollama", timestamp: new Date(j.ts).toISOString(), step_type: "appel",
    status: j.statut === "ok" ? "success" : "tool_error", model_name: j.modele.slice(0, 200),
  };
  for (const [cle, valeur] of [["tokens_in", entier(j.tokens_in)], ["tokens_out", entier(j.tokens_out)],
    ["duration_ms", nombre(j.duree_ms)], ["ttft_ms", nombre(j.ttft_ms)], ["tokens_per_sec", nombre(j.tok_s)]]) {
    if (valeur !== undefined) ligne[cle] = valeur;
  }
  return ligne;
}

function lireJournalOllama(etat) {
  let taille;
  try { taille = fs.statSync(JOURNAL_OLLAMA).size; } catch { return { lignes: [], octet: 0 }; }
  let debut = etat.journalOllama?.octet || 0;
  // Fichier remplacé ou vidé : on repart du début, les identifiants stables évitent les doublons.
  if (taille < debut) debut = 0;
  if (taille === debut) return { lignes: [], octet: debut };
  const fd = fs.openSync(JOURNAL_OLLAMA, "r");
  try {
    const tampon = Buffer.alloc(taille - debut);
    fs.readSync(fd, tampon, 0, tampon.length, debut);
    const fin = tampon.lastIndexOf(0x0a) + 1;
    const lignes = tampon.subarray(0, fin).toString("utf8").split("\n").filter(Boolean).map(ligneOllama).filter(Boolean);
    return { lignes, octet: debut + fin };
  } finally {
    fs.closeSync(fd);
  }
}

function lireEtat() {
  try { return { messages: {}, ...JSON.parse(fs.readFileSync(ETAT, "utf8")) }; } catch { return { fichiers: {}, messages: {} }; }
}
function ecrireEtat(etat) {
  fs.mkdirSync(path.dirname(ETAT), { recursive: true });
  const tmp = `${ETAT}.tmp`;
  // Au-delà de 120 jours, une reprise est improbable : l'index ne grossit pas sans fin.
  const limite = Date.now() - 120 * 86_400_000;
  for (const [id, [, ts]] of Object.entries(etat.messages)) if (ts < limite) delete etat.messages[id];
  fs.writeFileSync(tmp, JSON.stringify(etat));
  fs.renameSync(tmp, ETAT);
}

function configuration() {
  const url = (ENV.TELEMETRIE_COCKPIT_URL || ENV.QUOTA_COCKPIT_URL || ENV.CONSEILLER_COCKPIT_URL || "").trim().replace(/\/$/, "");
  const jeton = (ENV.TELEMETRIE_JETON || ENV.QUOTA_JETON || ENV.CONSEILLER_JETON || "").trim();
  if (!url || !jeton) throw new Error("URL du cockpit ou jeton absent (voir deploy/systemd/telemetrie-pc.service)");
  const u = new URL(url);
  // Le jeton ne voyage en clair que vers la machine elle-même (essais locaux).
  if (u.protocol !== "https:" && !["127.0.0.1", "localhost"].includes(u.hostname)) throw new Error("le cockpit doit être joint en https");
  return { url, jeton };
}

async function envoyer({ url, jeton }, executions) {
  const r = await fetch(`${url}/api/analytics/ingest`, {
    method: "POST",
    headers: { Authorization: `Bearer ${jeton}`, "Content-Type": "application/json" },
    body: JSON.stringify({ version: 1, machine: MACHINE, envoyeLe: new Date().toISOString(), executions }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!r.ok) throw new Error(`cockpit ${r.status} : ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

async function main() {
  const essai = process.argv.includes("--essai");
  const tout = process.argv.includes("--tout");
  const etat = tout ? { fichiers: {}, messages: {} } : lireEtat();
  const config = essai ? null : configuration();

  // Les fichiers modifiés depuis le dernier passage, chacun avec ses lignes.
  const aRelire = [];
  const sources = [
    [RACINE_CLAUDE, (n) => n.endsWith(".jsonl"), lireClaude],
    [RACINE_CODEX, (n) => n.startsWith("rollout-") && n.endsWith(".jsonl"), lireCodex],
  ];
  for (const [racine, filtre, lire] of sources) {
    const modifies = [];
    for (const f of fichiers(racine, filtre)) {
      const s = fs.statSync(f);
      const signature = `${s.size}:${Math.floor(s.mtimeMs)}`;
      if (etat.fichiers[f] !== signature) modifies.push({ fichier: f, signature, ne: s.birthtimeMs || s.ctimeMs });
    }
    modifies.sort((a, b) => a.ne - b.ne || a.fichier.localeCompare(b.fichier));
    for (const x of modifies) {
      aRelire.push({ lignes: await lire(x.fichier, etat.messages), retenir: () => { etat.fichiers[x.fichier] = x.signature; } });
    }
  }
  const journal = lireJournalOllama(etat);
  aRelire.push({ lignes: journal.lignes, retenir: () => { etat.journalOllama = { octet: journal.octet }; } });
  const vram = await releverVram();

  const total = aRelire.reduce((n, x) => n + x.lignes.length, 0) + vram.length;
  const parSource = {};
  for (const l of [...aRelire.flatMap((x) => x.lignes), ...vram]) {
    const s = (parSource[l.source] ||= { lignes: 0, tokens: 0 });
    s.lignes += 1;
    s.tokens += (l.tokens_in || 0) + (l.tokens_out || 0);
  }
  if (essai) {
    console.log(JSON.stringify({ machine: MACHINE, fichiersModifies: aRelire.length - 1, lignes: total, parSource, exemple: aRelire.find((x) => x.lignes.length)?.lignes[0] || vram[0] || null }, null, 2));
    return;
  }

  // Envoi par lots de 500 ; un fichier n'est retenu que lorsque sa dernière ligne est acceptée.
  const file = [...vram, ...aRelire.flatMap((x) => x.lignes)];
  const fin = new Map();
  let position = vram.length;
  for (const x of aRelire) {
    position += x.lignes.length;
    fin.set(x, position);
  }
  let envoyees = 0;
  for (const x of aRelire) if (!x.lignes.length) x.retenir();
  try {
    for (let i = 0; i < file.length; i += TAILLE_LOT) {
      await envoyer(config, file.slice(i, i + TAILLE_LOT));
      envoyees = Math.min(file.length, i + TAILLE_LOT);
      for (const x of aRelire) if (fin.get(x) <= envoyees) x.retenir();
    }
  } finally {
    ecrireEtat(etat);
  }
  console.log(`télémétrie : ${envoyees} ligne(s) envoyée(s), ${aRelire.length - 1} fichier(s) relu(s)`);
}

main().catch((err) => {
  console.error(`télémétrie : ${err.message}`);
  process.exit(1);
});
