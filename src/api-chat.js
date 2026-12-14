// « Demander au cockpit » (§11.7) : les fils de conversation, lus depuis l'event store et
// rendus dans la forme de `agent-orchestrator/packages/schemas/chat.js`.
//
// Le cockpit n'appelle aucun modèle : poser une question dépose un message et une commande
// `chat.respond`, que le runner du NAS consomme avec sa propre clé.

const signature = require("./signature-commandes");
const rag = require("./rag");
const { chat } = require("agent-orchestrator");
const ragDisponible = (store) => chat.RAG_VERSION === 1 && process.env.COCKPIT_RAG !== "0" && rag.runnerCompatible(store);

// Une question plus longue relève d'un document, pas d'un chat.
const LONGUEUR_MAX = 4000;
const AGENTS = ["cockpit", "claude", "codex"];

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
 */
function listeFils(store, { plafondUsd, modele, agents = [{ id: "cockpit", nom: "Cockpit", modele }] }) {
  return { fils: store.filsChat({ limite: 30 }).map(fil), usage: usage(store, plafondUsd), modele, agents };
}

function filDetaille(store, id) {
  const f = store.filChat(id);
  if (!f) return null;
  const documents = rag.vues(store, f.messages);
  return { ...fil(f), messages: f.messages.map((m) => {
    const resultat = message(m), documentation = documents.get(m.id);
    return documentation ? { ...resultat, rag: documentation } : resultat;
  }) };
}

/**
 * Pose une question : message de Raphaël, réponse en attente, commande pour le runner.
 * Rend `{ code, corps }` : les refus disent pourquoi, dans les mêmes termes que le reste
 * de l'API.
 * @param {any} store
 * `agent` : qui répond (cockpit par défaut, claude ou codex) ; un fil peut changer de
 * répondant d'une question à l'autre.
 * @param {{ threadId?: string|null, contenu: unknown, par: string, canal?: string|null,
 *   plafondUsd: number, projet?: string|null, agent?: unknown }} demande
 */
function poser(store, { threadId = null, contenu, par, canal = null, plafondUsd, projet = null, agent = "cockpit", mode, runId, cleSignature = signature.cleEnv() }) {
  if (mode !== undefined && (mode !== "rag" || agent !== "cockpit" || !ragDisponible(store))) return { code: 400, corps: { erreur: "mode documentaire indisponible pour ce répondant" } };
  if (mode === "rag" && (typeof runId !== "string" || !store.run(runId))) return { code: 404, corps: { erreur: "run documentaire inconnu" } };
  if (mode === undefined && runId !== undefined) return { code: 400, corps: { erreur: "run documentaire sans mode" } };
  if (!AGENTS.includes(/** @type {string} */ (agent))) return { code: 400, corps: { erreur: `répondant inconnu : ${String(agent)}` } };
  const texte = typeof contenu === "string" ? contenu.trim() : "";
  if (!texte) return { code: 400, corps: { erreur: "question vide" } };
  if (texte.length > LONGUEUR_MAX) return { code: 413, corps: { erreur: `question trop longue (${LONGUEUR_MAX} caractères au plus)` } };
  if (usage(store, plafondUsd).bloque) {
    return { code: 429, corps: { erreur: `plafond mensuel du chat atteint (${plafondUsd} $ équivalent) : le chat reprend le mois prochain` } };
  }

  let cible = threadId;
  if (cible) {
    const existant = store.filChat(cible);
    if (!existant) return { code: 404, corps: { erreur: "conversation inconnue" } };
    // Une question à la fois par fil : la suivante lirait un contexte sans la réponse.
    if (existant.messages.some((m) => m.role === "assistant" && ["queued", "streaming"].includes(m.status))) {
      return { code: 409, corps: { erreur: "une réponse est déjà en cours dans cette conversation" } };
    }
  } else {
    cible = store.creerFilChat({ title: texte.split("\n")[0].slice(0, 80), projectId: projet, par }).id;
  }

  store.ajouterMessageChat({ threadId: cible, role: "user", content: texte });
  const reponse = store.ajouterMessageChat({ threadId: cible, role: "assistant", status: "queued", agent });
  if (mode === "rag") rag.initialiser(store, reponse.id, runId);
  // Signée : les relances et commentaires que le chat dépose citent cette question.
  store.creerCommande({ kind: "chat.respond", payload: { threadId: cible, responseMessageId: reponse.id, agent, ...(mode === "rag" ? { mode, runId } : {}) }, par, canal, signer: signature.signataire(cleSignature, "chat.respond") });
  return { code: 202, corps: filDetaille(store, cible) };
}

module.exports = { listeFils, filDetaille, poser, LONGUEUR_MAX, AGENTS, ragDisponible };
