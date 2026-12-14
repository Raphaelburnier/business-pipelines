// Recherches documentaires privées de Demander. Le PC relève les travaux sur le NAS.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
let schema = null;
try { schema = require('agent-orchestrator/packages/schemas/rag').rag; }
catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }

const DELAI = 30_000;
const PRESENCE = 45_000;
const MESSAGES = {
  PC_INDISPONIBLE: 'Recherche documentaire indisponible, le PC ne répond pas.',
  DELAI_DEPASSE: 'La recherche documentaire a dépassé son délai.',
  INDEX_ABSENT: 'Le PC ne dispose pas encore d’un index documentaire.',
  INDEX_INCOMPATIBLE: 'L’index documentaire doit être actualisé sur le PC.',
  RECHERCHE_ECHOUEE: 'La recherche documentaire a échoué sur le PC.',
  VERSION_INCOMPATIBLE: 'Les versions du pont documentaire sont incompatibles.',
};
function base(store) { return path.join(path.dirname(store.chemin), 'rag.sqlite'); }
function avec(store, fn) {
  const fichier = base(store);
  fs.mkdirSync(path.dirname(fichier), { recursive: true });
  const db = new DatabaseSync(fichier);
  try {
    fs.chmodSync(fichier, 0o600);
    db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS rag_pc (id INTEGER PRIMARY KEY, vu INTEGER, generation TEXT, indexe_le TEXT);
      CREATE TABLE IF NOT EXISTS rag_runner (id INTEGER PRIMARY KEY, vu INTEGER);
      CREATE TABLE IF NOT EXISTS rag_messages (id TEXT PRIMARY KEY, run_id TEXT NOT NULL, sources TEXT NOT NULL DEFAULT '[]', avertissements TEXT NOT NULL DEFAULT '[]');
      CREATE TABLE IF NOT EXISTS rag_recherches (id TEXT PRIMARY KEY, message_id TEXT NOT NULL, question TEXT NOT NULL, expire INTEGER NOT NULL, bail TEXT, statut TEXT NOT NULL, resultat TEXT, erreur TEXT);`);
    return fn(db);
  } finally { db.close(); }
}
function vivant(store, id) {
  const m = store.messageChat(id);
  return !!m && ['queued', 'streaming'].includes(m.status) && !!store.filChat(m.thread_id);
}
// Une panne des métadonnées optionnelles ne doit jamais couper le chat ordinaire.
function lecture(store, fn, fallback) {
  let db;
  try {
    if (!schema || !fs.existsSync(base(store))) return fallback;
    db = new DatabaseSync(base(store), { readOnly: true });
    db.exec('PRAGMA busy_timeout=50');
    return fn(db);
  } catch { return fallback; }
  finally { try { db?.close(); } catch {} }
}
function battreRunner(store, maintenant = Date.now()) {
  avec(store, (db) => db.prepare('INSERT OR REPLACE INTO rag_runner VALUES (1,?)').run(maintenant));
}
function runnerCompatible(store, maintenant = Date.now()) {
  return lecture(store, (db) => {
    const r = db.prepare('SELECT vu FROM rag_runner WHERE id=1').get();
    return !!r && maintenant >= r.vu && maintenant - r.vu <= PRESENCE;
  }, false);
}
function initialiser(store, id, runId) {
  avec(store, (db) => db.prepare('INSERT OR IGNORE INTO rag_messages(id,run_id) VALUES (?,?)').run(id, runId));
}
function avertir(store, id, texte) {
  avec(store, (db) => {
    const m = db.prepare('SELECT avertissements FROM rag_messages WHERE id=?').get(id);
    if (!m) return;
    const l = JSON.parse(m.avertissements);
    if (!l.includes(texte) && l.length < 20) db.prepare('UPDATE rag_messages SET avertissements=? WHERE id=?').run(JSON.stringify([...l, texte]), id);
  });
}
function vueLigne(m, contenu) {
  const sources = JSON.parse(m.sources), avertissements = JSON.parse(m.avertissements);
  for (const [, repere] of contenu.matchAll(/\[(R[0-9]+)\]/g)) {
    if (!sources.some((s) => s.repere === repere) && avertissements.length < 20) {
      const texte = `Référence ${repere.slice(0, 80)} inconnue dans cette réponse.`;
      if (!avertissements.includes(texte)) avertissements.push(texte);
    }
  }
  return schema.vue.parse({ version: 1, etat: sources.length ? (avertissements.length ? 'partiel' : 'disponible') : 'indisponible', avertissements, sources });
}
function vues(store, messages) {
  const assistants = new Map(messages.filter((m) => m.role === 'assistant').map((m) => [m.id, m.content || '']));
  if (!assistants.size) return new Map();
  return lecture(store, (db) => {
    const resultat = new Map(), ids = [...assistants.keys()];
    for (let i = 0; i < ids.length; i += 500) {
      const lot = ids.slice(i, i + 500);
      const rows = db.prepare(`SELECT * FROM rag_messages WHERE id IN (${lot.map(() => '?').join(',')})`).all(...lot);
      for (const row of rows) {
        try { resultat.set(row.id, vueLigne(row, assistants.get(row.id))); }
        catch { /* Une ligne invalide reste isolée des autres messages. */ }
      }
    }
    return resultat;
  }, new Map());
}
function vue(store, id, contenu = '') {
  return vues(store, [{ id, role: 'assistant', content: contenu }]).get(id) || null;
}
function battement(store, corps, maintenant = Date.now()) {
  const b = schema.battement.parse(corps);
  avec(store, (db) => db.prepare('INSERT OR REPLACE INTO rag_pc VALUES (1,?,?,?)').run(maintenant, b.generation, b.indexe_le));
  return { version: 1, accepte: true, releveLe: new Date(maintenant).toISOString() };
}
function creer(store, messageId, question, maintenant = Date.now()) {
  schema.demande.parse({ question, vault: 'agentic-os', mode: 'graph', limit: 6 });
  if (!vivant(store, messageId)) return { erreur: 'RECHERCHE_ECHOUEE' };
  return avec(store, (db) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const pc = db.prepare('SELECT * FROM rag_pc WHERE id=1').get();
      const n = db.prepare('SELECT count(*) AS n FROM rag_recherches WHERE message_id=?').get(messageId).n;
      let erreur = !pc || maintenant - pc.vu > PRESENCE ? 'PC_INDISPONIBLE' : !pc.generation ? 'INDEX_ABSENT' : n >= 2 ? 'RECHERCHE_ECHOUEE' : null;
      if (!erreur && db.prepare("SELECT count(*) AS n FROM rag_recherches WHERE statut IN ('attente','en-cours') AND expire>?").get(maintenant).n >= 8) erreur = 'RECHERCHE_ECHOUEE';
      if (erreur) { db.exec('COMMIT'); return { erreur }; }
      const id = crypto.randomUUID();
      db.prepare("INSERT INTO rag_recherches(id,message_id,question,expire,statut) VALUES (?,?,?,?,'attente')").run(id, messageId, question, maintenant + DELAI);
      db.exec('COMMIT');
      return { id };
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  });
}
function prendre(store, maintenant = Date.now()) {
  return avec(store, (db) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare("UPDATE rag_recherches SET statut='expire', erreur='DELAI_DEPASSE' WHERE expire<=? AND statut IN ('attente','en-cours')").run(maintenant);
      for (const r of db.prepare("SELECT * FROM rag_recherches WHERE statut='attente' ORDER BY rowid").all()) {
        if (!vivant(store, r.message_id)) { db.prepare("UPDATE rag_recherches SET statut='abandonne' WHERE id=?").run(r.id); continue; }
        const bail = crypto.randomUUID();
        db.prepare("UPDATE rag_recherches SET statut='en-cours', bail=? WHERE id=?").run(bail, r.id);
        db.exec('COMMIT');
        return { version: 1, id: r.id, bail, expireLe: new Date(r.expire).toISOString(), demande: { question: r.question, vault: 'agentic-os', mode: 'graph', limit: 6 } };
      }
      db.exec('COMMIT'); return null;
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  });
}
function rendre(store, corps, maintenant = Date.now()) {
  if (Buffer.byteLength(JSON.stringify(corps)) > 256 * 1024) throw new Error('résultat documentaire trop volumineux');
  const retour = schema.retour.parse(corps);
  return avec(store, (db) => {
    const r = db.prepare('SELECT * FROM rag_recherches WHERE id=?').get(retour.id);
    if (!r || r.statut !== 'en-cours' || r.bail !== retour.bail || r.expire <= maintenant || !vivant(store, r.message_id)) return { ignore: true };
    if (retour.resultat && retour.resultat.question !== r.question) throw new Error('question documentaire différente');
    db.prepare("UPDATE rag_recherches SET statut='termine', resultat=?, erreur=? WHERE id=? AND statut='en-cours' AND bail=?")
      .run(retour.resultat ? JSON.stringify(retour.resultat) : null, retour.erreur?.code ?? null, r.id, retour.bail);
    return { accepte: true };
  });
}
function consulter(store, id, maintenant = Date.now()) {
  return avec(store, (db) => {
    const r = db.prepare('SELECT * FROM rag_recherches WHERE id=?').get(id);
    if (!r) return { erreur: 'RECHERCHE_ECHOUEE' };
    if (r.statut === 'termine') return r.erreur ? { erreur: r.erreur } : JSON.parse(r.resultat);
    if (r.expire <= maintenant || !vivant(store, r.message_id)) return { erreur: 'DELAI_DEPASSE' };
    return null;
  });
}
function enregistrer(store, messageId, resultat) {
  return avec(store, (db) => {
    const m = db.prepare('SELECT * FROM rag_messages WHERE id=?').get(messageId);
    const sources = JSON.parse(m.sources);
    for (const p of resultat.resultats) {
      const connu = sources.find((s) => s.generation === resultat.generation && s.id_note === p.id_note && s.ligne_debut === p.ligne_debut && s.ligne_fin === p.ligne_fin);
      if (connu || sources.length >= 12) continue;
      const ouvrir = `obsidian://open?${new URLSearchParams({ vault: 'Agentic OS', file: p.chemin })}`;
      sources.push({ ...p, ouvrir, repere: `R${sources.length + 1}`, generation: resultat.generation, indexe_le: resultat.indexe_le });
    }
    db.prepare('UPDATE rag_messages SET sources=? WHERE id=?').run(JSON.stringify(sources), messageId);
    return sources;
  });
}
function adaptateur(store, messageId, { attendre = (ms) => new Promise((r) => setTimeout(r, ms)), horloge = Date.now } = {}) {
  return {
    chercher: async ({ requete }) => {
      const travail = creer(store, messageId, requete, horloge());
      let resultat = travail.erreur ? travail : null;
      while (!resultat) { resultat = consulter(store, travail.id, horloge()); if (!resultat) await attendre(150); }
      if (resultat.erreur) { avertir(store, messageId, MESSAGES[resultat.erreur] || MESSAGES.RECHERCHE_ECHOUEE); return vue(store, messageId); }
      if (!resultat.resultats.length) avertir(store, messageId, 'Aucun passage documentaire trouvé pour cette recherche.');
      if (horloge() - Date.parse(resultat.indexe_le) > 86_400_000) avertir(store, messageId, 'Index ancien, vérifier la date des sources.');
      if (!vivant(store, messageId)) return { erreur: 'réponse terminée' };
      enregistrer(store, messageId, resultat);
      return vue(store, messageId);
    },
    lire: ({ chemin }) => ({ sources: (vue(store, messageId)?.sources || []).filter((s) => s.chemin === chemin), lecture: 'extraits de la génération consultée' }),
  };
}
module.exports = { base, initialiser, vue, vues, battement, battreRunner, runnerCompatible, creer, prendre, rendre, consulter, adaptateur, MESSAGES };
