import { describe, expect, it } from "vitest";
import { confirmationLivraisonCourante, intervalleLivraison, modeleAApprouver } from "./livraison";

const cible = { cockpit: "a".repeat(40), moteur: "b".repeat(40), registre: "c".repeat(40) };

describe("confirmation de livraison", () => {
  it("accepte la même cible après une nouvelle lecture API", () => {
    expect(confirmationLivraisonCourante(cible, { ...cible })).toBe(true);
  });
  it.each(["cockpit", "moteur", "registre"] as const)("invalide une confirmation si %s change", (depot) => {
    expect(confirmationLivraisonCourante(cible, { ...cible, [depot]: "d".repeat(40) })).toBe(false);
  });
  it("refuse une confirmation ou une proposition absente", () => {
    expect(confirmationLivraisonCourante(null, cible)).toBe(false);
    expect(confirmationLivraisonCourante(cible, null)).toBe(false);
    expect(confirmationLivraisonCourante(cible, undefined)).toBe(false);
  });
  it("relit aussi la proposition au repos et accélère le suivi d'une livraison", () => {
    expect(intervalleLivraison(false)).toBe(10000);
    expect(intervalleLivraison(true)).toBe(2500);
  });
});

describe("modèle protégé à approuver", () => {
  const base = { enProduction: { ...cible }, disponible: cible, commits: { cockpit: [], moteur: [], registre: [] }, calculeeLe: "2026-12-10T12:00:00Z" };
  const modele = { empreinte: "e".repeat(64), fichiers: ["docker-compose.yaml"], approuve: false, revoque: false, diff: "+x", tronque: false, erreur: null };
  it("rend le modèle qui change et n'est pas encore approuvé", () => {
    expect(modeleAApprouver({ ...base, modele })).toEqual(modele);
  });
  it("ne demande rien quand le modèle est approuvé, absent ou inchangé", () => {
    expect(modeleAApprouver({ ...base, modele: { ...modele, approuve: true } })).toBeNull();
    expect(modeleAApprouver({ ...base, modele: null })).toBeNull();
    expect(modeleAApprouver(base)).toBeNull();
    expect(modeleAApprouver(null)).toBeNull();
  });
});
