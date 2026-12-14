import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import { EchecRun } from "./EchecRun";
import type { EchecRun as Echec } from "../types";

vi.mock("../donnees/contexte", () => ({ useSource: () => ({ source: {} }) }));
vi.mock("./ControleExecution", () => ({ useCommande: vi.fn(() => null) }));

const echec: Echec = { noeud: "code", agent: "dev@3", runtime: "claude", modele: "sonnet", machine: "pc",
  message: "tests rouges", le: "2026-12-14T10:00:00Z", relancable: true };
const rendu = (run: Parameters<typeof EchecRun>[0]["run"]) => renderToStaticMarkup(createElement(EchecRun, { run }));

beforeEach(() => vi.clearAllMocks());

it("nomme l'étape, l'agent, le runtime et l'erreur, et propose la relance", () => {
  const html = rendu({ id: "r", statut: "failed", echec });
  expect(html).toContain("Bloqué à l&#x27;étape code (agent dev@3)");
  expect(html).toContain("claude · sonnet · pc");
  expect(html).toContain("tests rouges");
  expect(html).toContain("Relancer depuis le blocage");
});

it("n'offre pas la relance quand le serveur la refuse d'avance, et dit pourquoi", () => {
  const html = rendu({ id: "r", statut: "failed", echec: { ...echec, noeud: null, agent: null, relancable: false, motifNonRelancable: "Le blocage n'est pas dans une étape." } });
  expect(html).toContain("avant toute étape du pipeline");
  expect(html).not.toContain("Relancer depuis le blocage");
  expect(html).toContain("pas dans une étape");
});

it("ne s'affiche que pour un run en échec", () => {
  expect(rendu({ id: "r", statut: "running", echec })).toBe("");
  expect(rendu({ id: "r", statut: "failed" })).toBe("");
});
