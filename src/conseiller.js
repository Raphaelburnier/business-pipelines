// Pont du vault : index pour « Demander » et archivage des décisions humaines.
// Le conseiller a été retiré. Les noms historiques du pont sont conservés pour
// ne changer ni son protocole ni sa configuration pendant la livraison.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { DatabaseSync } = require("node:sqlite");
const vault = require("./vault-index");

// Un travail pris et jamais rendu (agent coupé en plein calcul) revient dans la file.
const PRIS_MAX_MS = 5 * 60_000;
// Une note n’est distribuée qu’à concurrence de trois prises après interruption.
const ESSAIS_MAX = 3;
// Une question de la page Analyse (22.3) attend quelqu'un devant l'écran : sans réponse en
// trois minutes, elle expire, sans nouvel essai.
const GRAPHIQUE_MAX_MS = 3 * 60_000;
const revueLocale = require("./revue-locale");
const reponseChat = require("./reponse-chat");
const GENRES = ["note", "graphique", "revue-code", reponseChat.GENRE];

class RefusConseiller extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS travaux (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  cle        TEXT NOT NULL UNIQUE,
  genre      TEXT NOT NULL,
  dossier    TEXT NOT NULL,
  empreinte  TEXT NOT NULL,
  charge     TEXT NOT NULL DEFAULT '{}',
  statut     TEXT NOT NULL DEFAULT 'a_faire',
  essais     INTEGER NOT NULL DEFAULT 0,
  cree_le    TEXT NOT NULL,
  pris_le    TEXT,
  bail       TEXT,
  fini_le    TEXT,
  erreur     TEXT
);
CREATE TABLE IF NOT EXISTS agent (
  cle        TEXT PRIMARY KEY,
  vu_le      TEXT NOT NULL,
  modele     TEXT,
  version    TEXT
);
`;

function avec(base, travail) {
  let db = null;
  try {
    fs.mkdirSync(path.dirname(path.resolve(base)), { recursive: true });
    db = new DatabaseSync(base);
    db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;");
    db.exec(SCHEMA);
    // Les installations déjà lancées avant les baux n'ont pas la colonne. SQLite ne propose
    // pas `ADD COLUMN IF NOT EXISTS`, donc la migration idempotente ignore le doublon.
    try {
      db.exec("ALTER TABLE travaux ADD COLUMN bail TEXT");
    } catch {}
    try {
      db.exec("ALTER TABLE travaux ADD COLUMN resultat TEXT");
    } catch {}
    try { db.exec("ALTER TABLE agent ADD COLUMN revue_code TEXT"); } catch {}
    try { db.exec("ALTER TABLE agent ADD COLUMN annonce TEXT"); } catch {}
    try { db.exec("ALTER TABLE travaux ADD COLUMN appels INTEGER"); } catch {}
    vault.preparer(db);
    return travail(db);
  } finally {
    if (db) {
      try {
        db.close();
      } catch {}
    }
  }
}

const iso = (ms) => new Date(ms).toISOString();
const json = (v, defaut) => {
  try {
    return JSON.parse(v);
  } catch {
    return defaut;
  }
};

// ---------- l'agent du PC ----------

/**
 * Le jeton de l'agent, comparé à son empreinte SHA-256 : le NAS ne garde pas le jeton
 * lui-même. Rend false sans empreinte configurée, jamais « tout le monde ».
 */
function jetonValide(entetes, empreinteAttendue) {
  const attendu = String(empreinteAttendue || "").trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(attendu)) return false;
  const m = String((entetes && entetes.authorization) || "").match(/^Bearer\s+(\S+)$/);
  if (!m) return false;
  const recu = crypto.createHash("sha256").update(m[1]).digest();
  return crypto.timingSafeEqual(recu, Buffer.from(attendu, "hex"));
}

/** Vérifie les réglages qui autorisent le pont vault à créer sa base. */
function erreurConfiguration({ base, approvalsDir, jetonSha256 }) {
  const empreinte = String(jetonSha256 || "").trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(empreinte)) return "CONSEILLER_JETON_SHA256 absent ou invalide";
  const cible = path.resolve(String(base || ""));
  const approbations = path.resolve(String(approvalsDir || ""));
  const relatif = path.relative(approbations, cible);
  if (!relatif || (!relatif.startsWith(`..${path.sep}`) && relatif !== ".." && !path.isAbsolute(relatif))) {
    return "CONSEILLER_BASE doit rester hors du répertoire des approbations";
  }
  return null;
}

function battement(base, { modele = null, version = null, revueCode = null } = {}, maintenant = Date.now()) {
  return avec(base, (db) => {
    db.prepare(
      `INSERT INTO agent (cle, vu_le, modele, version) VALUES ('pc', ?, ?, ?)
       ON CONFLICT(cle) DO UPDATE SET vu_le = excluded.vu_le, modele = excluded.modele, version = excluded.version`
    ).run(iso(maintenant), modele ? String(modele).slice(0, 80) : null, version ? String(version).slice(0, 40) : null);
    db.prepare("UPDATE agent SET revue_code = ? WHERE cle = 'pc'").run(JSON.stringify(revueLocale.capacite(revueCode)));
    const inv = vault.inventaire(db);
    return { vault: { head: inv.head, synchroLe: inv.synchroLe, fichiers: inv.fichiers } };
  });
}

function inventaireVault(base) {
  return avec(base, (db) => {
    const inv = vault.inventaire(db);
    return { head: inv.head, blobs: inv.blobs };
  });
}

function recevoirVault(base, lot, maintenant = Date.now()) {
  return avec(base, (db) => vault.appliquer(db, lot, maintenant));
}

function chercherVault(base, texte, opts) {
  return avec(base, (db) => vault.rechercher(db, texte, opts));
}

function lireVault(base, chemin, opts) {
  return avec(base, (db) => vault.lire(db, chemin, opts));
}

/**
 * Ce que l'index donne au chat du cockpit : le périmètre de notes autorisé, et l'état
 * de la dernière synchro, pour que le chat dise quand sa copie date.
 */
function vaultPourChat(base) {
  const synchro = () => avec(base, (db) => vault.inventaire(db).synchroLe);
  return {
    chercher: ({ requete, limite, dossier }) => {
      const resultats = chercherVault(base, requete, { limite, dossier });
      return { synchroLe: synchro(), resultats: resultats.length ? resultats : "aucune note trouvée pour ces mots" };
    },
    lire: ({ chemin, section }) => {
      const note = lireVault(base, chemin, { section });
      if (!note) {
        return vault.dansPerimetre(chemin)
          ? `note ${chemin} absente de l'index (chemin tiré de vault_search ?)`
          : `note ${chemin} hors du périmètre lisible (${vault.PERIMETRE.join(", ")})`;
      }
      return { synchroLe: synchro(), ...note };
    },
  };
}

