import { describe, expect, it } from "vitest";
import { appliquerContexteRun, deposerContexteRun, lireContexteRun, oublierContexteRun } from "./discussion-run";
import type { ContexteRunDiscussion } from "./discussions";

const contexte: ContexteRunDiscussion = { run: { id: "r", projet: "p", pipeline: "p@1", statut: "running", noeud: null }, options: {} as never, participants: [{ membre: "a", llm: { via: "codex", model: "x" } }], absents: [{ membre: "b", nom: "B" }], objectif: "objectif", contenu: "contenu" };
describe("contexte de discussion depuis un run", () => {
  it("préremplit les champs vides et conserve strictement un brouillon", () => {
    expect(appliquerContexteRun(contexte, { objectif: "", contenu: "" })).toMatchObject({ objectif: "objectif", contenu: "contenu", participants: contexte.participants, absents: contexte.absents, brouillonConserve: false });
    expect(appliquerContexteRun(contexte, { objectif: "déjà", contenu: "texte" })).toMatchObject({ objectif: "déjà", contenu: "texte", brouillonConserve: true });
  });
  it("dépose, lit et oublie sans HTTP", () => {
    const data = new Map<string, string>();
    Object.defineProperty(globalThis, "window", { value: { sessionStorage: { setItem: (k: string, v: string) => data.set(k, v), getItem: (k: string) => data.get(k) ?? null, removeItem: (k: string) => data.delete(k) } }, configurable: true });
    deposerContexteRun(contexte); expect(lireContexteRun()?.run.id).toBe("r"); oublierContexteRun(); expect(lireContexteRun()).toBeNull();
  });
});
