// Tâches du vault Agentic OS (modules B et C de docs/SPEC-planning-vault.md) : ce que rend
// `GET /api/taches`, et les règles d'affichage du Planning, sans React pour être testées seules.

export type StatutTache = "a-faire" | "en-cours" | "fait";
export type PhaseTache = "developpement" | "fusion-attendue" | "recette-attendue" | "bloque";

export interface LancementTache {
  actif: boolean;
  runId: string | null;
  runStatut: string | null;
  commandeStatut: string | null;
  livraison: { statut: string; pr: number | null } | null;
}

export interface TacheVault {
  id: string;
  chemin: string;
  empreinte: string;
  idDansNote: boolean;
  titre: string;
  objectif: string;
  projet: string | null;
  priorite: number | null;
  depend: string[];
  fichiers: string[];
  criteres: string[];
  recette: boolean;
  statut: StatutTache | null;
  phase: PhaseTache | null;
  run: string | null;
  pr: number | null;
  anomalies: string[];
  horsCockpit: boolean;
  ecritureEnAttente: boolean;
  recuLe: string;
  lancement: LancementTache | null;
}

export type Teinte = "vert" | "orange" | "gris";

export interface Pastille {
  teinte: Teinte;
  libelle: string;
}

/** La pastille d'une tâche : 🟢 terminé, 🟠 en cours avec sa phase, ⚪ pas commencé. */
export function pastille(t: Pick<TacheVault, "statut" | "phase">): Pastille {
  if (t.statut === "fait") return { teinte: "vert", libelle: "Terminé" };
  if (t.statut === "en-cours") {
    const phase = t.phase === "fusion-attendue" ? "fusion attendue"
      : t.phase === "recette-attendue" ? "recette attendue"
        : t.phase === "bloque" ? "bloqué"
          : "développement";
    return { teinte: "orange", libelle: `En cours, ${phase}` };
  }
  return { teinte: "gris", libelle: "Pas commencé" };
}

export interface LotTaches {
  cle: string;
  libelle: string;
  total: number;
  ouvertes: number;
}

export const SANS_LOT = "sans-lot";

/** Regroupe les statuts sans changer l'ordre de priorité au sein de chaque groupe. */
export function rangStatut(statut: StatutTache | null): number {
  return statut === "en-cours" ? 0 : statut === "fait" ? 2 : 1;
}

export function parStatut<T extends { t: Pick<TacheVault, "statut">; i: number }>(a: T, b: T): number {
  return rangStatut(a.t.statut) - rangStatut(b.t.statut) || a.i - b.i;
}

/** Le lot d'une tâche, lu dans le numéro d'étape en tête du titre (« 18.12 · … » : lot 18). */
export function lotDe(t: Pick<TacheVault, "titre">): string {
  return /^(\d+)\.\d+\S* · /.exec(t.titre)?.[1] ?? SANS_LOT;
}

/** Les lots présents, par numéro, les tâches sans lot en dernier. Le nom vient du corps des notes. */
export function lotsDe(taches: readonly TacheVault[]): LotTaches[] {
  const lots = new Map<string, { nom: string | null; total: number; ouvertes: number }>();
  for (const t of taches) {
    const cle = lotDe(t);
    const lot = lots.get(cle) ?? { nom: null, total: 0, ouvertes: 0 };
    const annonce = /^Lot (\d+), (.+?)\.(?:\s|$)/m.exec(t.objectif);
    if (!lot.nom && annonce?.[1] === cle) lot.nom = annonce[2] ?? null;
    lot.total += 1;
    if (t.statut !== "fait") lot.ouvertes += 1;
    lots.set(cle, lot);
  }
  return [...lots]
    .sort(([a], [b]) => Number(a === SANS_LOT) - Number(b === SANS_LOT) || Number(a) - Number(b))
    .map(([cle, { nom, total, ouvertes }]) => ({
      cle, total, ouvertes, libelle: cle === SANS_LOT ? "Sans lot" : `Lot ${cle}${nom ? ` · ${nom}` : ""}`,
    }));
}

/** Déplace l'élément `de` à la position `vers` ; rend une nouvelle liste. */
export function deplacer<T>(liste: readonly T[], de: number, vers: number): T[] {
  if (de === vers || de < 0 || vers < 0 || de >= liste.length || vers >= liste.length) return [...liste];
  const copie = [...liste];
  const [element] = copie.splice(de, 1);
  copie.splice(vers, 0, element as T);
  return copie;
}

/**
 * Pourquoi « Lancer » est indisponible, ou null. Le serveur refait tous ces contrôles et
 * d'autres (agent PC, planificateur) : ici, on évite seulement un clic voué au refus.
 */
export function raisonNonLancable(t: TacheVault, parId: ReadonlyMap<string, TacheVault>): string | null {
  if (t.statut === "fait") return "Tâche terminée.";
  if (t.lancement?.actif) return "Un run est déjà actif.";
  // Bloquée avec un run : on relance ce run depuis son étape en échec (page Run), on n'en
  // ouvre pas un second. Bloquée sans run (départ refusé) : un nouveau lancement est permis.
  if (t.statut === "en-cours" && t.phase === "bloque" && t.run) return "Run en échec : relance-le depuis la page Run.";
  if (t.statut === "en-cours" && t.phase !== "bloque") return "Tâche déjà en cours.";
  if (!t.idDansNote) return "Id pas encore écrit dans la note.";
  if (t.anomalies.length) return `Frontmatter hors contrat : ${t.anomalies.join(" ; ")}.`;
  if (!t.objectif.trim()) return "Note sans corps : objectif vide.";
  if (!t.projet) return "Champ projet manquant.";
  if (!t.criteres.length) return "Aucun critère d'acceptation.";
  const nonFaites = t.depend.filter((d) => parId.get(d)?.statut !== "fait");
  if (nonFaites.length) return `Attend ${nonFaites.join(", ")}.`;
  return null;
}
