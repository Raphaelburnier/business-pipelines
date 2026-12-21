import type { ContexteRunDiscussion, SelectionEquipe } from "./discussions";

const CLE = "marketing:contexte-run";
const stockage = (): Storage | null => { try { return typeof window === "undefined" ? null : window.sessionStorage; } catch { return null; } };
export function deposerContexteRun(contexte: ContexteRunDiscussion): void { try { stockage()?.setItem(CLE, JSON.stringify(contexte)); } catch { /* session indisponible */ } }
export function lireContexteRun(): ContexteRunDiscussion | null { try { const brut = stockage()?.getItem(CLE); return brut ? JSON.parse(brut) as ContexteRunDiscussion : null; } catch { return null; } }
export function oublierContexteRun(): void { try { stockage()?.removeItem(CLE); } catch { /* rien */ } }
export function appliquerContexteRun(contexte: ContexteRunDiscussion, actuel: { objectif: string; contenu: string }) {
  const conserveObjectif = Boolean(actuel.objectif);
  const conserveContenu = Boolean(actuel.contenu);
  return { participants: contexte.participants as SelectionEquipe[], absents: contexte.absents,
    objectif: conserveObjectif ? actuel.objectif : contexte.objectif,
    contenu: conserveContenu ? actuel.contenu : contexte.contenu,
    brouillonConserve: conserveObjectif || conserveContenu };
}
