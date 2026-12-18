// Instantané des tâches du vault « Agentic OS » sur le NAS (module B, docs/SPEC-planning-vault.md).
//
// Le PC relaie ce que le plugin Obsidian voit changer ; le NAS ne lit jamais le vault. Il garde
// la dernière version reçue de chaque note taguée et la file des écritures que le cockpit veut
// faire dans le frontmatter. Une écriture porte l'empreinte de la note sur laquelle elle a été
// décidée : le PC ne l'applique que si le fichier n'a pas bougé depuis, jamais de force.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");

class RefusTache extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS taches_vault (
  id             TEXT PRIMARY KEY,
  chemin         TEXT NOT NULL UNIQUE,
  empreinte      TEXT NOT NULL,
  id_dans_note   INTEGER NOT NULL,
  champs         TEXT NOT NULL,
  titre          TEXT NOT NULL,
  objectif       TEXT NOT NULL,
  cockpit_ecrit  TEXT NOT NULL DEFAULT '{}',
  hors_cockpit   INTEGER NOT NULL DEFAULT 0,
  recu_le        TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS taches_ecritures (
  seq                 INTEGER PRIMARY KEY AUTOINCREMENT,
  id                  TEXT NOT NULL,
  empreinte_attendue  TEXT NOT NULL,
  champs              TEXT NOT NULL,
  etat                TEXT NOT NULL DEFAULT 'attente',
  cree_le             TEXT NOT NULL,
  rendu_le            TEXT,
  remise_le           TEXT
);
CREATE TABLE IF NOT EXISTS taches_controles (
  seq                 INTEGER PRIMARY KEY AUTOINCREMENT,
  chemin              TEXT NOT NULL,
  empreinte_attendue  TEXT NOT NULL,
  etat                TEXT NOT NULL DEFAULT 'attente',
  cree_le             TEXT NOT NULL,
  rendu_le            TEXT
);
CREATE TABLE IF NOT EXISTS taches_meta (
  cle     TEXT PRIMARY KEY,
  valeur  TEXT NOT NULL
);
`;

const TAG = "cockpit/tache";
const STATUTS = ["a-faire", "en-cours", "fait"];
const PHASES = ["developpement", "fusion-attendue", "recette-attendue", "bloque"];
const ID = /^T-\d{4,6}$/;
const RUN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;
const EMPREINTE = /^[0-9a-f]{64}$/;
// Les champs que le cockpit tient à jour : une valeur différente de sa dernière écriture vient
// d'une main humaine, affichée et signalée, jamais écrasée en silence.
const CHAMPS_COCKPIT = ["statut", "phase", "run", "pr"];
const CHAMPS_ECRITS = new Set(["id", "priorite", ...CHAMPS_COCKPIT]);
const TAILLE_OBJECTIF = 60_000;

function avec(base, travail) {
  let db = null;
  try {
    fs.mkdirSync(path.dirname(path.resolve(base)), { recursive: true });
    db = new DatabaseSync(base);
    db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;");
    db.exec(SCHEMA);
    // Base créée avant la colonne remise_le : on l'ajoute, sans toucher aux lignes.
    if (!db.prepare("PRAGMA table_info(taches_ecritures)").all().some((c) => c.name === "remise_le")) {
      db.exec("ALTER TABLE taches_ecritures ADD COLUMN remise_le TEXT");
    }
    return travail(db);
  } finally {
    if (db) {
      try {
        db.close();
      } catch {}
    }
  }
}

function transaction(db, travail) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const resultat = travail();
    db.exec("COMMIT");
    return resultat;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

const iso = (ms) => new Date(ms).toISOString();
const lireJson = (v, defaut) => {
  try {
    return JSON.parse(v);
  } catch {
    return defaut;
  }
};

// ---------- forme d'une note ----------

/** Tags du frontmatter, avec ou sans « # », en liste ou en texte séparé par des virgules. */
function tags(frontmatter) {
  const brut = frontmatter && (frontmatter.tags ?? frontmatter.tag);
  const liste = Array.isArray(brut) ? brut : typeof brut === "string" ? brut.split(/[,\s]+/) : [];
  return liste.filter((t) => typeof t === "string").map((t) => t.trim().replace(/^#/, "")).filter(Boolean);
}

const estTache = (frontmatter) => tags(frontmatter).includes(TAG);

function cheminValide(chemin) {
  if (typeof chemin !== "string" || !chemin.endsWith(".md") || chemin.length > 400) return false;
  if (chemin.startsWith("/") || chemin.includes("\\") || chemin.includes("\0")) return false;
  return !chemin.split("/").some((morceau) => morceau === "" || morceau === "." || morceau === "..");
}

const texteCourt = (v, max) => (typeof v === "string" || typeof v === "number" ? String(v).trim().slice(0, max) : null);
const entier = (v) => {
  const n = typeof v === "string" && /^-?\d+$/.test(v.trim()) ? Number(v) : v;
  return Number.isSafeInteger(n) ? n : null;
};
const liste = (v, max, longueur) =>
  (Array.isArray(v) ? v : v == null || v === "" ? [] : [v])
    .map((x) => texteCourt(x, longueur))
    .filter(Boolean)
    .slice(0, max);

/**
 * Les champs utiles d'un frontmatter. Une valeur hors contrat n'est pas inventée : elle reste
 * nulle et sa présence est signalée dans `anomalies`, pour que le Planning la montre.
 */
function champsDe(frontmatter) {
  const fm = frontmatter || {};
  const anomalies = [];
  const id = fm.id == null || fm.id === "" ? null : String(fm.id).trim();
  if (id !== null && !ID.test(id)) anomalies.push(`id invalide : ${String(fm.id).slice(0, 40)}`);
  const statut = fm.statut == null || fm.statut === "" ? "a-faire" : String(fm.statut).trim();
  if (!STATUTS.includes(statut)) anomalies.push(`statut inconnu : ${statut.slice(0, 40)}`);
  const phase = fm.phase == null || fm.phase === "" ? null : String(fm.phase).trim();
  if (phase !== null && !PHASES.includes(phase)) anomalies.push(`phase inconnue : ${phase.slice(0, 40)}`);
  const priorite = fm.priorite == null || fm.priorite === "" ? null : entier(fm.priorite);
  if (fm.priorite != null && fm.priorite !== "" && priorite === null) anomalies.push("priorite non entière");
  const run = fm.run == null || fm.run === "" ? null : String(fm.run).trim();
  if (run !== null && !RUN.test(run)) anomalies.push("run invalide");
  const pr = fm.pr == null || fm.pr === "" ? null : entier(fm.pr);
  if (fm.pr != null && fm.pr !== "" && (pr === null || pr <= 0)) anomalies.push("pr invalide");
  const depend = liste(fm.depend, 50, 20);
  if (depend.some((d) => !ID.test(d))) anomalies.push("depend contient un id invalide");
  return {
    champs: {
      id: id !== null && ID.test(id) ? id : null,
      projet: texteCourt(fm.projet, 80),
      priorite,
      depend: depend.filter((d) => ID.test(d)),
      fichiers: liste(fm.fichiers, 100, 300),
      criteres: liste(fm.criteres, 30, 500),
      recette: fm.recette === false || fm.recette === "false" ? false : true,
      statut: STATUTS.includes(statut) ? statut : null,
      phase: phase !== null && PHASES.includes(phase) ? phase : null,
      run: run !== null && RUN.test(run) ? run : null,
      pr: pr !== null && pr > 0 ? pr : null,
    },
    anomalies,
  };
}

/** Valide une note relayée par le PC. Lève RefusTache(400) si elle est hors contrat. */
function noteValide(brute) {
  const n = brute || {};
  if (!cheminValide(n.chemin)) throw new RefusTache(400, "chemin de note invalide");
  if (n.ancienChemin != null && !cheminValide(n.ancienChemin)) throw new RefusTache(400, "ancien chemin invalide");
  if (typeof n.empreinte !== "string" || !EMPREINTE.test(n.empreinte)) throw new RefusTache(400, "empreinte sha256 attendue");
  if (!n.frontmatter || typeof n.frontmatter !== "object" || Array.isArray(n.frontmatter)) throw new RefusTache(400, "frontmatter attendu");
  if (!estTache(n.frontmatter)) throw new RefusTache(400, `note sans le tag ${TAG}`);
  if (typeof n.titre !== "string" || typeof n.objectif !== "string") throw new RefusTache(400, "titre et objectif attendus");
  const { champs, anomalies } = champsDe(n.frontmatter);
  return {
    chemin: n.chemin,
    ancienChemin: n.ancienChemin || null,
    empreinte: n.empreinte,
    champs,
    anomalies,
    titre: n.titre.trim().slice(0, 200) || path.posix.basename(n.chemin, ".md"),
    objectif: n.objectif.slice(0, TAILLE_OBJECTIF),
  };
}

// ---------- l'instantané ----------

const parId = (db, id) => db.prepare("SELECT * FROM taches_vault WHERE id = ?").get(id);
const parChemin = (db, chemin) => db.prepare("SELECT * FROM taches_vault WHERE chemin = ?").get(chemin);

function nouvelId(db) {
  const meta = db.prepare("SELECT valeur FROM taches_meta WHERE cle = 'dernier_id'").get();
  let dernier = meta ? Number(meta.valeur) : 0;
  for (const { id } of db.prepare("SELECT id FROM taches_vault").all()) dernier = Math.max(dernier, Number(id.slice(2)));
  const suivant = dernier + 1;
  db.prepare("INSERT INTO taches_meta (cle, valeur) VALUES ('dernier_id', ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur").run(String(suivant));
  return `T-${String(suivant).padStart(4, "0")}`;
}

function annulerEcritures(db, id, maintenant) {
  db.prepare("UPDATE taches_ecritures SET etat = 'annulee', rendu_le = ? WHERE id = ? AND etat = 'attente'").run(iso(maintenant), id);
}

/**
 * Met une écriture en file, ou la fusionne avec celle qui attend déjà pour la même note :
 * deux écritures sur la même empreinte se gêneraient, la seconde verrait toujours un conflit.
 */
function enfiler(db, id, champs, maintenant) {
  const ligne = parId(db, id);
  if (!ligne) throw new RefusTache(404, `tâche ${id} absente de l'instantané`);
  const enAttente = db.prepare("SELECT * FROM taches_ecritures WHERE id = ? AND etat = 'attente' ORDER BY seq DESC LIMIT 1").get(id);
  if (enAttente && enAttente.empreinte_attendue === ligne.empreinte) {
    // Déjà remise au PC, elle s'applique peut-être en ce moment : y ajouter des champs les
    // ferait compter comme écrits sans l'être. La demande attend derrière elle ; le retour
    // « ok » du PC la rebase sur la version qu'il vient d'écrire.
    if (enAttente.remise_le) {
      const r = db
        .prepare("INSERT INTO taches_ecritures (id, empreinte_attendue, champs, cree_le) VALUES (?, ?, ?, ?)")
        .run(id, ligne.empreinte, JSON.stringify(champs), iso(maintenant));
      return Number(r.lastInsertRowid);
    }
    const fusion = { ...lireJson(enAttente.champs, {}), ...champs };
    db.prepare("UPDATE taches_ecritures SET champs = ? WHERE seq = ?").run(JSON.stringify(fusion), enAttente.seq);
    return enAttente.seq;
  }
  annulerEcritures(db, id, maintenant);
  const r = db
    .prepare("INSERT INTO taches_ecritures (id, empreinte_attendue, champs, cree_le) VALUES (?, ?, ?, ?)")
    .run(id, ligne.empreinte, JSON.stringify(champs), iso(maintenant));
  return Number(r.lastInsertRowid);
}

