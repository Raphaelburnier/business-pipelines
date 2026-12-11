// Le livreur : met en production la version du cockpit que Raphaël a validée dans le
// cockpit (docs/SPEC-livraison.md).
//
// Il est le seul à tenir le pouvoir de déployer, c'est-à-dire le socket Docker, et donc root
// sur le NAS. En échange, il n'écoute rien : aucun port, aucune entrée réseau. Il lit la file
// de commandes de l'event store, ne construit que des commits présents dans les miroirs du
// NAS et fusionnés sur leur branche par défaut, puis exécute le même deploy.sh que
// bin/livrer.sh. Il exécute la bascule en production ou une version explicitement approuvée
// par l'opérateur pour le même ensemble protégé (F3).
//
// Ce module ne touche ni Docker ni l'event store : il est testé sur de vrais dépôts git dans
// un dossier temporaire. bin/livreur.js fait la boucle et les effets.
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSyncBorne } = require("./operations-bornees");
const modeles = require("./modeles-livraison");

const KIND = "livraison.start";
const DEPOTS = /** @type {const} */ (["cockpit", "moteur", "registre"]);
const SHA = /^[0-9a-f]{40}$/;
const EMPREINTE = /^[0-9a-f]{64}$/;
// Le diff du modèle affiché dans le cockpit : assez pour lire un compose, borné pour etat/.
// Au-delà, le clic n'approuverait pas ce qu'il montre : l'approbation passe par la commande NAS.
const DIFF_MAX = 60_000;
const TROP_LONG = (n) => `diff du modèle de ${n} caractères, au-delà des ${DIFF_MAX} que le cockpit affiche : inspecter et approuver avec bin/modele-livraison.js sur le NAS`;
// Où chaque dépôt se pose dans l'archive, comme bin/livrer.sh.
const EMPLACEMENTS = { cockpit: ".", moteur: ".moteur", registre: "agent-registry" };
// Ce que l'hôte exécute en root pendant la bascule : deploy.sh, et le compose que docker lance
// avec ses montages. Une PR fusionnée ne doit pas pouvoir les réécrire puis se faire exécuter
// par le livreur : les changer demande une livraison manuelle ou une approbation d'empreinte.
const FIGES = modeles.FIGES;

class Refus extends Error {}

/** Un git local, sans jeton. `safe.directory=*` : les miroirs appartiennent à un autre compte. */
function gitLocal() {
  /** @param {string[]} args */
  return (args, { entree } = {}) =>
    execFileSyncBorne("git", ["-c", "safe.directory=*", ...args], {
      input: entree,
      maxBuffer: 512 * 1024 * 1024,
      stdio: ["pipe", "pipe", "pipe"],
    });
}

const texte = (tampon) => tampon.toString("utf-8").trim();

/** Le fichier `.release` posé par chaque livraison : cockpit=, moteur=, registre=, construite=. */
function lireRelease(fichier) {
  let brut;
  try {
    brut = fs.readFileSync(fichier, "utf-8");
  } catch {
    return null;
  }
  const valeurs = {};
  for (const ligne of brut.split("\n")) {
    const i = ligne.indexOf("=");
    if (i > 0) valeurs[ligne.slice(0, i).trim()] = ligne.slice(i + 1).trim();
  }
  return valeurs;
}

/** Les logins tailnet autorisés à livrer. Fichier absent ou illisible : personne. */
function lireAutorises(fichier) {
  try {
    const lu = JSON.parse(fs.readFileSync(fichier, "utf-8"));
    return new Set((Array.isArray(lu.autorises) ? lu.autorises : []).map((x) => String(x).trim()).filter(Boolean));
  } catch {
    return new Set();
  }
}

