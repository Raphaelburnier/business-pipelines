import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import * as carte from "./carte";
import { BRIQUES, ETAPES, HAUTEUR_BRIQUE, LARGEUR_BRIQUE, LIENS, PIPELINE, TRANSITIONS, ZONES } from "./carte";

const RACINE = resolve(__dirname, "../../..");

describe("carte du système", () => {
  it("ne relie que des briques et des étapes qui existent", () => {
    const briques = new Set(BRIQUES.map((b) => b.id));
    const etapes = new Set(ETAPES.map((e) => e.id));
    expect(briques.size).toBe(BRIQUES.length);
    expect(LIENS.flatMap((l) => [l.de, l.vers]).filter((id) => !briques.has(id))).toEqual([]);
    expect(TRANSITIONS.flatMap((t) => [t.de, t.vers]).filter((id) => !etapes.has(id))).toEqual([]);
  });

  it("garde chaque brique dans sa zone, sans recouvrement", () => {
    for (const b of BRIQUES) {
      const z = ZONES.find((zone) => zone.id === b.zone)!;
      expect(b.x >= z.x && b.x + LARGEUR_BRIQUE <= z.x + z.largeur && b.y >= z.y && b.y + HAUTEUR_BRIQUE <= z.y + z.hauteur, b.id).toBe(true);
      const dessus = BRIQUES.filter((a) => a !== b && Math.abs(a.x - b.x) < LARGEUR_BRIQUE && Math.abs(a.y - b.y) < HAUTEUR_BRIQUE);
      expect(dessus.map((a) => a.id), b.id).toEqual([]);
    }
  });

  // La page a déjà décrit pendant trois mois un système disparu : ces deux contrôles la
  // rattachent à ce qui est vraiment déployé.
  it("décrit exactement les services du compose", () => {
    const compose = readFileSync(resolve(RACINE, "docker-compose.yaml"), "utf8");
    const bloc = compose.split(/^services:\s*$/m)[1]!.split(/^\S/m)[0]!;
    const services = [...bloc.matchAll(/^ {2}([a-z][\w-]*):\s*$/gm)].map((m) => m[1]);
    expect(services.length).toBeGreaterThan(5);
    expect(BRIQUES.flatMap((b) => b.services ?? []).sort()).toEqual(services.sort());
  });

  it("déroule le pipeline des projets de développement", () => {
    const projets = resolve(RACINE, "projects");
    const versions = readdirSync(projets).flatMap((id) => {
      const fiche = JSON.parse(readFileSync(resolve(projets, id, "project.json"), "utf8")) as { pipelines?: Array<{ extends?: string }> };
      return (fiche.pipelines ?? []).map((p) => p.extends ?? "").filter((v) => v.startsWith("improve-app@"));
    });
    expect([...new Set(versions)]).toEqual([PIPELINE]);
  });

  it("ne publie ni adresse ni nom de machine du tailnet", () => {
    expect(JSON.stringify(carte)).not.toMatch(/\d{1,3}(\.\d{1,3}){3}|\.ts\.net/);
  });
});