function expirerRevues(db, maintenant) {
  // L'attente a sa propre borne ; une prise tardive garde les 220 s du client PC
  // et sa marge de retour. Les anciennes lignes sans pris_le restent bornées.
  db.prepare(`UPDATE travaux SET statut = 'expire', fini_le = ?, bail = NULL,
    erreur = 'Revue locale expirée ; relance manuelle requise.'
    WHERE genre = 'revue-code' AND (
      (statut = 'a_faire' AND cree_le <= ?) OR
      (statut = 'en_cours' AND COALESCE(pris_le, cree_le) <= ?)
    )`).run(iso(maintenant), iso(maintenant - revueLocale.MAX_MS), iso(maintenant - revueLocale.MAX_MS));
}

function expirerGraphiques(db, maintenant) {
  db.prepare(
    `UPDATE travaux SET statut = 'expire', fini_le = ?, bail = NULL, erreur = 'PC injoignable : aucune réponse en 3 minutes'
     WHERE genre = 'graphique' AND statut IN ('a_faire', 'en_cours') AND cree_le < ?`
  ).run(iso(maintenant), iso(maintenant - GRAPHIQUE_MAX_MS));
}

// Le nom de fichier, les variables et les routes restent ceux du pont installé.
// Seuls les genres connus sont distribués : conserver les anciens avis en base n'autorise
// ni leur reprise par un ancien PC ni leur affichage après une livraison progressive.
// Un PC ne reçoit que les genres qu'il annonce ; un pont plus ancien n'annonce rien et ne
// voit donc que les notes. Une question en attente passe avant les notes.
function prendre(base, { genres = ["note"], maintenant = Date.now() } = {}) {
  const acceptes = GENRES.filter((g) => genres.includes(g));
  return avec(base, (db) => {
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("UPDATE travaux SET statut = 'abandonne', fini_le = ?, bail = NULL WHERE genre NOT IN (SELECT value FROM json_each(?)) AND statut IN ('a_faire', 'en_cours')").run(iso(maintenant), JSON.stringify(GENRES));
      db.prepare("UPDATE travaux SET statut = 'a_faire', pris_le = NULL, bail = NULL WHERE genre = 'note' AND statut = 'en_cours' AND pris_le < ?").run(iso(maintenant - PRIS_MAX_MS));
      expirerGraphiques(db, maintenant);
      expirerRevues(db, maintenant);
      reponseChat.expirer(db, maintenant);
      let t = null;
      if (acceptes.includes(reponseChat.GENRE)) t = db.prepare("SELECT * FROM travaux WHERE genre = ? AND statut = 'a_faire' ORDER BY id LIMIT 1").get(reponseChat.GENRE);
      if (!t && acceptes.includes("graphique")) t = db.prepare("SELECT * FROM travaux WHERE genre = 'graphique' AND statut = 'a_faire' ORDER BY id LIMIT 1").get();
      if (!t && acceptes.includes("revue-code")) t = db.prepare("SELECT * FROM travaux WHERE genre = 'revue-code' AND statut = 'a_faire' ORDER BY id LIMIT 1").get();
      if (!t && acceptes.includes("note")) t = db.prepare("SELECT * FROM travaux WHERE genre = 'note' AND statut = 'a_faire' AND essais < ? ORDER BY id LIMIT 1").get(ESSAIS_MAX);
      if (!t) { db.exec("COMMIT"); return null; }
      const bail = crypto.randomUUID();
      db.prepare("UPDATE travaux SET statut = 'en_cours', pris_le = ?, bail = ?, essais = essais + 1 WHERE id = ?").run(iso(maintenant), bail, t.id);
      db.exec("COMMIT");
      if (t.genre === "revue-code" || t.genre === reponseChat.GENRE) return { id: t.id, genre: t.genre, charge: json(t.charge, {}), bail };
      if (t.genre === "graphique") return { id: t.id, genre: "graphique", demande: json(t.charge, {}), bail };
      return { id: t.id, genre: 'note', note: json(t.charge, {}), bail };
    } catch (err) {
      try { db.exec("ROLLBACK"); } catch {}
      throw err;
    }
  });
}

