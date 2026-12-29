// « Demander au cockpit » (§11.7) : les fils de conversation, lus depuis l'event store et
// rendus dans la forme de `agent-orchestrator/packages/schemas/chat.js`.
//
// Le cockpit n'appelle aucun modèle : poser une question dépose un message et une commande
// `chat.respond`, que le runner du NAS consomme avec sa propre clé. Qwen fait exception : sa
// question part au PC par le pont (src/reponse-chat.js), sans commande.

const signature = require("./signature-commandes");
const rag = require("./rag");
const conseiller = require("./conseiller");
const { MODELE, ATTENTE_MAX_MS } = require("./reponse-chat");
const { chat } = require("agent-orchestrator");
const ragDisponible = (store) => chat.RAG_VERSION === 1 && process.env.COCKPIT_RAG !== "0" && rag.runnerCompatible(store);

// Une question plus longue relève d'un document, pas d'un chat.
const LONGUEUR_MAX = 4000;
const AGENTS = ["cockpit", "claude", "codex"];
const QWEN = "qwen";
const echecQwen = (motif) => `Qwen n'a pas répondu : ${String(motif).replace(/\.$/, "")}.`;
const ouverte = (m) => m.role === "assistant" && ["queued", "streaming"].includes(m.status);

function actions(m) {
  if (!m.actions_json) return [];
  try {
    const lues = JSON.parse(m.actions_json);
    return Array.isArray(lues) ? lues : [];
  } catch {
    return [];
  }
}

function message(m) {
  return {
    id: m.id,
    role: m.role,
    contenu: m.content,
    statut: m.status,
    creeLe: m.created_at,
    termineLe: m.completed_at || null,
    coutEquivalentUsd: Number(m.est_cost_usd || 0),
    agent: m.role === "assistant" ? m.agent || "cockpit" : null,
    actions: actions(m),
  };
}

/**
 * Les réponses de Qwen d'un fil : l'event store porte le message, la base du pont le travail du
 * PC. Celle-ci fait foi, et une réponse finie est recopiée à la première lecture : un arrêt
 * entre les deux écritures ne laisse pas une question en suspens.
 */
function reponsesQwen(store, messages, base) {
  const siennes = messages.filter((m) => m.role === "assistant" && m.agent === QWEN);
  const travaux = siennes.length && base ? conseiller.lireReponses(base, siennes.map((m) => m.id)) : null;
  for (const m of siennes.filter(ouverte)) {
    const t = travaux?.get(m.id);
    if (!travaux || t?.statut === "a_faire") continue;
    if (t?.statut === "en_cours") m.status = "streaming";
    else if (t?.statut === "fait" && t.resultat) {
      Object.assign(m, store.majMessageChat(m.id, { content: t.resultat.texte, status: "complete", estCostUsd: 0, tokensIn: t.resultat.tokens.entree, tokensOut: t.resultat.tokens.sortie }));
    } else if (t || Date.now() - Date.parse(m.created_at) >= ATTENTE_MAX_MS) {
      Object.assign(m, store.majMessageChat(m.id, { content: echecQwen(t?.erreur || "question perdue avant d'atteindre le PC"), status: "failed" }));
    }
  }
  return new Map(siennes.map((m) => {
    const t = travaux?.get(m.id);
    return [m.id, { termineLe: ouverte(m) ? null : t?.finiLe ?? m.completed_at ?? null,
      local: { modele: t?.modele ?? MODELE.nom, lectures: t?.resultat?.outils ?? [], depots: t?.resultat?.depots ?? [], dureeMs: t?.resultat?.duree_ms ?? null } }];
  }));
}

function fil(f) {
  return {
    id: f.id,
    titre: f.title,
    projet: f.project_id || null,
    creePar: f.created_by,
    creeLe: f.created_at,
    majLe: f.updated_at,
    dernierMessage: f.dernier_message ?? (f.messages && f.messages.length ? f.messages[f.messages.length - 1].content : null),
  };
}

function usage(store, plafondUsd) {
  const u = store.usageChatMois();
  return { coutEquivalentUsd: u.coutEquivalentUsd, plafondUsd, depuis: u.depuis, bloque: u.coutEquivalentUsd >= plafondUsd };
}

/**
 * @param {any} store
 * @param {{ plafondUsd: number, modele: string, agents?: Array<{ id: string, nom: string, modele: string }> }} options
 * @param {{ base: string, actif: boolean }|null} [qwen] le pont du PC, et si Qwen est activé
 */
function listeFils(store, { plafondUsd, modele, agents = [{ id: "cockpit", nom: "Cockpit", modele }] }, qwen = null) {
  return { fils: store.filsChat({ limite: 30 }).map(fil), usage: usage(store, plafondUsd), modele, agents,
    ...(qwen?.actif ? { repondantLocal: conseiller.etatRepondant(qwen.base) } : {}) };
}

