// Contrat du lot envoyé par le collecteur du PC (22.2, format validé par Raphaël le 2026-12-14) :
//
//   { version: 1, machine, envoyeLe, executions: [ligne, ...] }   (500 lignes au plus)
//
// Chaque ligne reprend des colonnes d'`execution_events`. Le contrôle est strict : une clé
// inconnue refuse tout le lot, pour qu'un collecteur plus récent ne glisse pas un champ que la
// base ignorerait en silence. `event_uid` commence par la source de la ligne : un lot du PC ne
// peut donc jamais réécrire une ligne du moteur (`moteur:`) ni de la démo.
class RefusLot extends Error {}

const SOURCES = { claude_code: { provider: "anthropic", local: 0 }, codex: { provider: "openai", local: 0 }, ollama: { provider: "ollama", local: 1 } };
const MAX_LIGNES = 500;
const TEXTES = ["run_id", "project_id", "step_type", "agent_role", "provider", "model_name", "status", "error_category"];
const ENTIERS = ["tokens_in", "tokens_out", "tokens_cache_read", "attempt", "loop_index"];
const REELS = ["ttft_ms", "duration_ms", "tokens_per_sec", "vram_mb"];
const CLES_LIGNE = new Set(["event_uid", "source", "timestamp", "is_local", ...TEXTES, ...ENTIERS, ...REELS]);
const CLES_LOT = new Set(["version", "machine", "envoyeLe", "executions"]);

const estObjet = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const dateIso = (v) => typeof v === "string" && v.length <= 40 && Number.isFinite(Date.parse(v));

function ligneValide(brute, i, machine) {
  const ou = `ligne ${i}`;
  if (!estObjet(brute)) throw new RefusLot(`${ou} : objet attendu`);
  for (const cle of Object.keys(brute)) if (!CLES_LIGNE.has(cle)) throw new RefusLot(`${ou} : champ inconnu ${cle.slice(0, 40)}`);
  const source = brute.source;
  if (typeof source !== "string" || !Object.hasOwn(SOURCES, source)) throw new RefusLot(`${ou} : source attendue claude_code, codex ou ollama`);
  const uid = brute.event_uid;
  if (typeof uid !== "string" || uid.length > 200 || !uid.startsWith(`${source}:`) || !/^[\w.:@/-]+$/.test(uid)) {
    throw new RefusLot(`${ou} : event_uid doit commencer par « ${source}: »`);
  }
  if (!dateIso(brute.timestamp)) throw new RefusLot(`${ou} : timestamp ISO attendu`);
  const ligne = {
    event_uid: uid, source, timestamp: new Date(brute.timestamp).toISOString(), machine_id: machine,
    provider: SOURCES[source].provider, is_local: SOURCES[source].local, status: "success", attempt: 1, loop_index: 0,
    tokens_in: 0, tokens_out: 0, tokens_cache_read: 0,
  };
  for (const cle of TEXTES) {
    if (brute[cle] === undefined || brute[cle] === null) continue;
    if (typeof brute[cle] !== "string" || brute[cle].length > 200) throw new RefusLot(`${ou} : ${cle} doit être un texte de 200 caractères au plus`);
    ligne[cle] = brute[cle];
  }
  for (const cle of ENTIERS) {
    if (brute[cle] === undefined) continue;
    if (!Number.isSafeInteger(brute[cle]) || brute[cle] < 0) throw new RefusLot(`${ou} : ${cle} doit être un entier positif`);
    ligne[cle] = brute[cle];
  }
  for (const cle of REELS) {
    if (brute[cle] === undefined || brute[cle] === null) continue;
    if (typeof brute[cle] !== "number" || !Number.isFinite(brute[cle]) || brute[cle] < 0) throw new RefusLot(`${ou} : ${cle} doit être un nombre positif`);
    ligne[cle] = brute[cle];
  }
  if (brute.is_local !== undefined) {
    if (brute.is_local !== 0 && brute.is_local !== 1) throw new RefusLot(`${ou} : is_local vaut 0 ou 1`);
    ligne.is_local = brute.is_local;
  }
  return ligne;
}

/** Valide un lot du PC et rend les lignes prêtes pour `execution_events`. */
function validerLot(corps) {
  if (!estObjet(corps)) throw new RefusLot("objet JSON attendu");
  for (const cle of Object.keys(corps)) if (!CLES_LOT.has(cle)) throw new RefusLot(`champ de lot inconnu : ${cle.slice(0, 40)}`);
  if (corps.version !== 1) throw new RefusLot("version 1 attendue");
  if (typeof corps.machine !== "string" || !/^[\w.-]{1,64}$/.test(corps.machine)) throw new RefusLot("machine : nom court attendu (lettres, chiffres, . _ -)");
  if (!dateIso(corps.envoyeLe)) throw new RefusLot("envoyeLe : date ISO attendue");
  if (!Array.isArray(corps.executions) || corps.executions.length > MAX_LIGNES) throw new RefusLot(`executions : tableau de ${MAX_LIGNES} lignes au plus`);
  const lignes = corps.executions.map((l, i) => ligneValide(l, i, corps.machine));
  return { machine: corps.machine, envoyeLe: new Date(corps.envoyeLe).toISOString(), lignes };
}

module.exports = { validerLot, RefusLot, SOURCES, MAX_LIGNES };