function rendre(base, id, corps, { maintenant = Date.now() } = {}) {
  return avec(base, (db) => {
    const genre = db.prepare("SELECT genre FROM travaux WHERE id = ?").get(Number(id));
    if (genre?.genre === "revue-code") return rendreRevue(db, id, corps, maintenant);
    if (genre?.genre === reponseChat.GENRE) return rendreReponse(db, id, corps, maintenant);
    const t = db.prepare("SELECT * FROM travaux WHERE id = ?").get(Number(id));
    if (!t) throw new RefusConseiller(404, "travail inconnu");
    if (!GENRES.includes(t.genre)) return { ignore: "conseiller retiré" };
    if (t.statut !== 'en_cours') return { ignore: `travail ${t.statut}` };
    if (typeof corps?.bail !== 'string' || corps.bail !== t.bail) return { ignore: "bail expiré ou remplacé" };
    let erreur = corps?.erreur ? String(corps.erreur).slice(0, 500) : null;
    // La configuration rendue par le PC n'est qu'une proposition : le NAS la valide à la lecture.
    // Trop longue, elle est refusée entière : la couper rendrait un JSON illisible.
    let resultat = !erreur && t.genre === "graphique" ? JSON.stringify(corps?.resultat ?? null) : null;
    if (resultat && resultat.length > 20_000) {
      erreur = "résultat du PC trop volumineux (plus de 20 000 caractères)";
      resultat = null;
    }
    db.prepare("UPDATE travaux SET statut = ?, fini_le = ?, erreur = ?, resultat = ? WHERE id = ?").run(erreur ? 'echec' : 'fait', iso(maintenant), erreur, resultat, t.id);
    return { statut: erreur ? 'echec' : 'fait' };
  });
}