function horsCockpit(champs, cockpitEcrit) {
  return CHAMPS_COCKPIT.some((cle) => cle in cockpitEcrit && (champs[cle] ?? null) !== (cockpitEcrit[cle] ?? null));
}

/** Enregistre une note dans une transaction déjà ouverte. Rend l'id de la tâche. */
function enregistrer(db, note, maintenant) {
  const idNote = note.champs.id;
  let ligne = null;
  if (idNote) {
    ligne = parId(db, idNote);
    if (ligne && ligne.chemin !== note.chemin && ligne.chemin !== note.ancienChemin) {
      throw new RefusTache(409, `id ${idNote} déjà porté par ${ligne.chemin}`);
    }
    // Ce chemin portait un autre id (id attribué mais pas encore écrit, ou changé à la main) :
    // l'ancienne ligne disparaît, la note n'a qu'une identité.
    const autre = parChemin(db, note.chemin);
    if (autre && autre.id !== idNote) {
      annulerEcritures(db, autre.id, maintenant);
      db.prepare("DELETE FROM taches_vault WHERE id = ?").run(autre.id);
    }
  } else {
    ligne = parChemin(db, note.chemin) || (note.ancienChemin ? parChemin(db, note.ancienChemin) : null);
  }
  const id = idNote || (ligne ? ligne.id : nouvelId(db));
  const cockpitEcrit = ligne ? lireJson(ligne.cockpit_ecrit, {}) : {};
  const champs = { ...note.champs, id, anomalies: note.anomalies };
  db.prepare(
    `INSERT INTO taches_vault (id, chemin, empreinte, id_dans_note, champs, titre, objectif, cockpit_ecrit, hors_cockpit, recu_le)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET chemin = excluded.chemin, empreinte = excluded.empreinte,
       id_dans_note = excluded.id_dans_note, champs = excluded.champs, titre = excluded.titre,
       objectif = excluded.objectif, hors_cockpit = excluded.hors_cockpit, recu_le = excluded.recu_le`
  ).run(id, note.chemin, note.empreinte, idNote ? 1 : 0, JSON.stringify(champs), note.titre, note.objectif,
    JSON.stringify(cockpitEcrit), horsCockpit(note.champs, cockpitEcrit) ? 1 : 0, iso(maintenant));
  // L'id manque dans la note : le cockpit l'y pose, une seule fois, sur cette version exacte.
  if (!idNote) enfiler(db, id, { id }, maintenant);
  return id;
}

