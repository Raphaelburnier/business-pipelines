// Ce que partagent les deux observations (docs/SPEC-livraison-automatique.md, phase 1) : le
// journal affiché et l'heure de Zurich. Le journal vit dans etat/, que le runner peut écrire :
// il sert à comparer avec les choix de Raphaël, jamais de preuve pour agir.
const fs = require("fs");
const path = require("path");

const GARDER = 100;
const ZURICH = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Zurich", dateStyle: "short", timeStyle: "short" });

/** Le jour et l'heure à Zurich, quel que soit le fuseau du conteneur. */
function heureZurich(maintenant) {
  const [jour, heure] = ZURICH.format(maintenant).split(" ");
  return { jour, heure: Number(heure.slice(0, 2)) };
}

function lire(fichier) {
  try {
    const lu = JSON.parse(fs.readFileSync(fichier, "utf-8"));
    return lu && lu.version === 1 && Array.isArray(lu.journal) ? lu : null;
  } catch {
    return null;
  }
}

function ecrire(fichier, valeur) {
  fs.mkdirSync(path.dirname(fichier), { recursive: true });
  const temporaire = `${fichier}.${process.pid}.tmp`;
  fs.writeFileSync(temporaire, `${JSON.stringify(valeur, null, 2)}\n`);
  fs.renameSync(temporaire, fichier);
}

/** Combien de départs simulés ce jour-là, hors de l'entrée `cle`. */
function departsDuJour(journal, maintenant, cle) {
  const { jour } = heureZurich(maintenant);
  return journal.filter((e) => e.cle !== cle && e.partiraitLe && heureZurich(new Date(e.partiraitLe)).jour === jour).length;
}

/** Remplace ou ajoute l'entrée `cle`, la plus récente d'abord. Un départ simulé reste acquis. */
function inscrire(journal, entree, maintenant) {
  const avant = journal.find((e) => e.cle === entree.cle);
  const le = maintenant.toISOString();
  const suivante = { ...entree, premierLe: avant?.premierLe || le, dernierLe: le, partiraitLe: avant?.partiraitLe || (entree.part ? le : null) };
  return [suivante, ...journal.filter((e) => e.cle !== entree.cle)].slice(0, GARDER);
}

const traces = new Map();
/**
 * Une ligne au journal du service à chaque décision qui change, refus compris. C'est la trace
 * que le runner ne peut pas réécrire, contrairement à etat/.
 */
function tracer(nom, decisions, ecrireLigne = console.log) {
  const vues = traces.get(nom) || new Map();
  for (const d of decisions) {
    const ligne = JSON.stringify({ observation: nom, cle: d.cle, classe: d.classe, part: d.part, motifs: d.motifs });
    if (vues.get(d.cle) !== ligne) ecrireLigne(ligne);
    vues.set(d.cle, ligne);
  }
  // Une PR fermée quitte la mémoire : le service tourne des mois.
  traces.set(nom, new Map(decisions.map((d) => [d.cle, vues.get(d.cle)])));
}

module.exports = { tracer, heureZurich, lire, ecrire, departsDuJour, inscrire };