// Le bail et le résultat sont contrôlés sous verrou d'écriture, même entre processus.
function rendreRevue(db, id, corps, maintenant) {
  db.exec("BEGIN IMMEDIATE");
  try {
    expirerRevues(db, maintenant);
    const t = db.prepare("SELECT * FROM travaux WHERE id = ?").get(Number(id));
    if (t.statut !== 'en_cours' || typeof corps?.bail !== 'string' || corps.bail !== t.bail) throw new RefusConseiller(409, "Bail ou état de revue périmé.");
    let resultat = null;
    let erreur = corps?.erreur ? revueLocale.erreurPublique(corps.erreur) : null;
    if (!erreur) {
      try { resultat = JSON.stringify(revueLocale.resultat(corps?.resultat, json(t.charge, {}))); }
      catch { erreur = "Résultat du PC invalide : identité, couverture ou JSON refusés."; }
    }
    const statut = erreur ? 'echec' : 'fait';
    db.prepare("UPDATE travaux SET statut = ?, fini_le = ?, erreur = ?, resultat = ?, bail = NULL WHERE id = ? AND statut = 'en_cours' AND bail = ?").run(statut, iso(maintenant), erreur, resultat, t.id, corps.bail);
    db.exec("COMMIT");
    return { statut };
  } catch (err) { db.exec("ROLLBACK"); throw err; }
}

function enTransaction(db, travail) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const rendu = travail();
    db.exec("COMMIT");
    return rendu;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

/** Le travail dont ce bail tient encore, ou un refus. */
function travailTenu(db, id, bail, maintenant) {
  reponseChat.expirer(db, maintenant);
  const t = db.prepare("SELECT * FROM travaux WHERE id = ?").get(Number(id));
  return reponseChat.tient(t, bail) ? t : null;
}

function rendreReponse(db, id, corps, maintenant) {
  // Les refus se lèvent après la transaction : l'expiration ou l'échec qu'elle vient d'écrire reste.
  const refus = enTransaction(db, () => {
    const t = travailTenu(db, id, corps?.bail, maintenant);
    if (!t) return new RefusConseiller(409, "Bail expiré ou réponse déjà rendue.");
    const motif = reponseChat.ranger(db, t, corps, maintenant);
    return motif ? new RefusConseiller(400, motif) : null;
  });
  if (refus) throw refus;
  return { statut: corps.erreur ? "echec" : "fait" };
}

/** L'annonce du service Qwen du PC. Elle ne touche pas à la ligne du pont. */
function annoncerRepondant(base, annonce, maintenant = Date.now()) {
  return avec(base, (db) => {
    try { reponseChat.annoncer(db, annonce, maintenant); }
    catch (err) { if (err?.name === "ZodError") throw new RefusConseiller(400, "annonce du répondant local invalide"); throw err; }
    return { accepte: true };
  });
}

function etatRepondant(base, maintenant = Date.now()) {
  return avec(base, (db) => {
    reponseChat.expirer(db, maintenant);
    return reponseChat.etat(db, maintenant);
  });
}

/** Dépose une question pour Qwen, refusée s'il n'est plus libre : rien ne s'empile. */
function demanderReponse(base, demande, maintenant = Date.now()) {
  const charge = reponseChat.charge(demande);
  return avec(base, (db) => enTransaction(db, () => {
    reponseChat.expirer(db, maintenant);
    const { disponible, motif } = reponseChat.etat(db, maintenant);
    if (!disponible) throw new RefusConseiller(409, motif);
    reponseChat.deposer(db, charge, maintenant);
  }));
}

/** Autorise une lecture du cockpit au nom du bail en cours, et la compte. */
function autoriserLecture(base, corps, maintenant = Date.now()) {
  const demande = reponseChat.demandeLecture.safeParse(corps);
  if (!demande.success) throw new RefusConseiller(400, "lecture refusée : outil ou forme non prévus");
  const { id, bail, appel } = demande.data;
  const refus = avec(base, (db) => enTransaction(db, () => {
    const t = travailTenu(db, id, bail, maintenant);
    if (!t) return "Bail expiré : la question n'attend plus de réponse.";
    return reponseChat.compterLecture(db, t, appel) ? null : `lecture ${appel} déjà faite`;
  }));
  if (refus) throw new RefusConseiller(409, refus);
  return demande.data;
}

/**
 * Les travaux des réponses citées, par message ; `null` si la base est illisible. Le flux d'un
 * fil relit quatre fois par seconde : la base n'est ouverte en écriture que pour faire expirer.
 * @returns {Map<string, ReturnType<typeof reponseChat.vue>>|null}
 */