/** Un SHA complet pour une référence du dépôt, ou null s'il n'y est pas. */
function resoudre(git, depot, ref) {
  try {
    return texte(git(["--git-dir", depot, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`]));
  } catch {
    return null;
  }
}

/** Les commits de `avant` (exclu) à `apres`, sans les merges, les plus récents d'abord. */
function commitsEntre(git, depot, avant, apres, limite = 50) {
  const brut = texte(
    git(["--git-dir", depot, "log", "--no-merges", `-${limite}`, "--format=%H%x1f%s%x1f%an%x1f%cI", `${avant}..${apres}`])
  );
  if (!brut) return [];
  return brut.split("\n").map((ligne) => {
    const [sha, titre, auteur, date] = ligne.split("\x1f");
    return { sha, titre, auteur, date };
  });
}

/**
 * Ce que Raphaël doit voir avant d'approuver le modèle protégé au clic : les fichiers de
 * `FIGES` qui changent entre la production et `tete`, leur diff, l'empreinte que la commande
 * devra porter. null quand rien de protégé ne change. Une empreinte incalculable (modèle
 * incomplet) rend `empreinte: null` : le cockpit n'a alors rien à approuver.
 */
function etatModele({ git, depot, enProduction, tete, modelesFichier }) {
  if (!enProduction) return null;
  const fichiers = texte(git(["--git-dir", depot, "diff", "--name-only", enProduction, tete, "--", ...FIGES])).split("\n").filter(Boolean);
  if (!fichiers.length) return null;
  const brut = texte(git(["--git-dir", depot, "diff", "--no-color", "--no-ext-diff", enProduction, tete, "--", ...FIGES]));
  const tronque = brut.length > DIFF_MAX;
  const vue = { empreinte: null, fichiers, approuve: false, revoque: false, diff: tronque ? brut.slice(0, DIFF_MAX) : brut, tronque, erreur: null };
  try {
    const { empreinte } = modeles.empreinte({ git, depot, sha: tete });
    const registre = modeles.lire(modelesFichier);
    const etat = { approuve: Boolean(registre.modeles[empreinte]), revoque: registre.revoques.includes(empreinte) };
    // Tronqué : pas d'empreinte à porter, donc rien d'approuvable au clic.
    if (tronque) return { ...vue, ...etat, erreur: TROP_LONG(brut.length) };
    return { ...vue, ...etat, empreinte };
  } catch (err) {
    return { ...vue, erreur: String(err.message).split("\n")[0] };
  }
}

/**
 * Ce qui tourne, ce qui peut partir, et les commits entre les deux. `disponible` vaut null
 * quand la production est à jour. Le cockpit affiche ce résultat, il ne le calcule jamais :
 * il n'a pas accès aux miroirs.
 * @param {{ git: Function, miroirs: Record<string, string>, release: Record<string, string>|null, modelesFichier?: string, maintenant?: Date }} entree
 */
function proposition({ git, miroirs, release, modelesFichier, maintenant = new Date() }) {
  const enProduction = {};
  const tetes = {};
  const commits = {};
  for (const d of DEPOTS) {
    const tete = resoudre(git, miroirs[d], "HEAD");
    if (!tete) throw new Error(`miroir ${d} vide ou absent : ${miroirs[d]}`);
    // .release peut porter une forme courte (livraisons de bin/livrer.sh d'avant) : le miroir
    // la complète quand il la connaît.
    const prod = release && release[d] ? resoudre(git, miroirs[d], release[d]) : null;
    enProduction[d] = prod || (release && release[d]) || null;
    tetes[d] = tete;
    commits[d] = prod ? commitsEntre(git, miroirs[d], prod, tete) : [];
  }
  const aJour = DEPOTS.every((d) => enProduction[d] === tetes[d]);
  const prodCockpit = release && release.cockpit ? resoudre(git, miroirs.cockpit, release.cockpit) : null;
  const modele = aJour ? null : etatModele({ git, depot: miroirs.cockpit, enProduction: prodCockpit, tete: tetes.cockpit, modelesFichier });
  return { enProduction, disponible: aJour ? null : tetes, commits, calculeeLe: maintenant.toISOString(), modele };
}

/**
 * Tout ce qui doit être vrai avant de préparer quoi que ce soit. Le cockpit a déjà contrôlé
 * l'identité : le livreur recontrôle, parce que c'est lui qui tient le pouvoir.
 * `payload.modele` : l'empreinte du modèle protégé que Raphaël a vue et approuvée au clic.
 * Elle n'est retenue que si elle est exactement celle du commit livré ; le résultat porte
 * alors `approuverModele`, que l'appelant inscrit au registre avant de préparer.
 */
function verifierDemande({ git, miroirs, payload, par, canal, autorises, release, modelesFichier }) {
  if (canal !== "tailnet") {
    throw new Refus(`identité non prouvée (canal « ${canal || "inconnu"} ») : une livraison exige le tailnet`);
  }
  if (!autorises.has(String(par || ""))) throw new Refus(`« ${par} » n'est pas autorisé à livrer (specs/livraison.json)`);
  if (payload && payload.modele !== undefined && !EMPREINTE.test(String(payload.modele))) throw new Refus("modèle : empreinte SHA-256 complète attendue");
  for (const d of DEPOTS) {
    const sha = payload && payload[d];
    if (!SHA.test(String(sha || ""))) throw new Refus(`${d} : SHA complet attendu`);
    if (resoudre(git, miroirs[d], sha) !== sha) throw new Refus(`${d} : ${sha.slice(0, 7)} absent du miroir du NAS`);
    try {
      git(["--git-dir", miroirs[d], "merge-base", "--is-ancestor", sha, "HEAD"]);
    } catch {
      throw new Refus(`${d} : ${sha.slice(0, 7)} n'est pas sur la branche par défaut`);
    }
  }
  const enProduction = release && release.cockpit ? resoudre(git, miroirs.cockpit, release.cockpit) : null;
  if (!enProduction) throw new Refus("cockpit en production inconnu du miroir : livrer à la main avec bin/livrer.sh");
  const registreModeles = modeles.lire(modelesFichier);
  if (registreModeles.revoques.length && registreModeles.revoques.includes(modeles.empreinte({ git, depot: miroirs.cockpit, sha: payload.cockpit }).empreinte)) {
    throw new Refus("modèle de livraison révoqué : approuver une version vérifiée avant de livrer");
  }
  const changes = texte(git(["--git-dir", miroirs.cockpit, "diff", "--name-only", enProduction, payload.cockpit, "--", ...FIGES]));
  if (changes) {
    const autorisation = modelesFichier && modeles.autorisation({ git, depot: miroirs.cockpit, sha: payload.cockpit, fichier: modelesFichier });
    if (autorisation) return { modeleDe: autorisation.approbation.cockpit };
    if (payload.modele) {
      const { empreinte } = modeles.empreinte({ git, depot: miroirs.cockpit, sha: payload.cockpit });
      if (payload.modele !== empreinte) throw new Refus("le modèle a changé depuis l'affichage : recharger le cockpit et relire le diff avant d'approuver");
      const taille = git(["--git-dir", miroirs.cockpit, "diff", "--no-color", "--no-ext-diff", enProduction, payload.cockpit, "--", ...FIGES]).toString("utf-8").trim().length;
      if (taille > DIFF_MAX) throw new Refus(TROP_LONG(taille));
      return { modeleDe: payload.cockpit, approuverModele: empreinte };
    }
    throw new Refus(`${changes.split("\n").join(", ")} change : approuver le modèle depuis le cockpit (« Approuver le modèle et livrer »), avec bin/modele-livraison.js, ou livrer à la main avec bin/livrer.sh`);
  }
  return { modeleDe: enProduction };
}

/** Seul l'accusé de restauration contrôlée vaut preuve ; son simple démarrage ne suffit pas. */
function echecBascule(fin, incident = null) {
  if (incident) return { issue: "echec", raison: `restauration non confirmée ; livraison suspendue : ${incident.trim()}` };
  if (fin.etape === "restaurer") {
    if (fin.code !== 70 && fin.dernieres?.includes("Restauration confirmée.")) return { issue: "restauree", raison: "échec après la bascule : version précédente restaurée et contrôlée" };
    return { issue: "echec", raison: "restauration non confirmée ; livraison suspendue jusqu'au contrôle des services" };
  }
  return { issue: "echec", raison: `deploy.sh terminé en code ${fin.code} à l'étape ${fin.etape}, avant la bascule : rien n'a été remplacé` };
}

const horodatage = (date) => {
  const p = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
};

/** Retire des sorties de livraison les données qui ne doivent pas rejoindre l'event store. */
function masquerJournal(texte) {
  return String(texte)
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "")
    .replace(/(?:gh[opsur]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-ant-[A-Za-z0-9_-]{8,}|AKIA[0-9A-Z]{16}|xox[abpors]-[A-Za-z0-9-]{10,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})/g, "[secret masqué]")
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*/g, "[clé privée masquée]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[adresse masquée]")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "[adresse réseau masquée]")
    .replace(/\b[\w.-]+\.ts\.net\b/gi, "[hôte masqué]");
}

/**
 * Construit la release comme bin/livrer.sh : export exact des trois SHA, `.release`, archive
 * et empreinte, deploy.sh tiré du modèle `modeleDe` contrôlé par verifierDemande
 * (production ou approbation opérateur). Rien n'est lu d'un dossier de travail.
 * @returns {{ release: string, dossier: string, archive: string, empreinte: string, deploy: string }}
 */
function preparerRelease({ git, miroirs, payload, modeleDe, releasesDir, par = null, maintenant = new Date() }) {
  if (!SHA.test(String(modeleDe || ""))) throw new Error("modèle de deploy.sh sans version : appeler verifierDemande d'abord");
  const travail = fs.mkdtempSync(path.join(os.tmpdir(), "livraison-"));
  try {
    const stage = path.join(travail, "business-pipelines");
    for (const d of DEPOTS) {
      const cible = path.join(stage, EMPLACEMENTS[d]);
      fs.mkdirSync(cible, { recursive: true });
      const tar = git(["--git-dir", miroirs[d], "archive", payload[d]]);
      execFileSyncBorne("tar", ["-x", "-C", cible], { input: tar, maxBuffer: 512 * 1024 * 1024, operation: "archive" });
    }
    const construite = maintenant.toISOString();
    fs.writeFileSync(
      path.join(stage, ".release"),
      [...DEPOTS.map((d) => `${d}=${payload[d]}`), `construite=${construite}`, ...(par ? [`par=${par}`] : []), ""].join("\n")
    );

    const release = `cockpit-${horodatage(maintenant)}`;
    const nomArchive = `business-cockpit-${DEPOTS.map((d) => payload[d].slice(0, 7)).join("-")}.tar.gz`;
    const dossier = path.join(releasesDir, release);
    fs.mkdirSync(dossier, { recursive: true, mode: 0o700 });
    const archive = path.join(dossier, nomArchive);
    // GNU tar : les propriétaires numériques gardent l'archive identique à celle de bin/livrer.sh.
    execFileSyncBorne("tar", ["-czf", archive, "--owner=1000", "--group=1000", "--numeric-owner", "-C", stage, "."], { operation: "archive" });
    const empreinte = crypto.createHash("sha256").update(fs.readFileSync(archive)).digest("hex");

    const modele = texte(git(["--git-dir", miroirs.cockpit, "show", `${modeleDe}:deploy/nas/deploy.sh.modele`]));
    const version = DEPOTS.map((d) => `${d} ${payload[d].slice(0, 7)}`).join(" · ");
    const script = `${modele
      .replaceAll("@RELEASE@", release)
      .replaceAll("@ARCHIVE@", nomArchive)
      .replaceAll("@SHA256@", empreinte)
      .replaceAll("@VERSION@", version)}\n`;
    if (/@[A-Z0-9]+@/.test(script)) throw new Error("deploy.sh contient encore un champ non rempli");
    const deploy = path.join(dossier, "deploy.sh");
    fs.writeFileSync(deploy, script, { mode: 0o700 });
    return { release, dossier, archive, empreinte, deploy };
  } finally {
    fs.rmSync(travail, { recursive: true, force: true });
  }
}

// La sortie de deploy.sh mêle la sienne à celle du build, tests compris : un test nommé
// « restauration non confirmée » faisait passer une livraison échouée au build pour une
// restauration ratée, et l'incident suspendait toutes les suivantes. Seules les lignes de
// deploy.sh comptent, dans l'ordre du script.
/**
 * L'étape que révèle une ligne de deploy.sh, ou null. Les repères sont les messages que le
 * script imprime déjà : les changer là-bas demande de les changer ici.
 * @param {string} ligne
 * @param {string} courante
 */
function etapeDeLigne(ligne, courante) {
  if (["preparer", "sauvegarder"].includes(courante) && /^Construction des images/.test(ligne)) return "construire";
  if (courante === "construire" && /^Bascule\.\.\./.test(ligne)) return "basculer";
  if (["basculer", "sante"].includes(courante) && /^Échec après la bascule ; restauration/.test(ligne)) return "restaurer";
  // sha256sum -c valide l'archive, puis le script sauvegarde l'installation en place.
  if (courante === "preparer" && /: OK$/.test(ligne)) return "sauvegarder";
  if (courante === "basculer" && /\b(Started|Running|Healthy)\b/.test(ligne)) return "sante";
  return null;
}

/**
 * Garde les `garder` entrées les plus récentes d'un dossier parmi celles que `retenir`
 * désigne, et supprime les autres. Rien d'autre n'est touché.
 * @returns {string[]} les noms supprimés
 */
function retention({ dossier, retenir, garder = 5 }) {
  let noms;
  try {
    noms = fs.readdirSync(dossier).filter(retenir);
  } catch {
    return [];
  }
  const tries = noms
    .map((nom) => ({ nom, t: fs.statSync(path.join(dossier, nom)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  const supprimes = tries.slice(garder).map((x) => x.nom);
  for (const nom of supprimes) fs.rmSync(path.join(dossier, nom), { recursive: true, force: true });
  return supprimes;
}

function ecrireJson(fichier, valeur) {
  fs.mkdirSync(path.dirname(fichier), { recursive: true });
  const temporaire = `${fichier}.${process.pid}.tmp`;
  fs.writeFileSync(temporaire, `${JSON.stringify(valeur, null, 2)}\n`);
  fs.renameSync(temporaire, fichier);
}

module.exports = {
  KIND,
  DEPOTS,
  FIGES,
  Refus,
  gitLocal,
  lireRelease,
  lireAutorises,
  proposition,
  verifierDemande,
  preparerRelease,
  etapeDeLigne,
  masquerJournal,
  retention,
  ecrireJson,
  echecBascule,
};
