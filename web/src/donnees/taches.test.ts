import { describe, expect, it } from "vitest";
import { deplacer, pastille, raisonNonLancable, type TacheVault } from "./taches";
import { tachesMaquette } from "../mock/taches";

const t = (champs: Partial<TacheVault>): TacheVault => ({
  id: "T-0001", chemin: "Tâches/a.md", empreinte: "e", idDansNote: true, titre: "A", objectif: "Faire A", projet: "p",
  priorite: 10, depend: [], fichiers: [], criteres: ["ok"], recette: true, statut: "a-faire", phase: null, run: null, pr: null,
  anomalies: [], horsCockpit: false, ecritureEnAttente: false, recuLe: "2026-12-14T10:00:00Z", lancement: null, ...champs,
});

describe("pastille", () => {
  it("donne une teinte par statut et nomme la phase en cours", () => {
    expect(pastille({ statut: "fait", phase: null })).toEqual({ teinte: "vert", libelle: "Terminé" });
    expect(pastille({ statut: "en-cours", phase: "fusion-attendue" }).libelle).toBe("En cours, fusion attendue");
    expect(pastille({ statut: "en-cours", phase: "recette-attendue" }).teinte).toBe("orange");
    expect(pastille({ statut: null, phase: null })).toEqual({ teinte: "gris", libelle: "Pas commencé" });
  });
});

describe("deplacer", () => {
  it("déplace sans muter et ignore un indice hors liste", () => {
    const liste = ["a", "b", "c"];
    expect(deplacer(liste, 0, 2)).toEqual(["b", "c", "a"]);
    expect(deplacer(liste, 2, 0)).toEqual(["c", "a", "b"]);
    expect(deplacer(liste, 5, 0)).toEqual(liste);
    expect(liste).toEqual(["a", "b", "c"]);
  });
});

describe("raisonNonLancable", () => {
  const vide = new Map<string, TacheVault>();
  it("laisse lancer une note complète", () => expect(raisonNonLancable(t({}), vide)).toBeNull());
  it("refuse une note incomplète ou en attente d'une dépendance", () => {
    expect(raisonNonLancable(t({ criteres: [] }), vide)).toMatch(/critère/);
    expect(raisonNonLancable(t({ projet: null }), vide)).toMatch(/projet/);
    expect(raisonNonLancable(t({ idDansNote: false }), vide)).toMatch(/Id/);
    expect(raisonNonLancable(t({ depend: ["T-0002"] }), new Map([["T-0002", t({ id: "T-0002" })]]))).toMatch(/T-0002/);
    expect(raisonNonLancable(t({ depend: ["T-0002"] }), new Map([["T-0002", t({ id: "T-0002", statut: "fait" })]]))).toBeNull();
  });
  it("renvoie un run bloqué vers sa relance, mais relance un départ refusé", () => {
    expect(raisonNonLancable(t({ statut: "en-cours", phase: "bloque", run: "r1" }), vide)).toMatch(/page Run/);
    expect(raisonNonLancable(t({ statut: "en-cours", phase: "bloque" }), vide)).toBeNull();
    expect(raisonNonLancable(t({ statut: "en-cours", phase: "developpement" }), vide)).toMatch(/en cours/);
  });
});

describe("maquette", () => {
  it("réordonne par pas de 10, refuse une empreinte périmée et prévient les écouteurs", async () => {
    const m = tachesMaquette();
    let maj = 0;
    const arret = m.ecouterTaches(() => { maj++; });
    const avant = await m.tachesVault();
    await m.ordonnerTaches([avant[1]!.id, avant[0]!.id]);
    const apres = await m.tachesVault();
    expect(apres.slice(0, 2).map((x) => [x.id, x.priorite])).toEqual([[avant[1]!.id, 10], [avant[0]!.id, 20]]);
    await expect(m.lancerTache(avant[0]!.id, "perimee")).rejects.toThrow(/changé/);
    expect(maj).toBe(1);
    arret();
  });
});
