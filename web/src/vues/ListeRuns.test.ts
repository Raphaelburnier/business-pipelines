import { expect, it } from "vitest";
import { dansGroupe, filtrerRuns, lireFiltre } from "./ListeRuns";

const runs = [
  { id: "a", statut: "running", projet: "p", pipeline: "x@1" },
  { id: "b", statut: "waiting_quota", projet: "p", pipeline: "x@1" },
  { id: "c", statut: "succeeded", projet: "p", pipeline: "x@1" },
  { id: "d", statut: "failed", projet: "p", pipeline: "x@1" },
  { id: "e", statut: "cancelled", projet: "p", pipeline: "x@1" },
] as const;

it("ne garde que deux vues : en cours, attentes comprises, et terminés, échecs compris", () => {
  const ids = (statut: Parameters<typeof dansGroupe>[1]) => runs.filter((r) => dansGroupe(r, statut)).map((r) => r.id);
  expect(ids("en-cours")).toEqual(["a", "b"]);
  expect(ids("termines")).toEqual(["c", "d", "e"]);
  expect(ids("echecs")).toEqual(["d"]);
  expect(filtrerRuns(runs, { statut: "tous", projet: "", texte: "" })).toHaveLength(5);
});

it("une ancienne adresse « en attente » ouvre les runs en cours", () => {
  expect(lireFiltre("?statut=en-attente").statut).toBe("en-cours");
  expect(lireFiltre("?statut=echecs").statut).toBe("echecs");
  expect(lireFiltre("?statut=inconnu").statut).toBe("tous");
});
