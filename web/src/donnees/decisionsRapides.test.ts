import { describe, expect, it } from "vitest";
import { affichageRapide, texteAInterroger, type PropositionRapide } from "./decisionsRapides";

const carte = (id: string): PropositionRapide =>
  ({ etat: "carte", fournisseur: "ollama", carte: { id, titre: `Titre ${id}`, score: 0.9, confiance: 0.95 } }) as PropositionRapide;

describe("cartes d'action rapides", () => {
  it("n'interroge le serveur qu'à partir de trois caractères, texte borné", () => {
    expect(texteAInterroger("  ab ")).toBeNull();
    expect(texteAInterroger(" pause ")).toBe("pause");
    expect(texteAInterroger("x".repeat(600))).toHaveLength(500);
  });

  it("une carte actionnable mène à un écran existant, jamais à une action directe", () => {
    expect(affichageRapide(carte("echecs")).carte?.destination).toEqual({ type: "adresse", href: "/run?statut=echecs" });
    expect(affichageRapide(carte("decisions")).carte?.destination).toEqual({ type: "adresse", href: "/decisions" });
    expect(affichageRapide(carte("livraisons")).carte?.destination).toEqual({ type: "adresse", href: "/systeme" });
    expect(affichageRapide(carte("pause")).carte?.destination).toEqual({ type: "activite" });
  });

  it("une carte inconnue de ce front ne s'affiche pas", () => {
    expect(affichageRapide(carte("redemarrer-pod"))).toEqual({ carte: null, badge: null, message: null });
  });

  it("le fournisseur mock affiche le badge de simulation et aucune carte", () => {
    const vue = affichageRapide({ etat: "simulation", message: "Fournisseur de simulation." });
    expect(vue.carte).toBeNull();
    expect(vue.badge).toBe("Simulation");
    expect(vue.message).toBe("Fournisseur de simulation.");
  });

  it("repli : le message explicite du serveur, sans carte", () => {
    for (const message of ["Service de décision indisponible.", "L'arrêt d'urgence du harness est actif.", "Pas de réponse en 3 s."]) {
      expect(affichageRapide({ etat: "repli", message })).toEqual({ carte: null, badge: null, message });
    }
  });

  it("fonction éteinte ou aucune carte : rien ne s'affiche, la recherche reste seule", () => {
    const rien = { carte: null, badge: null, message: null };
    expect(affichageRapide(null)).toEqual(rien);
    expect(affichageRapide({ etat: "desactive" })).toEqual(rien);
    expect(affichageRapide({ etat: "aucune", fournisseur: "ollama" })).toEqual(rien);
  });
});
