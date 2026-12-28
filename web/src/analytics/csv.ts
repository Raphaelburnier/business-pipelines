// Téléchargement en CSV des données déjà affichées par un widget ou un graphique épinglé (22.4).
// Le fichier se construit dans le navigateur : il contient exactement ce que montre la carte,
// sans nouvel appel au serveur. Séparateur virgule, point décimal, lisible par pandas.read_csv.
import { dateCivile } from "../calendrier/semaine";
import type { Resultat } from "./api";

type Valeur = string | number | null | undefined;

function champ(v: Valeur): string {
  if (v === null || v === undefined) return "";
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function enCsv(colonnes: ReadonlyArray<string>, lignes: ReadonlyArray<ReadonlyArray<Valeur>>): string {
  return `${[colonnes.map(champ).join(","), ...lignes.map((l) => l.map(champ).join(","))].join("\n")}\n`;
}

/** Un nom de fichier sûr, tiré du titre de la carte et daté du jour civil à Zurich. */
export function nomFichier(titre: string, maintenant: number = Date.now()): string {
  const base = titre
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, 60)
    .replace(/-+$/, ""); // après la coupe, qui peut tomber sur un tiret
  return `${base || "donnees"}-${dateCivile(maintenant).date}.csv`;
}

export function telecharger(nom: string, contenu: string): void {
  const url = URL.createObjectURL(new Blob([contenu], { type: "text/csv;charset=utf-8" }));
  const lien = document.createElement("a");
  lien.href = url;
  lien.download = nom;
  document.body.appendChild(lien);
  lien.click();
  lien.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Les points d'un widget en lignes : axe, détail, valeur et nombre de mesures agrégées. */
export function csvResultat(r: Resultat): string {
  const valeur = r.metrique.unite ? `${r.metrique.libelle} (${r.metrique.unite})` : r.metrique.libelle;
  if (!r.x) return enCsv([valeur, "mesures"], [[r.total.valeur, r.total.n]]);
  const colonnes = [r.x.libelle, ...(r.serie ? [r.serie.libelle] : []), valeur, "mesures"];
  return enCsv(colonnes, r.points.map((p) => [p.x, ...(r.serie ? [p.serie] : []), p.valeur, p.n]));
}