function recevoirNote(base, brute, maintenant = Date.now()) {
  const note = noteValide(brute);
  return avec(base, (db) => transaction(db, () => ({ id: enregistrer(db, note, maintenant) })));
}

function retirerNote(base, chemin, maintenant = Date.now()) {
  if (!cheminValide(chemin)) throw new RefusTache(400, "chemin de note invalide");
  return avec(base, (db) =>
    transaction(db, () => {
      const ligne = parChemin(db, chemin);
      if (!ligne) return { retiree: null };
      annulerEcritures(db, ligne.id, maintenant);
      db.prepare("DELETE FROM taches_vault WHERE id = ?").run(ligne.id);
      return { retiree: ligne.id };
    })
  );
}

/**
 * Remplace l'instantané par l'inventaire complet envoyé au chargement d'Obsidian. Tout ou rien :
 * une note refusée annule l'inventaire, sinon une tâche valide disparaîtrait du Planning.
 */
function remplacerInventaire(base, notes, maintenant = Date.now()) {
  if (!Array.isArray(notes) || notes.length > 5000) throw new RefusTache(400, "liste de notes attendue (5000 au plus)");
  const valides = notes.map((n, i) => {
    try {
      return noteValide(n);
    } catch (err) {
      throw new RefusTache(err.code || 400, `note ${i + 1} : ${err.message}`);
    }
  });
  const chemins = new Set();
  for (const note of valides) {
    if (chemins.has(note.chemin)) throw new RefusTache(400, `chemin en double : ${note.chemin}`);
    chemins.add(note.chemin);
  }
  return avec(base, (db) =>
    transaction(db, () => {
      const avant = db.prepare("SELECT id, chemin FROM taches_vault").all();
      for (const ligne of avant) {
        if (!chemins.has(ligne.chemin)) {
          annulerEcritures(db, ligne.id, maintenant);
          db.prepare("DELETE FROM taches_vault WHERE id = ?").run(ligne.id);
        }
      }
      // Les notes qui portent déjà leur id passent d'abord : une note sans id ne doit pas
      // prendre le numéro d'une autre qui l'a, plus loin dans la liste.
      const ordre = [...valides].sort((a, b) => Number(!a.champs.id) - Number(!b.champs.id));
      const ids = ordre.map((note) => enregistrer(db, note, maintenant));
      return { taches: ids.length, retirees: avant.filter((l) => !chemins.has(l.chemin)).length };
    })
  );
}

