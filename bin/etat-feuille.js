#!/usr/bin/env node
// État de la feuille de route, à lancer en début et en fin de session sur le cockpit :
//
//   node bin/etat-feuille.js               interroge GitHub par gh pour les fusions attendues
//   node bin/etat-feuille.js --hors-ligne  sans réseau : les fusions attendues restent non vérifiées
//
// Sortie 0 : rien à corriger. 1 : un statut est périmé (PR fusionnée ou fermée).
// 2 : une fusion attendue n'a pas pu être vérifiée (PR non citée ou GitHub illisible).
// Ne modifie rien : la session qui lit le constat met la feuille à jour avec ses preuves.
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const { assemblerFeuille } = require("../src/cadrage-lots.mjs");
const { PLAFOND_DEVELOPPEMENT, etatFeuille, statutsPerimes, cle } = require("../src/etat-feuille.mjs");

const racine = path.join(__dirname, "..");
const args = process.argv.slice(2);
if (args.some((a) => a !== "--hors-ligne")) {
  console.error("usage : node bin/etat-feuille.js [--hors-ligne]");
  process.exit(2);
}
const horsLigne = args.includes("--hors-ligne");

function depotOrigine() {
  try {
    const url = execFileSync("git", ["remote", "get-url", "origin"], { cwd: racine, encoding: "utf8", stdio: "pipe" }).trim();
    const m = url.match(/github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?$/);
    if (m) return m[1];
  } catch { /* dépôt sans origine GitHub : valeur par défaut */ }
  return "Raphaelburnier/business-pipelines";
}

function etatPr({ depot, numero }) {
  try {
    const sortie = execFileSync("gh", ["pr", "view", String(numero), "--repo", depot, "--json", "state", "--jq", ".state"], { encoding: "utf8", stdio: "pipe", timeout: 30_000 });
    const etat = sortie.trim();
    return ["OPEN", "CLOSED", "MERGED"].includes(etat) ? etat : null;
  } catch {
    return null;
  }
}

const lire = (f) => require(path.join(racine, f));
const feuille = assemblerFeuille(lire("web/src/avenir/feuille.json"), lire("web/src/avenir/feuille-archive.json"));
const etat = etatFeuille(feuille, lire("web/src/avenir/objectifs.json"), depotOrigine());

const etatsPr = new Map();
if (!horsLigne) for (const { prs } of etat.fusionsAttendues) for (const r of prs) if (!etatsPr.has(cle(r))) etatsPr.set(cle(r), etatPr(r));
const { perimes, nonVerifies } = statutsPerimes(etat.fusionsAttendues, etatsPr);

const liste = (ids) => (ids.length ? ids.join(", ") : "aucune");
const places = PLAFOND_DEVELOPPEMENT - etat.developpement.length;
console.log(`Cadence 18.11 : ${etat.developpement.length}/${PLAFOND_DEVELOPPEMENT} étapes en développement (${liste(etat.developpement)}) ; ${places > 0 ? `${places} départ(s) possible(s)` : "aucun nouveau départ"}.`);
console.log(`Attribuables depuis le cockpit (cadrées, catalogue, dépendances faites) : ${liste(etat.attribuables)}.`);
console.log(`Cadrées, dépendances faites, hors catalogue (session interactive) : ${liste(etat.horsCatalogue)}.`);
console.log(`Cadrées, en attente d'une dépendance : ${etat.attenteDependance.length ? etat.attenteDependance.map((e) => `${e.id} (attend ${e.manquantes.join(", ")})`).join(" ; ") : "aucune"}.`);
console.log(`À faire sans cadrage, donc sans départ possible : ${etat.sansCadrage.length} étapes et ${etat.defautsSansCadrage.length} défauts.`);
console.log(`Fusions attendues : ${etat.fusionsAttendues.length}${horsLigne ? " (non vérifiées : --hors-ligne)" : ""}.`);
for (const p of perimes) console.log(`  PÉRIMÉ ${p.id} : ${p.raison}`);
for (const n of nonVerifies) console.log(`  NON VÉRIFIÉ ${n.id} : ${n.raison}`);
process.exitCode = perimes.length ? 1 : nonVerifies.length ? 2 : 0;