function filDetaille(store, id, qwen = null) {
  const f = store.filChat(id);
  if (!f) return null;
  const locales = reponsesQwen(store, f.messages, qwen?.base);
  const documents = rag.vues(store, f.messages);
  return { ...fil(f), messages: f.messages.map((m) => {
    const locale = locales.get(m.id);
    if (locale) return { ...message(m), agent: null, ...locale };
    const resultat = message(m), documentation = documents.get(m.id);
    return documentation ? { ...resultat, rag: documentation } : resultat;
  }) };
}

/**
 * Pose une question : message de Raphaël, réponse en attente, commande pour le runner.
 * Rend `{ code, corps }` : les refus disent pourquoi, dans les mêmes termes que le reste
 * de l'API.
 * @param {any} store
 * `agent` : qui répond (cockpit par défaut, claude, codex ou qwen) ; un fil peut changer de
 * répondant d'une question à l'autre.
 * @param {{ threadId?: string|null, contenu: unknown, par: string, canal?: string|null,
 *   plafondUsd: number, projet?: string|null, agent?: unknown,
 *   qwen?: { base: string, actif: boolean }|null }} demande
 */
function poser(store, { threadId = null, contenu, par, canal = null, plafondUsd, projet = null, agent = "cockpit", mode, runId, qwen = null, cleSignature = signature.cleEnv() }) {
  if (mode !== undefined && (mode !== "rag" || agent !== "cockpit" || !ragDisponible(store))) return { code: 400, corps: { erreur: "mode documentaire indisponible pour ce répondant" } };
  if (mode === "rag" && (typeof runId !== "string" || !store.run(runId))) return { code: 404, corps: { erreur: "run documentaire inconnu" } };
  if (mode === undefined && runId !== undefined) return { code: 400, corps: { erreur: "run documentaire sans mode" } };
  const pourQwen = agent === QWEN && qwen?.actif === true;
  if (!pourQwen && !AGENTS.includes(/** @type {string} */ (agent))) return { code: 400, corps: { erreur: `répondant inconnu : ${String(agent)}` } };
  const texte = typeof contenu === "string" ? contenu.trim() : "";
  if (!texte) return { code: 400, corps: { erreur: "question vide" } };
  if (texte.length > LONGUEUR_MAX) return { code: 413, corps: { erreur: `question trop longue (${LONGUEUR_MAX} caractères au plus)` } };
  // Qwen ne consomme pas l'abonnement : le plafond ne le concerne pas.
  if (!pourQwen && usage(store, plafondUsd).bloque) {
    return { code: 429, corps: { erreur: `plafond mensuel du chat atteint (${plafondUsd} $ équivalent) : le chat reprend le mois prochain` } };
  }

  // Refusée avant d'écrire quoi que ce soit : une question à un PC absent ne laisse pas de trace.
  const etatQwen = pourQwen ? conseiller.etatRepondant(qwen.base) : null;
  if (etatQwen && !etatQwen.disponible) return { code: 409, corps: { erreur: `Qwen ne peut pas répondre : ${etatQwen.motif}` } };

  let cible = threadId;
  if (cible) {
    const existant = store.filChat(cible);
    if (!existant) return { code: 404, corps: { erreur: "conversation inconnue" } };
    reponsesQwen(store, existant.messages, qwen?.base);
    // Une question à la fois par fil : la suivante lirait un contexte sans la réponse.
    if (existant.messages.some(ouverte)) {
      return { code: 409, corps: { erreur: "une réponse est déjà en cours dans cette conversation" } };
    }
  } else {
    cible = store.creerFilChat({ title: texte.split("\n")[0].slice(0, 80), projectId: projet, par }).id;
  }

  store.ajouterMessageChat({ threadId: cible, role: "user", content: texte });
  const reponse = store.ajouterMessageChat({ threadId: cible, role: "assistant", status: "queued", agent });
  if (pourQwen) {
    try {
      conseiller.demanderReponse(qwen.base, { threadId: cible, messageId: reponse.id, messages: store.filChat(cible).messages });
    } catch (err) {
      store.majMessageChat(reponse.id, { content: echecQwen(err.message), status: "failed" });
    }
    return { code: 202, corps: filDetaille(store, cible, qwen) };
  }
  if (mode === "rag") rag.initialiser(store, reponse.id, runId);
  // Signée : les relances et commentaires que le chat dépose citent cette question.
  store.creerCommande({ kind: "chat.respond", payload: { threadId: cible, responseMessageId: reponse.id, agent, ...(mode === "rag" ? { mode, runId } : {}) }, par, canal, signer: signature.signataire(cleSignature, "chat.respond") });
  return { code: 202, corps: filDetaille(store, cible, qwen) };
}

module.exports = { listeFils, filDetaille, poser, LONGUEUR_MAX, AGENTS, ragDisponible };