/**
 * L'empreinte de ce qui définit le run : projet, objectif, critères, fichiers et dépendances.
 * Elle ne bouge pas quand le cockpit écrit statut ou phase dans la note, contrairement à
 * l'empreinte du fichier ; le runner la compare au départ de la commande.
 */
function empreinteMission(t) {
  const contenu = { projet: t.projet ?? null, objectif: t.objectif, criteres: t.criteres || [], fichiers: t.fichiers || [], depend: t.depend || [] };
  return crypto.createHash("sha256").update(JSON.stringify(contenu)).digest("hex");
}

function versTache(ligne, enAttente, prioritesDemandees = new Map()) {
  const champs = lireJson(ligne.champs, {});
  // Une priorité demandée par le Planning et pas encore écrite dans la note passe avant celle
  // de la note : sinon la liste reviendrait à l'ancien ordre jusqu'au passage de l'agent PC.
  const demandee = prioritesDemandees.get(ligne.id);
  return {
    empreinteMission: empreinteMission({ ...champs, objectif: ligne.objectif }),
    cockpitEcrit: lireJson(ligne.cockpit_ecrit, {}),
    ...champs,
    ...(demandee !== undefined ? { priorite: demandee } : {}),
    id: ligne.id,
    chemin: ligne.chemin,
    empreinte: ligne.empreinte,
    idDansNote: ligne.id_dans_note === 1,
    titre: ligne.titre,
    objectif: ligne.objectif,
    horsCockpit: ligne.hors_cockpit === 1,
    ecritureEnAttente: enAttente.has(ligne.id),
    recuLe: ligne.recu_le,
  };
}

