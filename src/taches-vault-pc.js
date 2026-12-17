// Agent PC des tâches du vault (module B, docs/SPEC-planning-vault.md).
//
// Le plugin Obsidian `cockpit-taches` prévient l'agent quand une note taguée change ; l'agent
// relit le fichier sur le disque, vérifie que son empreinte est celle que le plugin a vue, puis
// relaie au NAS. Le plugin n'a ni jeton ni adresse du NAS : le vault est dans OneDrive. Et une
// requête forgée sur le port local ne fait pas entrer une tâche qui n'existe pas sur le disque.
//
// Les écritures du cockpit (champs du frontmatter) passent par ici aussi : appliquées seulement
// si le fichier est encore celui sur lequel le cockpit a décidé, par fichier temporaire et
// renommage, sans jamais toucher au corps de la note.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const TAG = "cockpit/tache";
const LOCALES = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
// Obsidian (Electron) envoie cette origine quand il en envoie une ; un navigateur, la sienne.
const ORIGINES = new Set(["app://obsidian.md"]);
const CORPS_MAX = 4_000_000;

class Ecart extends Error {}

/** Empreinte d'une note : sha256 du texte UTF-8, sans BOM, comme le calcule le plugin. */
// Événements relayés par requête du plugin ; le plugin n'en envoie pas plus à la fois.
const LOT_MAX = 500;

function empreinteTexte(texte) {
  return crypto.createHash("sha256").update(String(texte).replace(/^﻿/, ""), "utf8").digest("hex");
}

const FRONTMATTER = /^﻿?---\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/;

function decouper(texte) {
  const m = FRONTMATTER.exec(texte);
  if (!m) return { frontmatter: null, corps: texte.replace(/^﻿/, "") };
  return { frontmatter: m[1], corps: texte.slice(m[0].length) };
}

/**
 * Titre et objectif d'une note : un premier titre `# …` donne le titre, le reste du corps est
 * l'objectif du run, mot pour mot (espaces de début et de fin retirés).
 */
function titreEtObjectif(texte, chemin) {
  const { corps } = decouper(texte);
  const m = /^\s*#[ \t]+(.+?)[ \t]*(?:\r?\n|$)/.exec(corps);
  if (m) return { titre: m[1].trim(), objectif: corps.slice(m[0].length).trim() };
  return { titre: path.posix.basename(chemin, ".md"), objectif: corps.trim() };
}

function cheminRelatifValide(chemin) {
  if (typeof chemin !== "string" || !chemin.endsWith(".md") || chemin.length > 400) return false;
  if (chemin.startsWith("/") || chemin.includes("\\") || chemin.includes("\0")) return false;
  return !chemin.split("/").some((m) => m === "" || m === "." || m === "..");
}

function horsDe(racine, cible) {
  const relatif = path.relative(racine, cible);
  return relatif === ".." || relatif.startsWith(`..${path.sep}`) || path.isAbsolute(relatif);
}

/** Chemin absolu d'une note du vault ; refuse ce qui sort du vault ou passe par un lien. */
function cheminSur(vault, chemin) {
  if (!cheminRelatifValide(chemin)) throw new Ecart(`chemin refusé : ${String(chemin).slice(0, 120)}`);
  const racine = fs.realpathSync(vault);
  const absolu = path.resolve(racine, chemin);
  if (horsDe(racine, absolu)) throw new Ecart(`chemin hors du vault : ${chemin}`);
  let parent = path.dirname(absolu);
  while (!fs.existsSync(parent)) parent = path.dirname(parent);
  if (horsDe(racine, fs.realpathSync(parent))) throw new Ecart(`dossier hors du vault : ${chemin}`);
  if (fs.existsSync(absolu) && fs.lstatSync(absolu).isSymbolicLink()) throw new Ecart(`lien symbolique refusé : ${chemin}`);
  return absolu;
}

function lireNote(vault, chemin) {
  const absolu = cheminSur(vault, chemin);
  if (!fs.existsSync(absolu)) return null;
  const texte = fs.readFileSync(absolu, "utf8");
  return { absolu, texte, empreinte: empreinteTexte(texte) };
}

const porteLeTag = (texte) => {
  const { frontmatter } = decouper(texte);
  return frontmatter !== null && new RegExp(`(^|[\\s\\[,"'#-])${TAG.replace("/", "\\/")}($|[\\s\\],"'])`, "m").test(frontmatter);
};

/**
 * Transforme un événement du plugin en note prête pour le NAS, après vérification sur le disque.
 * Lève Ecart si le fichier ne correspond pas à ce que le plugin a vu.
 */
