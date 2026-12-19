#!/usr/bin/env node
// Convertit les étapes ouvertes de la feuille de route en notes de tâche (module D).
//   node bin/feuille-vers-vault.js --vault <chemin>            à blanc : liste, n'écrit rien
//   node bin/feuille-vers-vault.js --vault <chemin> --ecrire   écrit les notes absentes
// Une note existante n'est jamais modifiée ni remplacée : la commande peut être rejouée.
const fs = require("fs");
const path = require("path");
const { DOSSIER, convertir } = require("../src/feuille-vers-vault");
const { porteLeTag, decouper } = require("../src/taches-vault-pc");

const lire = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, "../web/src/avenir", f), "utf8"));

/** Toutes les notes taguées du vault : un id déjà pris ailleurs que dans Tâches/ compte aussi. */
function notesTaguees(vault) {
  return fs.readdirSync(vault, { recursive: true })
    .map((f) => String(f).split(path.sep).join("/"))
    .filter((f) => f.endsWith(".md") && !f.split("/").some((m) => m.startsWith(".")))
    .flatMap((chemin) => {
      const texte = fs.readFileSync(path.join(vault, chemin), "utf8");
      if (!porteLeTag(texte)) return [];
      const m = /^id:\s*["']?(T-\d{4,6})["']?\s*$/m.exec(decouper(texte).frontmatter);
      return [{ chemin, id: m ? m[1] : null }];
    });
}

function main(args) {
  const i = args.indexOf("--vault");
  const vault = i >= 0 ? args[i + 1] : "";
  if (!vault || !fs.existsSync(path.join(vault, ".obsidian"))) throw new Error("--vault <chemin d'un vault Obsidian> attendu");
  const r = convertir({ feuille: lire("feuille.json"), archive: lire("feuille-archive.json"), dejaLa: notesTaguees(vault) });
  const ecrire = args.includes("--ecrire");
  // Avant la première écriture : un fichier sans le tag occupe peut-être déjà un nom prévu, et
  // l'échec au milieu du lot laisserait une conversion partielle.
  const occupes = r.notes.filter((n) => fs.existsSync(path.join(vault, n.chemin))).map((n) => n.chemin);
  if (occupes.length) throw new Error(`Rien n'est écrit : fichier(s) déjà présent(s) sans le tag cockpit/tache :\n${occupes.join("\n")}`);
  if (ecrire) fs.mkdirSync(path.join(vault, DOSSIER), { recursive: true });
  // Un chemin déjà occupé par un fichier non taggé est ignoré avant toute écriture, à blanc comme en écriture.
  const avertissements = [...r.avertissements];
  const notes = r.notes.filter((n) => {
    if (!fs.existsSync(path.join(vault, n.chemin))) return true;
    avertissements.push(`${n.chemin} existe déjà sans le tag cockpit : note ignorée`);
    return false;
  });
  for (const n of notes) {
    // « wx » : échoue si le fichier existe, au lieu de le remplacer.
    if (ecrire) fs.writeFileSync(path.join(vault, n.chemin), n.texte, { flag: "wx" });
    console.log(`${ecrire ? "écrite" : "à écrire"}  ${n.id}  ${n.chemin}`);
  }
  for (const a of avertissements) console.log(`attention  ${a}`);
  console.log(`${notes.length} note(s) ${ecrire ? "écrite(s)" : "à écrire"}, ${r.existantes.length} déjà présente(s), ${avertissements.length} avertissement(s).`);
}

if (require.main === module) {
  try { main(process.argv.slice(2)); } catch (err) { console.error(err.message); process.exitCode = 1; }
}

module.exports = { main };