function lireReponses(base, messageIds, maintenant = Date.now()) {
  const relever = (db) => messageIds.flatMap((id) => {
    const t = db.prepare("SELECT * FROM travaux WHERE cle = ?").get(reponseChat.cle(id));
    return t ? [{ id, t }] : [];
  });
  let db = null;
  try {
    db = new DatabaseSync(base, { readOnly: true });
    db.exec("PRAGMA busy_timeout = 1000");
    let lus = relever(db);
    if (lus.some(({ t }) => reponseChat.enRetard(t, maintenant))) {
      lus = avec(base, (ouverte) => {
        reponseChat.expirer(ouverte, maintenant);
        return relever(ouverte);
      });
    }
    return new Map(lus.map(({ id, t }) => [id, reponseChat.vue(t)]));
  } catch {
    return null;
  } finally {
    try { db?.close(); } catch {}
  }
}

function etatRevuePc(base, maintenant = Date.now()) {
  return avec(base, db => {
    const a = db.prepare("SELECT * FROM agent WHERE cle = 'pc'").get();
    const age = a ? maintenant - Date.parse(a.vu_le) : Infinity;
    const capacite = revueLocale.capacite(json(a?.revue_code, null));
    return { capacite, pcVuLe: a?.vu_le ?? null, disponible: age >= -10000 && age <= 120000 && capacite?.available === true };
  });
}

function demanderRevue(base, charge, maintenant = Date.now()) {
  revueLocale.charge(charge);
  return avec(base, db => {
    db.exec("BEGIN IMMEDIATE");
    try {
      expirerRevues(db, maintenant);
      const cle = 'revue-code:' + crypto.createHash('sha256').update(JSON.stringify(charge)).digest('hex');
      const avant = db.prepare("SELECT * FROM travaux WHERE cle = ?").get(cle);
      if (avant && ['a_faire', 'en_cours', 'fait'].includes(avant.statut)) { db.exec("COMMIT"); return { id: avant.id, statut: avant.statut }; }
      // Conserver l'historique d'échec ; une relance explicite possède un nouvel ID.
      if (avant) db.prepare("UPDATE travaux SET cle = cle || ':' || id WHERE id = ?").run(avant.id);
      const r = db.prepare("INSERT INTO travaux (cle, genre, dossier, empreinte, charge, cree_le) VALUES (?, 'revue-code', ?, ?, ?, ?)").run(cle, charge.depot, charge.head_sha, JSON.stringify(charge), iso(maintenant));
      db.exec("COMMIT");
      return { id: Number(r.lastInsertRowid), statut: 'a_faire' };
    } catch (err) { db.exec("ROLLBACK"); throw err; }
  });
}

function lireRevue(base, id, maintenant = Date.now()) {
  return avec(base, db => {
    expirerRevues(db, maintenant);
    const t = db.prepare("SELECT * FROM travaux WHERE id = ? AND genre = 'revue-code'").get(Number(id));
    if (!t) return null;
    return { id: t.id, statut: t.statut, charge: json(t.charge, {}), creeLe: t.cree_le, finiLe: t.fini_le, erreur: t.erreur, resultat: json(t.resultat, null) };
  });
}

/** Une question de la page Analyse : un travail « graphique » pour le PC. Rend son identifiant. */
function demanderGraphique(base, { question, contexte }, maintenant = Date.now()) {
  return avec(base, (db) => {
    const uid = crypto.randomUUID();
    const r = db.prepare(
      `INSERT INTO travaux (cle, genre, dossier, empreinte, charge, cree_le) VALUES (?, 'graphique', 'analytics', ?, ?, ?)`
    ).run(`graphique:${uid}`, uid, JSON.stringify({ question, contexte }), iso(maintenant));
    return Number(r.lastInsertRowid);
  });
}

/** L'état d'une question, avec la configuration brute du PC une fois rendue. */
function lireGraphique(base, id, maintenant = Date.now()) {
  return avec(base, (db) => {
    expirerGraphiques(db, maintenant);
    const t = db.prepare("SELECT * FROM travaux WHERE id = ? AND genre = 'graphique'").get(Number(id));
    if (!t) return null;
    const pc = db.prepare("SELECT vu_le FROM agent WHERE cle = 'pc'").get();
    return {
      id: t.id, statut: t.statut, question: json(t.charge, {}).question ?? "", creeLe: t.cree_le, finiLe: t.fini_le,
      erreur: t.erreur, resultat: t.resultat ? json(t.resultat, null) : null, pcVuLe: pc?.vu_le ?? null,
    };
  });
}

// L'écran conserve l'état de l'archivage sans exposer les avis historiques.
function etatNotes(base, etat) {
  return avec(base, (db) => ({
    ...etat,
    dossiers: etat.dossiers.map((d) => ({
      ...d,
      actions: d.actions.map(({ conseil: _avis, ...action }) => action),
      note_vault: db.prepare("SELECT statut FROM travaux WHERE cle = ? AND genre = 'note'").get(`note:${d.dossier}:${d.empreinte}`)?.statut ?? null,
    })),
  }));
}