function noteVerifiee(vault, ev) {
  if (!ev || typeof ev !== "object") throw new Ecart("événement illisible");
  const lue = lireNote(vault, ev.chemin);
  if (!lue) throw new Ecart(`note introuvable sur le disque : ${ev.chemin}`);
  if (lue.empreinte !== ev.empreinte) throw new Ecart(`la note a changé depuis sa lecture par Obsidian : ${ev.chemin}`);
  if (!porteLeTag(lue.texte)) throw new Ecart(`note sans le tag ${TAG} sur le disque : ${ev.chemin}`);
  if (!ev.frontmatter || typeof ev.frontmatter !== "object" || Array.isArray(ev.frontmatter)) throw new Ecart("frontmatter attendu");
  const { position: _position, ...frontmatter } = ev.frontmatter;
  return {
    chemin: ev.chemin,
    ...(ev.ancienChemin ? { ancienChemin: ev.ancienChemin } : {}),
    empreinte: lue.empreinte,
    frontmatter,
    ...titreEtObjectif(lue.texte, ev.chemin),
  };
}

/** Un retrait n'est relayé que si la note a vraiment disparu ou perdu son tag. */
function retraitVerifie(vault, ev) {
  const lue = lireNote(vault, ev && ev.chemin);
  if (lue && porteLeTag(lue.texte)) throw new Ecart(`la note porte encore le tag : ${ev.chemin}`);
  return { chemin: ev.chemin };
}

// ---------- écriture du frontmatter ----------

function valeurYaml(cle, v) {
  if (v === null || v === undefined) return "";
  // Un identifiant de run peut ressembler à un nombre : entre guillemets, il reste un texte.
  if (cle === "run") return JSON.stringify(String(v));
  return String(v);
}

const VALEURS = {
  id: (v) => typeof v === "string" && /^T-\d{4,6}$/.test(v),
  statut: (v) => ["a-faire", "en-cours", "fait"].includes(v),
  phase: (v) => v === null || ["developpement", "fusion-attendue", "recette-attendue", "bloque"].includes(v),
  run: (v) => v === null || (typeof v === "string" && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(v)),
  pr: (v) => v === null || (Number.isSafeInteger(v) && v > 0),
  priorite: (v) => Number.isSafeInteger(v) && v >= 0 && v <= 1_000_000,
};

/**
 * Remplace ou ajoute des champs simples du frontmatter, ligne par ligne, sans toucher au reste.
 * Rend null si un champ visé a une valeur sur plusieurs lignes : réécrire du YAML qu'on
 * n'analyse pas risquerait de casser la note.
 */
function avecChamps(texte, champs) {
  const m = FRONTMATTER.exec(texte);
  if (!m) return null;
  const fin = texte.includes("\r\n") ? "\r\n" : "\n";
  const lignes = m[1].split(/\r?\n/);
  for (const [cle, v] of Object.entries(champs)) {
    if (!VALEURS[cle] || !VALEURS[cle](v)) return null;
    const ligne = `${cle}: ${valeurYaml(cle, v)}`.trimEnd();
    const i = lignes.findIndex((l) => new RegExp(`^${cle}[ \\t]*:`).test(l));
    if (i === -1) {
      lignes.push(ligne);
      continue;
    }
    if (i + 1 < lignes.length && /^([ \t]+\S|-[ \t])/.test(lignes[i + 1])) return null;
    lignes[i] = ligne;
  }
  const bom = texte.startsWith("﻿") ? "﻿" : "";
  return `${bom}---${fin}${lignes.join(fin)}${fin}---${m[2] || fin}${texte.slice(m[0].length)}`;
}

function remplacerFichier(absolu, contenu) {
  const temporaire = path.join(path.dirname(absolu), `.${path.basename(absolu)}.${process.pid}.tmp`);
  try {
    fs.writeFileSync(temporaire, contenu);
    fs.renameSync(temporaire, absolu);
  } finally {
    fs.rmSync(temporaire, { force: true });
  }
}

/**
 * Applique une écriture du NAS. Rend « ok », « conflit » (la note a changé, ou son frontmatter
 * ne se réécrit pas sans risque) ou « absente ».
 * @param {string} vault
 * @param {{ chemin: string, empreinteAttendue: string, champs: Record<string, unknown> }} e
 */
function appliquerEcriture(vault, e) {
  return appliquerEcritureDetaillee(vault, e).resultat;
}

/** Comme appliquerEcriture, avec l'empreinte du texte écrit quand le résultat est « ok ». */
function appliquerEcritureDetaillee(vault, e) {
  const lue = lireNote(vault, e.chemin);
  if (!lue) return { resultat: "absente" };
  const apres = avecChamps(lue.texte, e.champs || {});
  if (apres === null) return { resultat: "conflit" };
  if (lue.empreinte !== e.empreinteAttendue) {
    // Écriture déjà appliquée dont l'acquittement s'est perdu : la note porte exactement les
    // champs demandés. Un champ changé à la main entre-temps laisse le texte différent : conflit.
    if (apres === lue.texte) return { resultat: "ok", empreinte: lue.empreinte };
    return { resultat: "conflit" };
  }
  remplacerFichier(lue.absolu, apres);
  return { resultat: "ok", empreinte: empreinteTexte(apres) };
}

