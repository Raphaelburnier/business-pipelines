/** Une décision simulée (docs/SPEC-livraison-automatique.md, phase 1), écrite par le livreur ou le publieur. */
export interface DecisionObservee {
  cle: string | null;
  titre?: string;
  url?: string;
  part: boolean;
  motifs: string[];
  /** Conditions qui ne se vérifient pas encore : « partirait » reste sous réserve d'elles. */
  reserves: string[];
  premierLe?: string;
  /** Premier moment où toutes les conditions vérifiables étaient réunies. */
  partiraitLe?: string | null;
}

export interface EtatObservation {
  livraison: { calculeeLe: string; decision: DecisionObservee; journal: DecisionObservee[] } | null;
  fusion: { calculeeLe: string; decisions: DecisionObservee[]; journal: DecisionObservee[] } | null;
}

/** Au-delà, le service qui observe ne tourne plus : sa dernière réponse ne vaut plus rien. */
const PERIME_MS = 10 * 60_000;

export function observationPerimee(calculeeLe: string, maintenant: number): boolean {
  const age = maintenant - Date.parse(calculeeLe);
  return !Number.isFinite(age) || age > PERIME_MS;
}

/** Un clic n'est attendu que si une règle l'exige ; un délai ou « à jour » n'attend personne. */
export function clicExige(decision: DecisionObservee): boolean {
  return !decision.part && decision.motifs.some((m) => m.includes("clic exigé"));
}

/** Les décisions distinctes déjà observées, et celles qui seraient parties. */
export function bilanObservation(etat: EtatObservation): { total: number; parties: number } {
  const toutes = [...(etat.livraison?.journal ?? []), ...(etat.fusion?.journal ?? [])];
  return { total: toutes.length, parties: toutes.filter((d) => d.partiraitLe).length };
}
