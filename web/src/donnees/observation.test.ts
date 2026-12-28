import { describe, expect, it } from "vitest";
import { bilanObservation, clicExige, observationPerimee } from "./observation";

const decision = (partiraitLe: string | null) => ({ cle: "x", part: false, motifs: [], reserves: [], partiraitLe });

describe("observation de la fusion et de la livraison automatiques", () => {
  it("compte les décisions des deux services et celles qui seraient parties", () => {
    const d = decision(null);
    expect(bilanObservation({
      livraison: { calculeeLe: "", decision: d, journal: [d, decision("2026-12-28T10:00:00Z")] },
      fusion: { calculeeLe: "", decisions: [], journal: [d] },
    })).toEqual({ total: 3, parties: 1 });
    expect(bilanObservation({ livraison: null, fusion: null })).toEqual({ total: 0, parties: 0 });
  });

  it("n'annonce un clic que si une règle l'exige", () => {
    const retenue = (...motifs: string[]) => clicExige({ ...decision(null), motifs });
    expect(retenue("hors de la plage 9 h à 20 h", "clic exigé : Dockerfile")).toBe(true);
    expect(retenue("règles absentes ou illisibles : clic exigé")).toBe(true);
    expect(retenue("la production est à jour")).toBe(false);
    expect(retenue("30 minutes d'opposition en cours")).toBe(false);
  });

  it("écarte une réponse vieille ou sans date", () => {
    const maintenant = Date.parse("2026-12-28T10:20:00Z");
    expect(observationPerimee("2026-12-28T10:15:00Z", maintenant)).toBe(false);
    expect(observationPerimee("2026-12-28T10:00:00Z", maintenant)).toBe(true);
    expect(observationPerimee("", maintenant)).toBe(true);
  });
});
