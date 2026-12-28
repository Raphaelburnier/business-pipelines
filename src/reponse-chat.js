// Les questions que « Demander » confie à Qwen, sur le PC (28.3). Formats validés le 27 décembre
// 2026 : docs/PLAN-repondant-qwen.md, schémas dans agent-orchestrator/packages/schemas/reponse-chat.js.
//
// Une question ne reste jamais en file : elle est prise tout de suite, ou elle échoue en le
// disant. Rien ne bascule sur Claude ou Codex. Les fonctions reçoivent la base ouverte par
// src/conseiller.js, où vivent les travaux du PC.
const crypto = require("crypto");
const { MODELE, reponseChat } = require("agent-orchestrator/packages/schemas/reponse-chat");

const GENRE = "reponse-chat";
// Le service demande du travail toutes les 2 s : 15 s sans prise, c'est un PC absent.
const ATTENTE_MAX_MS = 15_000;
// 240 s de réponse au plus sur le PC, et la marge du retour.
const PRIS_MAX_MS = 300_000;
// Il s'annonce toutes les 10 s, même pendant une réponse.
const PRESENCE_MS = 30_000;
const MESSAGES_MAX = 20;
const CARACTERES_MAX = 4_000;

const iso = (/** @type {number} */ ms) => new Date(ms).toISOString();
const cle = (/** @type {string} */ messageId) => `${GENRE}:${messageId}`;
function json(/** @type {any} */ texte) {
  try {
    return JSON.parse(texte);
  } catch {
    return null;
  }
}

const enRetard = (/** @type {any} */ t, /** @type {number} */ maintenant) =>
  (t.statut === "a_faire" && maintenant - Date.parse(t.cree_le) >= ATTENTE_MAX_MS) ||
  (t.statut === "en_cours" && maintenant - Date.parse(t.pris_le ?? t.cree_le) >= PRIS_MAX_MS);

function expirer(/** @type {any} */ db, /** @type {number} */ maintenant) {
  const fermer = db.prepare("UPDATE travaux SET statut = 'expire', fini_le = ?, bail = NULL, erreur = ? WHERE id = ? AND statut = ?");
  for (const t of db.prepare("SELECT * FROM travaux WHERE genre = ? AND statut IN ('a_faire', 'en_cours')").all(GENRE)) {
    if (!enRetard(t, maintenant)) continue;
    const motif = t.statut === "a_faire" ? "PC indisponible : la question n'a pas été prise" : "PC perdu pendant la réponse : rien reçu en 5 minutes";
    fermer.run(iso(maintenant), motif, t.id, t.statut);
  }
}

/** L'annonce du service. Sa ligne est à part : celle du pont porte l'état de la revue locale. */
function annoncer(/** @type {any} */ db, /** @type {unknown} */ annonce, /** @type {number} */ maintenant) {
  const lue = reponseChat.annonce.parse(annonce);
  db.prepare(
    `INSERT INTO agent (cle, vu_le, modele, annonce) VALUES ('repondant-local', ?, ?, ?)
     ON CONFLICT(cle) DO UPDATE SET vu_le = excluded.vu_le, modele = excluded.modele, annonce = excluded.annonce`
  ).run(iso(maintenant), lue.model, JSON.stringify(lue));
}

/** Qwen peut-il répondre maintenant ? Sinon, pourquoi. */
function etat(/** @type {any} */ db, /** @type {number} */ maintenant) {
  const ligne = db.prepare("SELECT * FROM agent WHERE cle = 'repondant-local'").get();
  const lue = reponseChat.annonce.safeParse(json(ligne?.annonce));
  const age = ligne ? maintenant - Date.parse(ligne.vu_le) : Infinity;
  let motif = null;
  if (!lue.success || !(Math.abs(age) <= PRESENCE_MS)) motif = "PC indisponible";
  else if (!lue.data.available) motif = lue.data.reason || "indisponible sur le PC";
  else if (lue.data.model !== MODELE.nom || lue.data.digest !== MODELE.empreinte) motif = "modèle non évalué";
  else if (db.prepare("SELECT 1 FROM travaux WHERE genre = ? AND statut IN ('a_faire', 'en_cours')").get(GENRE)) motif = "Qwen occupé";
  return { modele: MODELE.nom, disponible: motif === null, motif };
}

