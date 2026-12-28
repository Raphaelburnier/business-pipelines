// Une livraison pourrait-elle partir sans clic ? docs/SPEC-livraison-automatique.md, phase 1 :
// la réponse est calculée et affichée, rien ne part. Ce module ne dépose aucune commande et
// n'en exporte aucun moyen.
const { DEPOTS } = require("./livreur");
const { heureZurich, departsDuJour, inscrire } = require("./observation");

const REGLES = "deploy/classes-livraison.json";
const STABLE_MS = 10 * 60_000;
const ESPACEMENT_MS = 2 * 3600_000;
const PAR_JOUR = 2;
const [OUVERTURE, FERMETURE] = [9, 20];
const RESERVES = ["copie contrôlée de la base avant le départ", "une seule PR sensible fusionnée automatiquement par livraison"];

const texte = (tampon) => tampon.toString("utf-8");

/** Les règles d'un commit, ou null si elles manquent ou sont illisibles. */
function lireRegles({ git, depot, sha }) {
  try {
    const lu = JSON.parse(texte(git(["--git-dir", depot, "show", `${sha}:${REGLES}`])));
    if (lu.version !== 1) return null;
    const motifs = (liste) => {
      if (!Array.isArray(liste)) throw new Error("motifs absents");
      return liste.map((m) => new RegExp(m, "i"));
    };
    const parDepot = (groupe) => Object.fromEntries(DEPOTS.map((d) => [d, motifs(groupe[d])]));
    return { sansEffet: parDepot(lu.sansEffet), humain: parDepot(lu.humain), contenu: motifs(lu.contenuHumain) };
  } catch {
    return null;
  }
}

/**
 * L'écart d'un dépôt, fichier par fichier. Les renommages comptent pour deux chemins, sinon
 * sortir un fichier de sa zone protégée suffirait à la quitter.
 */
function lireEcart({ git, depot, avant, apres }) {
  if (avant === apres) return [];
  const base = ["--git-dir", depot, "diff", "--no-renames", "--no-color", "--no-ext-diff", "--no-textconv"];
  const chemins = texte(git([...base, "--name-only", "-z", avant, apres])).split("\0").filter(Boolean);
  return chemins.map((fichier) => {
    const diff = texte(git([...base, "--text", "-U0", avant, apres, "--", `:(literal)${fichier}`]));
    const debut = diff.indexOf("\n@@");
    return { fichier, lignes: debut < 0 ? [] : diff.slice(debut + 1).split("\n").filter((l) => /^[+-]/.test(l)).map((l) => l.slice(1)) };
  });
}

/** La classe d'un fichier selon un jeu de règles. Sans règles, tout est `humain`. */
function classer(regles, depot, { fichier, lignes }) {
  if (!regles) return "humain";
  if (regles.humain[depot].some((m) => m.test(fichier))) return "humain";
  if (regles.sansEffet[depot].some((m) => m.test(fichier))) return "sans-effet";
  return regles.contenu.some((m) => lignes.some((l) => m.test(l))) ? "humain" : "auto";
}

const RANG = { "sans-effet": 0, auto: 1, humain: 2 };

/**
 * La classe de tout l'écart. Les règles de la production et celles du commit à livrer
 * s'appliquent ensemble, la plus stricte gagne : une PR n'assouplit pas la règle qui la juge.
 */
function classerEcart({ git, miroirs, enProduction, disponible }) {
  const regles = [enProduction.cockpit, disponible.cockpit].map((sha) => lireRegles({ git, depot: miroirs.cockpit, sha }));
  const humains = [];
  let classe = "sans-effet";
  for (const d of DEPOTS) {
    for (const f of lireEcart({ git, depot: miroirs[d], avant: enProduction[d], apres: disponible[d] })) {
      const c = regles.map((r) => classer(r, d, f)).sort((a, b) => RANG[b] - RANG[a])[0];
      if (RANG[c] > RANG[classe]) classe = c;
      if (c === "humain") humains.push(`${d} : ${f.fichier}`);
    }
  }
  return { classe, humains, reglesAbsentes: regles.some((r) => !r) };
}