/** Les tâches qui ont une écriture en attente, et la dernière priorité demandée de chacune. */
function attentes(db, id = null) {
  const lignes = id
    ? db.prepare("SELECT id, champs FROM taches_ecritures WHERE etat = 'attente' AND id = ? ORDER BY seq").all(id)
    : db.prepare("SELECT id, champs FROM taches_ecritures WHERE etat = 'attente' ORDER BY seq").all();
  const enAttente = new Set();
  const priorites = new Map();
  for (const l of lignes) {
    enAttente.add(l.id);
    const champs = lireJson(l.champs, {});
    if (Object.prototype.hasOwnProperty.call(champs, "priorite")) priorites.set(l.id, champs.priorite);
  }
  return { enAttente, priorites };
}

/** Les tâches triées par priorité (sans priorité en dernier), puis par id. */
function lister(base) {
  return avec(base, (db) => {
    const { enAttente, priorites } = attentes(db);
    return db
      .prepare("SELECT * FROM taches_vault")
      .all()
      .map((l) => versTache(l, enAttente, priorites))
      .sort((a, b) => (a.priorite ?? Infinity) - (b.priorite ?? Infinity) || a.id.localeCompare(b.id));
  });
}

function tache(base, id) {
  return avec(base, (db) => {
    const ligne = parId(db, id);
    if (!ligne) return null;
    const { enAttente, priorites } = attentes(db, id);
    return versTache(ligne, enAttente, priorites);
  });
}

// ---------- les contrôles au lancement ----------

// Au lancement, l'agent PC relit la note sur le disque, sans passer par Obsidian : une note
// modifiée hors d'Obsidian (OneDrive depuis le téléphone, un agent) n'a pas d'événement.
function demanderControle(base, { chemin, empreinte }, maintenant = Date.now()) {
  if (!cheminValide(chemin) || !EMPREINTE.test(String(empreinte))) throw new RefusTache(400, "contrôle invalide");
  return avec(base, (db) => {
    // Un contrôle resté sans réponse plus d'une minute est abandonné : l'agent était absent.
    db.prepare("UPDATE taches_controles SET etat = 'expire', rendu_le = ? WHERE etat = 'attente' AND cree_le < ?").run(iso(maintenant), iso(maintenant - 60_000));
    const r = db.prepare("INSERT INTO taches_controles (chemin, empreinte_attendue, cree_le) VALUES (?, ?, ?)").run(chemin, empreinte, iso(maintenant));
    return Number(r.lastInsertRowid);
  });
}