function ligneDecision(action) {
  const quoi = [action.type, action.cible].filter(Boolean).join(", ");
  const verdict = action.decision === "approuve" ? "approuvée" : "refusée";
  const note = action.note ? ` Note : ${action.note.replace(/\s+/g, " ")}` : "";
  return `- **Décision** : ${action.id} (${quoi}) ${verdict} par ${action.decision_par || "inconnu"}.${note}`;
}

/**
 * L'entrée du vault pour un dossier tranché, au format de `_context/memory/_PROTOCOLE.md`,
 * encadrée par des marqueurs : l'agent du PC remplace l'entrée si elle existe déjà (une note
 * ajoutée après coup), sinon il l'ajoute en fin de fichier.
 */
// L'agent du PC n'écrit qu'une note au nom simple (lettres, chiffres, - et _) et à
// l'empreinte hexadécimale (bin/conseiller-pc.js, `noteValide`). Un dossier de run s'appelle
// `run:<id>`, et une rallonge de budget a pour empreinte `budget-1` : la note du 2026-10-05
// a été refusée pour ça. Les deux sont ramenés ici à la forme attendue.
const nomDeNote = (dossier) => String(dossier).replace(/[^a-z0-9_-]/gi, "-").slice(0, 80);
const empreinteDeNote = (empreinte) =>
  /^[0-9a-f]{16,}$/i.test(String(empreinte)) ? String(empreinte) : crypto.createHash("sha256").update(String(empreinte)).digest("hex");

function entreeVault(source, _anciensAvis, maintenant) {
  const dossier = { ...source, dossier: nomDeNote(source.dossier), empreinte: empreinteDeNote(source.empreinte) };
  const jour = iso(maintenant).slice(0, 10);
  const marqueur = `dossier:${dossier.dossier}:${String(dossier.empreinte).slice(0, 16)}`;
  const lignes = [
    `<!-- ${marqueur} -->`,
    `## ${jour} : dossier ${dossier.dossier} tranché`,
    `**Source** : cockpit, approbations des pipelines${dossier.appliquer_avec ? ` (${dossier.appliquer_avec})` : ""}`,
    `**Projet** : [[PROJECTS#business-pipelines]]`,
    ...(source.source === "run" ? [`**Run** : ${source.projet ?? "?"}, nœud ${source.nodeId ?? "?"}, run ${source.runId ?? "?"}`] : []),
    "",
    ...dossier.actions.map(ligneDecision),
    `<!-- /${marqueur} -->`,
  ];
  return {
    dossier: dossier.dossier,
    empreinte: dossier.empreinte,
    jour,
    chemin: `_context/projects/business-pipelines/decisions/${jour.slice(0, 7)}.md`,
    titre: `Décisions des pipelines, ${jour.slice(0, 7)}`,
    marqueur,
    entree: lignes.join("\n"),
  };
}

/**
 * Met en file la note du vault d'un dossier qui vient d'être tranché. Une nouvelle décision
 * sur le même plan (une note ajoutée) remplace la note encore en attente.
 */
function noter(base, dossier, maintenant = Date.now()) {
  if (!dossier || !dossier.tranche) return null;
  return avec(base, (db) => {
    const charge = JSON.stringify(entreeVault(dossier, [], maintenant));
    db.prepare(
      `INSERT INTO travaux (cle, genre, dossier, empreinte, charge, cree_le) VALUES (?, 'note', ?, ?, ?, ?)
       ON CONFLICT(cle) DO UPDATE SET charge = excluded.charge, statut = 'a_faire', essais = 0, pris_le = NULL, bail = NULL, fini_le = NULL, erreur = NULL`
    ).run(`note:${dossier.dossier}:${dossier.empreinte}`, dossier.dossier, dossier.empreinte, charge, iso(maintenant));
    return JSON.parse(charge);
  });
}

module.exports = { RefusConseiller, erreurConfiguration, jetonValide, battement,
  inventaireVault, recevoirVault, chercherVault, lireVault, vaultPourChat,
  prendre, rendre, annoncerRepondant, etatRepondant, demanderReponse, autoriserLecture, lireReponses, etatRevuePc, demanderRevue, lireRevue, etatNotes, noter, entreeVault, demanderGraphique, lireGraphique, GENRES };