// ---------- le relais local ----------

/**
 * Le gestionnaire HTTP de l'agent : `POST /taches` depuis la boucle locale seulement, JSON,
 * sans origine de navigateur. Un navigateur ne peut pas envoyer de JSON à un autre site sans
 * requête préalable OPTIONS, à laquelle l'agent ne répond pas favorablement.
 *
 * @param {{ vault: string, nas: { note: Function, retrait: Function, inventaire: Function },
 *   journal?: Function }} opts
 */
function creerGestionnaire({ vault, nas, journal = () => {} }) {
  const repondre = (res, code, corps) => {
    res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(corps));
  };

  async function lireCorps(req) {
    const morceaux = [];
    let taille = 0;
    for await (const m of req) {
      taille += m.length;
      if (taille > CORPS_MAX) throw Object.assign(new Error("corps trop gros"), { code: 413 });
      morceaux.push(m);
    }
    try {
      return JSON.parse(Buffer.concat(morceaux).toString("utf8"));
    } catch {
      throw Object.assign(new Error("JSON illisible"), { code: 400 });
    }
  }

  async function relayerEvenement(ev) {
    try {
      if (ev && ev.type === "note") {
        const r = await nas.note(noteVerifiee(vault, ev));
        return { chemin: ev.chemin, ok: true, id: r && r.id };
      }
      if (ev && ev.type === "retrait") {
        await nas.retrait(retraitVerifie(vault, ev));
        return { chemin: ev.chemin, ok: true };
      }
      return { chemin: ev && ev.chemin, ok: false, erreur: "type d'événement inconnu" };
    } catch (err) {
      journal(`événement refusé (${ev && ev.chemin}) : ${err.message}`);
      const ecart = err instanceof Ecart;
      // Réseau, délai, 5xx, jeton refusé ou limitation : le NAS n'a rien tranché, l'événement doit être renvoyé.
      const statut = err && err.statut;
      const transitoire = !ecart && (statut === undefined || statut >= 500 || [401, 403, 408, 429].includes(statut));
      return { chemin: ev && ev.chemin, ok: false, ecart, ...(transitoire ? { transitoire: true } : {}), erreur: err.message };
    }
  }

  return async function gestionnaire(req, res) {
    if (!LOCALES.has(req.socket.remoteAddress)) return repondre(res, 403, { erreur: "boucle locale seulement" });
    if (req.headers.origin && !ORIGINES.has(req.headers.origin)) return repondre(res, 403, { erreur: "origine refusée" });
    if (req.method !== "POST" || req.url.split("?")[0] !== "/taches") return repondre(res, 404, { erreur: "route inconnue" });
    const type = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
    if (type !== "application/json") return repondre(res, 415, { erreur: "application/json attendu" });
    let corps;
    try {
      corps = await lireCorps(req);
    } catch (err) {
      return repondre(res, err.code || 400, { erreur: err.message });
    }
    if (corps && corps.type === "evenements" && Array.isArray(corps.evenements)) {
      const resultats = [];
      // Au-delà du plafond, rien n'est relayé mais chaque événement reçoit un résultat à renvoyer :
      // un lot tronqué en silence laisserait le NAS sur d'anciens chemins.
      for (const [i, ev] of corps.evenements.entries()) {
        resultats.push(i < LOT_MAX ? await relayerEvenement(ev)
          : { chemin: ev && ev.chemin, ok: false, transitoire: true, erreur: `lot de plus de ${LOT_MAX} événements : à renvoyer` });
      }
      return repondre(res, 200, { resultats });
    }
    if (corps && corps.type === "inventaire" && Array.isArray(corps.notes)) {
      let notes;
      try {
        notes = corps.notes.map((n) => noteVerifiee(vault, n));
      } catch (err) {
        if (!(err instanceof Ecart)) throw err;
        journal(`inventaire refusé : ${err.message}`);
        return repondre(res, 409, { erreur: err.message });
      }
      try {
        const r = await nas.inventaire(notes);
        journal(`inventaire relayé : ${notes.length} tâche(s)`);
        return repondre(res, 200, r);
      } catch (err) {
        journal(`inventaire non relayé : ${err.message}`);
        return repondre(res, 502, { erreur: err.message });
      }
    }
    return repondre(res, 400, { erreur: "type attendu : evenements ou inventaire" });
  };
}