function controlesEnAttente(base) {
  return avec(base, (db) => db.prepare("SELECT seq, chemin, empreinte_attendue FROM taches_controles WHERE etat = 'attente' ORDER BY seq LIMIT 20").all()
    .map((c) => ({ seq: c.seq, chemin: c.chemin, empreinteAttendue: c.empreinte_attendue })));
}

const RESULTATS_CONTROLE = ["ok", "differente", "absente"];

function rendreControle(base, seq, resultat, maintenant = Date.now()) {
  if (!Number.isSafeInteger(seq) || seq <= 0) throw new RefusTache(400, "numéro de contrôle invalide");
  if (!RESULTATS_CONTROLE.includes(resultat)) throw new RefusTache(400, "résultat attendu : ok, differente ou absente");
  return avec(base, (db) => {
    const c = db.prepare("SELECT etat FROM taches_controles WHERE seq = ?").get(seq);
    if (!c) throw new RefusTache(404, "contrôle inconnu");
    if (c.etat !== "attente") return { seq, etat: c.etat };
    db.prepare("UPDATE taches_controles SET etat = ?, rendu_le = ? WHERE seq = ?").run(resultat, iso(maintenant), seq);
    return { seq, etat: resultat };
  });
}

function etatControle(base, seq) {
  return avec(base, (db) => db.prepare("SELECT etat FROM taches_controles WHERE seq = ?").get(seq)?.etat ?? null);
}

function abandonnerControle(base, seq, maintenant = Date.now()) {
  return avec(base, (db) => db.prepare("UPDATE taches_controles SET etat = 'expire', rendu_le = ? WHERE seq = ? AND etat = 'attente'").run(iso(maintenant), seq));
}

// ---------- les écritures ----------

function champsEcritureValides(champs) {
  if (!champs || typeof champs !== "object" || Array.isArray(champs)) throw new RefusTache(400, "champs attendus");
  const cles = Object.keys(champs);
  if (!cles.length) throw new RefusTache(400, "aucun champ à écrire");
  for (const cle of cles) {
    if (!CHAMPS_ECRITS.has(cle)) throw new RefusTache(400, `champ non écrit par le cockpit : ${cle}`);
    const v = champs[cle];
    const ok =
      cle === "id" ? typeof v === "string" && ID.test(v)
        : cle === "statut" ? STATUTS.includes(v)
          : cle === "phase" ? v === null || PHASES.includes(v)
            : cle === "run" ? v === null || (typeof v === "string" && RUN.test(v))
              : cle === "pr" ? v === null || (Number.isSafeInteger(v) && v > 0)
                : Number.isSafeInteger(v) && v >= 0 && v <= 1_000_000;
    if (!ok) throw new RefusTache(400, `valeur invalide pour ${cle}`);
  }
  return champs;
}

/** Demande une écriture de champs du cockpit dans une note (utilisé par le Planning, module C). */
function demanderEcriture(base, id, champs, maintenant = Date.now()) {
  champsEcritureValides(champs);
  if ("id" in champs) throw new RefusTache(400, "l'id n'est posé qu'à la première lecture");
  return avec(base, (db) => transaction(db, () => ({ seq: enfiler(db, id, champs, maintenant) })));
}

/** Plusieurs écritures d'un coup, tout ou rien (réordonnancement du Planning). */
function demanderEcritures(base, demandes, maintenant = Date.now()) {
  for (const { champs } of demandes) {
    champsEcritureValides(champs);
    if ("id" in champs) throw new RefusTache(400, "l'id n'est posé qu'à la première lecture");
  }
  return avec(base, (db) => transaction(db, () => demandes.map(({ id, champs }) => ({ id, seq: enfiler(db, id, champs, maintenant) }))));
}

/**
 * Les écritures à remettre au PC : la plus ancienne en attente de chaque tâche, jamais deux
 * pour la même note, puisque la seconde dépend de la version écrite par la première.
 * Chacune est marquée remise : plus aucun champ n'y sera fusionné.
 */