/**
 * Toutes les conditions de la section 3, chaque manque nommé : en observation, un seul motif
 * ne suffirait pas à juger la règle.
 */
function decider({ classement, stableDepuis, suspendu, occupe, historique, disponible, journal, cle, maintenant }) {
  const motifs = [];
  if (classement.reglesAbsentes) motifs.push(`règles ${REGLES} absentes ou illisibles : clic exigé`);
  else if (classement.classe === "humain") motifs.push(`clic exigé : ${classement.humains.slice(0, 5).join(", ")}${classement.humains.length > 5 ? ` et ${classement.humains.length - 5} autre(s)` : ""}`);
  if (classement.classe === "sans-effet") motifs.push("aucun effet en production : rien à livrer");
  if (maintenant - stableDepuis < STABLE_MS) motifs.push("version disponible depuis moins de 10 minutes");
  const memes = historique.filter((l) => DEPOTS.every((d) => l.cible[d] === disponible[d]));
  if (memes.some((l) => l.issue === "restauree")) motifs.push("cette version a déjà été restaurée");
  if (memes.filter((l) => l.issue === "echec").length >= 2) motifs.push("cette version a déjà échoué deux fois");
  const derniere = historique.find((l) => l.issue);
  if (derniere?.issue === "restauree") motifs.push("la dernière livraison a été restaurée : réactivation par Raphaël");
  const { heure } = heureZurich(maintenant);
  if (heure < OUVERTURE || heure >= FERMETURE) motifs.push("hors de la plage 9 h à 20 h");
  if (departsDuJour(journal, maintenant, cle) >= PAR_JOUR) motifs.push("deux livraisons automatiques déjà comptées aujourd'hui");
  if (journal.some((e) => e.cle !== cle && e.partiraitLe && maintenant - Date.parse(e.partiraitLe) < ESPACEMENT_MS)) motifs.push("moins de deux heures depuis la précédente");
  if (suspendu) motifs.push("incident ou maintenance en cours");
  if (occupe) motifs.push("un travail est en cours");
  return { part: !motifs.length, motifs };
}

// Un écart entre des SHA complets ne change pas : le classer une fois évite de relire chaque
// diff à chaque minute.
let dernier = { cle: null, classement: null };
function classerUneFois(entree) {
  const cle = JSON.stringify([entree.miroirs, entree.enProduction, entree.disponible]);
  if (dernier.cle !== cle) dernier = { cle, classement: classerEcart(entree) };
  return dernier.classement;
}

/**
 * Un passage d'observation : la décision du moment et le journal à jour.
 * @param {{ git: Function, miroirs: Record<string,string>, proposition: any, suspendu: boolean, occupe: boolean, historique: any[], precedent: any, maintenant?: Date }} entree
 */
function observer({ git, miroirs, proposition, suspendu, occupe, historique, precedent, maintenant = new Date() }) {
  const journal = precedent?.journal || [];
  const suite = { version: 1, calculeeLe: maintenant.toISOString() };
  const { enProduction, disponible } = proposition;
  if (!disponible) return { ...suite, decision: { cle: null, part: false, motifs: ["la production est à jour"], reserves: [] }, journal };
  if (DEPOTS.some((d) => !/^[0-9a-f]{40}$/.test(String(enProduction[d])))) {
    return { ...suite, decision: { cle: null, part: false, motifs: ["version en production inconnue du miroir"], reserves: [] }, journal };
  }
  const cle = DEPOTS.map((d) => disponible[d]).join(":");
  const vue = journal.find((e) => e.cle === cle);
  const classement = classerUneFois({ git, miroirs, enProduction, disponible });
  const decision = decider({ classement, stableDepuis: vue ? new Date(vue.premierLe) : maintenant, suspendu, occupe, historique, disponible, journal, cle, maintenant });
  const entree = { cle, titre: DEPOTS.map((d) => `${d} ${disponible[d].slice(0, 7)}`).join(" · "), classe: classement.classe, ...decision, reserves: RESERVES };
  return { ...suite, decision: entree, journal: inscrire(journal, entree, maintenant) };
}

module.exports = { REGLES, lireRegles, lireEcart, classer, classerEcart, decider, observer };
