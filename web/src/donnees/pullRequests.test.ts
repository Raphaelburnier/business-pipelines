import { describe, expect, it } from "vitest";
import { texteRevue, type RevueArretee } from "./pullRequests";

const MAINTENANT = Date.parse("2026-12-24T10:00:00Z");
const revue = (r: Partial<RevueArretee>): RevueArretee => ({ etat: "attente", cause: "quota", repriseLe: "2026-12-24T12:01:00Z", relances: 0, max: 3, ...r });

describe("la revue Claude arrêtée", () => {
  it("dit pourquoi elle attend et qu'elle reprend seule", () => {
    expect(texteRevue(revue({}), MAINTENANT)).toMatch(/^Revue Claude en attente \(quota Claude épuisé\) : elle reprend seule jeudi/);
  });
  it("dit que la relance part quand l'heure est passée", () => {
    expect(texteRevue(revue({ repriseLe: "2026-12-24T09:59:00Z" }), MAINTENANT)).toContain("relance en cours");
  });
  it("demande une relance à la main après la dernière tentative", () => {
    expect(texteRevue(revue({ etat: "arretee", cause: "panne", repriseLe: null, relances: 3 }), MAINTENANT)).toContain("après 3 relances : à relancer à la main");
  });
});