// ---------- le NAS ----------

/**
 * Client des routes `/api/taches/vault` du cockpit, avec le jeton du pont vault.
 * @param {{ cockpit: string, jeton: string, fetchImpl?: Function, delaiMs?: number }} opts
 */
function clientNas({ cockpit, jeton, fetchImpl = fetch, delaiMs = 30_000 }) {
  const appel = async (methode, suffixe, corps) => {
    const reponse = await fetchImpl(`${cockpit}/api/taches/vault${suffixe}`, {
      method: methode,
      headers: { Authorization: `Bearer ${jeton}`, ...(corps ? { "Content-Type": "application/json" } : {}) },
      ...(corps ? { body: JSON.stringify(corps) } : {}),
      signal: AbortSignal.timeout(delaiMs),
    });
    const texte = await reponse.text();
    let donnees = null;
    try {
      donnees = JSON.parse(texte);
    } catch {}
    if (!reponse.ok) {
      throw Object.assign(
        new Error(`${methode} ${suffixe || "/"} : HTTP ${reponse.status} ${(donnees && donnees.erreur) || texte.slice(0, 200)}`),
        { statut: reponse.status },
      );
    }
    return donnees;
  };
  const appelLong = (methode, suffixe) => clientNas({ cockpit, jeton, fetchImpl, delaiMs: Math.max(delaiMs, 40_000) }).brut(methode, suffixe);
  return {
    brut: appel,
    note: (note) => appel("PUT", "/notes", { note }),
    retrait: ({ chemin }) => appel("DELETE", "/notes", { chemin }),
    inventaire: (notes) => appel("PUT", "", { notes }),
    ecritures: () => appel("GET", "/ecritures"),
    rendre: (seq, resultat, empreinte) => appel("POST", `/ecritures/${seq}`, empreinte ? { resultat, empreinte } : { resultat }),
    // Le NAS garde cette requête jusqu'à 25 s : le délai du client doit la dépasser.
    controles: () => appelLong("GET", "/controles"),
    rendreControle: (seq, resultat) => appel("POST", `/controles/${seq}`, { resultat }),
  };
}

/** Applique les écritures en attente du NAS et rend chaque résultat. */
async function traiterEcritures({ vault, nas, journal = () => {} }) {
  const { ecritures } = await nas.ecritures();
  let faites = 0;
  for (const e of ecritures || []) {
    let resultat;
    let empreinte;
    try {
      ({ resultat, empreinte } = appliquerEcritureDetaillee(vault, e));
    } catch (err) {
      journal(`écriture ${e.seq} (${e.chemin}) refusée : ${err.message}`);
      resultat = "conflit";
    }
    try {
      await nas.rendre(e.seq, resultat, empreinte);
    } catch (err) {
      // Le NAS redonnera cette écriture au tour suivant ; si elle est appliquée, elle sera reconnue.
      journal(`écriture ${e.seq} (${e.chemin}) : ${resultat} non rendu au NAS : ${err.message}`);
      continue;
    }
    if (resultat !== "ok") journal(`écriture ${e.seq} (${e.chemin}) : ${resultat}`);
    faites += 1;
  }
  return faites;
}

/** Relit une note pour un contrôle de lancement : « ok », « differente » ou « absente ». */
function verifierControle(vault, c) {
  let lue;
  try {
    lue = lireNote(vault, c.chemin);
  } catch {
    return "absente";
  }
  if (!lue) return "absente";
  return lue.empreinte === c.empreinteAttendue ? "ok" : "differente";
}

/**
 * Attend les contrôles du NAS par requêtes gardées ouvertes et y répond. Après une erreur
 * (NAS injoignable), attend `pauseMs` avant de rappeler.
 * @param {{ vault: string, nas: ReturnType<typeof clientNas>, journal?: Function, continuer?: () => boolean, pauseMs?: number }} o
 */
async function suivreControles({ vault, nas, journal = () => {}, continuer = () => true, pauseMs = 20_000 }) {
  while (continuer()) {
    try {
      const { controles } = await nas.controles();
      for (const c of controles || []) {
        const resultat = verifierControle(vault, c);
        await nas.rendreControle(c.seq, resultat);
        journal(`contrôle ${c.seq} (${c.chemin}) : ${resultat}`);
      }
    } catch (err) {
      journal(`contrôles indisponibles : ${err.message}`);
      await new Promise((r) => setTimeout(r, pauseMs));
    }
  }
}

module.exports = {
  verifierControle, suivreControles,
  TAG, Ecart, empreinteTexte, decouper, titreEtObjectif, cheminSur, lireNote, porteLeTag,
  noteVerifiee, retraitVerifie, avecChamps, appliquerEcriture, creerGestionnaire, clientNas, traiterEcritures,
};
