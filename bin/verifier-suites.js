#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");

const MOTIFS = [/\.test\.js$/, /_test\.py$/];

class ErreurLecture extends Error {}

// Fichiers de test de premier niveau dans test/, *.test.js et *_test.py.
function listerSuites(racine) {
  let entrees;
  try {
    entrees = fs.readdirSync(path.join(racine, "test"), { withFileTypes: true });
  } catch (erreur) {
    throw new ErreurLecture(`le dossier test/ est absent ou illisible dans ${racine} (${erreur.message})`);
  }
  return entrees
    .filter(e => e.isFile() && MOTIFS.some(motif => motif.test(e.name)))
    .map(e => e.name)
    .sort();
}

// Un fichier est cité si un mot d'une citation vaut exactement son nom, ou le suit après un /.
// La comparaison mot par mot évite le faux positif entre noms qui s'imbriquent
// (une commande qui lance test/ba.test.js ne lance pas test/a.test.js).
function estCite(fichier, mots) {
  return mots.some(mot => mot === fichier || mot.endsWith("/" + fichier));
}

// Retire les guillemets et la ponctuation de commande collés au début ou à la fin d'un mot.
function nettoyerMot(mot) {
  return mot.replace(/^[('"`]+/, "").replace(/[)'"`;,&|]+$/, "");
}

function motsDesScripts(scripts) {
  return Object.values(scripts)
    .flatMap(script => String(script).split(/\s+/))
    .map(nettoyerMot);
}

// Mots des fichiers .yml/.yaml de .github/workflows/, guillemets simples ou doubles retirés.
// Une ligne de commentaire YAML (premier caractère non blanc : #) ne compte pas.
// Le dossier .github/workflows/ peut être absent : ce n'est pas une erreur.
function motsDeLaCI(racine) {
  const dossier = path.join(racine, ".github", "workflows");
  let noms;
  try {
    noms = fs.readdirSync(dossier);
  } catch {
    return [];
  }
  const mots = [];
  for (const nom of noms) {
    if (!/\.ya?ml$/.test(nom)) continue;
    let brut;
    try {
      brut = fs.readFileSync(path.join(dossier, nom), "utf8");
    } catch {
      continue;
    }
    for (const ligne of brut.split(/\r?\n/)) {
      if (/^\s*#/.test(ligne)) continue;
      mots.push(...ligne.split(/\s+/).map(nettoyerMot));
    }
  }
  return mots;
}

function lirePackageJson(racine) {
  const fichier = path.join(racine, "package.json");
  let brut;
  try {
    brut = fs.readFileSync(fichier, "utf8");
  } catch {
    throw new ErreurLecture(`package.json est absent ou illisible : ${fichier}`);
  }
  let packageJson;
  try {
    packageJson = JSON.parse(brut);
  } catch {
    throw new ErreurLecture(`package.json n'est pas un JSON valide : ${fichier}`);
  }
  if (packageJson === null || typeof packageJson !== "object" || Array.isArray(packageJson)) {
    throw new ErreurLecture(`package.json n'est pas un objet JSON : ${fichier}`);
  }
  return packageJson;
}

function verifierSuites(racine) {
  const packageJson = lirePackageJson(racine);
  const scripts = packageJson.scripts || {};
  const mots = [...motsDesScripts(scripts), ...motsDeLaCI(racine)];
  return listerSuites(racine)
    .filter(fichier => !estCite(fichier, mots))
    .map(fichier => path.join("test", fichier));
}

function main(argv) {
  const json = argv.includes("--json");
  const cible = argv.find(arg => !arg.startsWith("--"));
  const racine = path.resolve(cible || path.resolve(__dirname, ".."));
  let oublies;
  try {
    oublies = verifierSuites(racine);
  } catch (erreur) {
    if (erreur instanceof ErreurLecture) {
      process.stderr.write(`erreur : ${erreur.message}\n`);
      process.exitCode = 2;
      return;
    }
    throw erreur;
  }
  if (json) console.log(JSON.stringify({ oublies }, null, 2));
  else oublies.forEach(oublie => console.log(`ni package.json ni la CI ne lance ${oublie}`));
  if (oublies.length > 0) process.exitCode = 1;
}

if (require.main === module) main(process.argv.slice(2));
module.exports = { verifierSuites, listerSuites, estCite, motsDesScripts, motsDeLaCI };
