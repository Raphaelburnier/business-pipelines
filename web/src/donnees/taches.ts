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