function ecrituresEnAttente(base, maintenant = Date.now()) {
  return avec(base, (db) =>
    transaction(db, () => {
      const lignes = db
        .prepare(
          `SELECT e.seq, e.id, e.empreinte_attendue, e.champs, t.chemin FROM taches_ecritures e
           JOIN taches_vault t ON t.id = e.id
           WHERE e.etat = 'attente' AND e.seq = (SELECT MIN(seq) FROM taches_ecritures WHERE id = e.id AND etat = 'attente')
           ORDER BY e.seq LIMIT 50`
        )
        .all();
      const marquer = db.prepare("UPDATE taches_ecritures SET remise_le = ? WHERE seq = ? AND remise_le IS NULL");
      for (const e of lignes) marquer.run(iso(maintenant), e.seq);
      return lignes.map((e) => ({ seq: e.seq, id: e.id, chemin: e.chemin, empreinteAttendue: e.empreinte_attendue, champs: lireJson(e.champs, {}) }));
    })
  );
}

function nombreEcritures(base) {
  return avec(base, (db) => db.prepare("SELECT COUNT(*) AS n FROM taches_ecritures WHERE etat = 'attente'").get().n);
}

const RESULTATS = ["ok", "conflit", "absente"];

/**
 * Le PC rend une écriture. `ok` retient les valeurs écrites, pour reconnaître ensuite une
 * modification humaine des champs du cockpit. `conflit` et `absente` ne relancent rien : le
 * cockpit recalcule à partir de la prochaine version reçue de la note.
 */
function rendreEcriture(base, seq, resultat, maintenant = Date.now(), empreinteEcrite = null) {
  if (!Number.isSafeInteger(seq) || seq <= 0) throw new RefusTache(400, "numéro d'écriture invalide");
  if (!RESULTATS.includes(resultat)) throw new RefusTache(400, "résultat attendu : ok, conflit ou absente");
  if (empreinteEcrite != null && (resultat !== "ok" || !EMPREINTE.test(String(empreinteEcrite)))) {
    throw new RefusTache(400, "empreinte écrite : sha256, et seulement avec ok");
  }
  return avec(base, (db) =>
    transaction(db, () => {
      const e = db.prepare("SELECT * FROM taches_ecritures WHERE seq = ?").get(seq);
      if (!e) throw new RefusTache(404, "écriture inconnue");
      if (e.etat !== "attente") return { seq, etat: e.etat };
      db.prepare("UPDATE taches_ecritures SET etat = ?, rendu_le = ? WHERE seq = ?").run(resultat, iso(maintenant), seq);
      const ligne = parId(db, e.id);
      if (resultat === "ok" && ligne) {
        const champs = lireJson(e.champs, {});
        const ecrit = lireJson(ligne.cockpit_ecrit, {});
        for (const cle of CHAMPS_COCKPIT) if (cle in champs) ecrit[cle] = champs[cle];
        db.prepare("UPDATE taches_vault SET cockpit_ecrit = ? WHERE id = ?").run(JSON.stringify(ecrit), e.id);
        // La version écrite par le PC devient la base des écritures qui attendaient derrière.
        if (empreinteEcrite && ligne.empreinte === e.empreinte_attendue) {
          db.prepare("UPDATE taches_ecritures SET empreinte_attendue = ? WHERE id = ? AND etat = 'attente' AND empreinte_attendue = ?")
            .run(empreinteEcrite, e.id, e.empreinte_attendue);
          db.prepare("UPDATE taches_vault SET empreinte = ? WHERE id = ?").run(empreinteEcrite, e.id);
        }
      }
      return { seq, etat: resultat };
    })
  );
}

module.exports = {
  RefusTache, TAG, STATUTS, PHASES, tags, estTache, cheminValide, champsDe, noteValide,
  recevoirNote, retirerNote, remplacerInventaire, lister, tache, empreinteMission, demanderEcriture, demanderEcritures, ecrituresEnAttente,
  demanderControle, controlesEnAttente, rendreControle, etatControle, abandonnerControle,
  nombreEcritures, rendreEcriture, champsEcritureValides,
};
