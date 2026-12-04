// Cartes d'action de la barre de recherche des runs (21.1) : ce que le serveur propose et ce
// que l'interface en affiche. Une carte ouvre un écran ; elle n'exécute rien.

export type IdCarte = "pause" | "echecs" | "decisions" | "livraisons";

/** La réponse de GET /api/decisions-rapides (src/decisions-rapides.js). */
export type PropositionRapide =
  | { etat: "desactive" }
  | { etat: "aucune"; fournisseur?: string }
  | { etat: "repli"; message: string }
  | { etat: "simulation"; message: string }
  | { etat: "carte"; fournisseur: string; carte: { id: IdCarte; titre: string; score: number; confiance: number } };

/** Où mène une carte : une adresse du cockpit, ou le tiroir Activité qui porte la pause. */
export type DestinationCarte = { type: "adresse"; href: string } | { type: "activite" };

const DESTINATIONS: Readonly<Record<string, DestinationCarte>> = {
  pause: { type: "activite" },
  echecs: { type: "adresse", href: "/run?statut=echecs" },
  decisions: { type: "adresse", href: "/decisions" },
  livraisons: { type: "adresse", href: "/systeme" },
};

/** Le serveur n'est interrogé qu'après une pause de frappe, et pour trois caractères au moins. */
export const ATTENTE_FRAPPE_MS = 400;
export const TEXTE_MIN = 3;
export const TEXTE_MAX = 500;

/** Le texte à soumettre, ou null s'il est trop court pour qu'une carte ait un sens. */
export function texteAInterroger(texte: string): string | null {
  const t = texte.trim();
  return t.length >= TEXTE_MIN ? t.slice(0, TEXTE_MAX) : null;
}

export interface AffichageRapide {
  carte: { id: IdCarte; titre: string; destination: DestinationCarte } | null;
  badge: string | null;
  message: string | null;
}

const RIEN: AffichageRapide = { carte: null, badge: null, message: null };

/** Ce que la barre affiche : une carte, le badge de simulation, un message de repli, ou rien. */
export function affichageRapide(p: PropositionRapide | null): AffichageRapide {
  if (!p) return RIEN;
  switch (p.etat) {
    case "carte": {
      // Une carte que ce front ne connaît pas (serveur plus récent) ne s'affiche pas.
      const destination = DESTINATIONS[p.carte.id];
      return destination ? { carte: { id: p.carte.id, titre: p.carte.titre, destination }, badge: null, message: null } : RIEN;
    }
    case "simulation":
      return { carte: null, badge: "Simulation", message: p.message };
    case "repli":
      return { carte: null, badge: null, message: p.message };
    default:
      return RIEN;
  }
}