/**
 * Ce qui part au PC : la question et ce qui la précède, sans les réponses en échec.
 * @param {{ threadId: string, messageId: string, messages: any[] }} demande
 */
function charge({ threadId, messageId, messages }) {
  const utiles = messages.filter((m) => m.id !== messageId && m.content.trim() && (m.role === "user" || m.status === "complete"));
  return reponseChat.charge.parse({
    version: 1, threadId, messageId, model: MODELE.nom, model_digest: MODELE.empreinte,
    messages: utiles.slice(-MESSAGES_MAX).map((m) => ({ role: m.role, content: m.content.slice(0, CARACTERES_MAX) })),
  });
}

/** Dépose la question. L'appelant tient la transaction. */
function deposer(/** @type {any} */ db, /** @type {any} */ demande, /** @type {number} */ maintenant) {
  db.prepare("INSERT INTO travaux (cle, genre, dossier, empreinte, charge, cree_le) VALUES (?, ?, ?, ?, ?, ?)")
    .run(cle(demande.messageId), GENRE, demande.threadId, demande.model_digest, JSON.stringify(demande), iso(maintenant));
}

/** Le bail en cours autorise-t-il ce retour ou cette lecture ? */
const tient = (/** @type {any} */ t, /** @type {unknown} */ bail) =>
  t?.genre === GENRE && t.statut === "en_cours" && typeof bail === "string" && bail === t.bail;

/** Range le retour du PC ; rend le motif d'un résultat refusé, sinon `null`. */
function ranger(/** @type {any} */ db, /** @type {any} */ t, /** @type {any} */ corps, /** @type {number} */ maintenant) {
  const lu = corps.erreur ? null : reponseChat.resultat.safeParse(corps.resultat);
  const refus = lu && !lu.success ? "réponse du PC refusée : forme inattendue" : null;
  const erreur = corps.erreur ? String(corps.erreur).slice(0, 500) : refus;
  db.prepare("UPDATE travaux SET statut = ?, fini_le = ?, erreur = ?, resultat = ?, bail = NULL WHERE id = ?")
    .run(erreur ? "echec" : "fait", iso(maintenant), erreur, lu?.success ? JSON.stringify(lu.data) : null, t.id);
  return refus;
}

/** Compte une lecture du cockpit : un numéro d'appel ne sert qu'une fois, huit au plus. */
function compterLecture(/** @type {any} */ db, /** @type {any} */ t, /** @type {number} */ appel) {
  const bit = 1 << appel;
  return db.prepare("UPDATE travaux SET appels = COALESCE(appels, 0) | ? WHERE id = ? AND COALESCE(appels, 0) & ? = 0").run(bit, t.id, bit).changes === 1;
}

/**
 * Exécute une lecture demandée par le PC, avec les outils et les contrôles du chat du cockpit.
 * @param {Array<{ nom: string, schema: Record<string, any>, lire: Function }>} definitions
 * @param {{ nom: string, arguments: Record<string, unknown> }} demande
 */
async function lire(definitions, { nom, arguments: args }) {
  const outil = definitions.find((o) => o.nom === nom);
  if (!outil) return { erreur: `lecture ${nom} indisponible sur ce cockpit` };
  const inconnu = Object.keys(args).find((k) => !Object.hasOwn(outil.schema, k));
  if (inconnu) return { erreur: `argument inconnu : ${inconnu.slice(0, 60)}` };
  /** @type {Record<string, unknown>} */
  const valides = {};
  for (const [k, schema] of Object.entries(outil.schema)) {
    const lu = schema.safeParse(args[k]);
    if (!lu.success) return { erreur: `argument ${k} absent ou invalide` };
    if (lu.data !== undefined) valides[k] = lu.data;
  }
  try {
    return { ok: true, contenu: (await outil.lire(valides)) ?? null };
  } catch (err) {
    return { erreur: String(err instanceof Error ? err.message : err).split("\n")[0].slice(0, 300) };
  }
}

function vue(/** @type {any} */ t) {
  return { statut: t.statut, erreur: t.erreur, finiLe: t.fini_le, modele: json(t.charge)?.model ?? null, resultat: json(t.resultat) };
}

module.exports = { GENRE, ATTENTE_MAX_MS, PRIS_MAX_MS, PRESENCE_MS, MODELE, demandeLecture: reponseChat.demandeLecture,
  cle, enRetard, expirer, annoncer, etat, charge, deposer, tient, ranger, compterLecture, lire, vue };
