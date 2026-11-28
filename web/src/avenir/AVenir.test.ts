import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AVenir, SuiviPersistant, construireSpecAttribution, expliquerConflitAttribution } from "./AVenir";
import { LOTS, cadrerEtape, estAttribuable, projetObjectif } from "./feuille";
import type { AttributionAvenir } from "../donnees/source";
import type { Topologie } from "../types";
import type { Objectif } from "../calendrier/api";

vi.mock("../donnees/contexte", () => ({
  useSource: () => ({ source: { proposerPlan: vi.fn(), lancerPlan: vi.fn() } }),
  useCharge: vi.fn(),
}));
import { useCharge } from "../donnees/contexte";

const toutesLesEtapes = LOTS.flatMap((lot) => lot.etapes);
const avecCadrage = (e: typeof toutesLesEtapes[number]) => ({ ...e, statut: "a-faire" as const,
  cadrage: { revision: 1, criteres: ["Le résultat synthétique est vérifié."], directives: [], exclusions: [], dependances: [], cloture: {} },
  suivi: { phase: "a-faire" as const, attente: null, preuves: [] } });

const topo = { projets: [{ id: "demo", nom: "Projet démo", aFiche: true, pipelines: ["dev@1"] }] } as unknown as Topologie;
const attribution: AttributionAvenir = {
  objectif: { id: "5.2", revision: 1 }, commandeId: "cmd-12345678", runId: "run-12345678", projetId: "demo",
  agent: { id: "sacha", nom: "Sacha", llm: { via: "codex", model: "gpt-5.6" } }, statut: "running",
  creeLe: "2026-10-19T00:00:00.000Z", raison: null, livraison: null,
};

const tacheFinance: Objectif = {
  id: "00000000-0000-4000-8000-000000000009", revision: 2, projectId: "finance", titre: "Revue hebdomadaire du portefeuille", priority: "haute", source: "calendar",
  date: "2026-10-26", heure: "07:30", repetition: "weekly", active: true, nextAt: "2026-10-26T06:30:00.000Z", criteres: ["Note de synthèse produite"], occurrences: [],
  brouillon: { projectId: "finance", graph: { name: "finance-research", title: "Recherche Finance", nodes: [] }, assignments: {}, baseRef: "finance-research@2" },
};

describe("attribution depuis À venir", () => {
  beforeEach(() => {
    vi.mocked(useCharge).mockReset();
    vi.mocked(useCharge)
      .mockReturnValueOnce({ donnees: [attribution], erreur: null } as never)
      .mockReturnValueOnce({ donnees: topo, erreur: null } as never)
      .mockReturnValueOnce({ donnees: [tacheFinance], erreur: null } as never);
  });

  it("n'affiche l'action que pour les objectifs attribuables et montre l'assignation active", () => {
    const html = renderToStaticMarkup(createElement(AVenir));
    const actions = (html.match(/>Attribuer<\/button>/g) ?? []).length;
    expect(actions).toBe(toutesLesEtapes.filter((e) => estAttribuable(e) && projetObjectif(e.id) && e.id !== attribution.objectif.id).length);
    expect(html).toContain("Sacha");
    expect(html).toContain("Projet démo");
    expect(html).toContain("Run run-1234");
    expect(html).toContain("en cours");
  });

  it("ne propose le dépôt et le bouton Planifier que pour le catalogue exécutable", () => {
    const html = renderToStaticMarkup(createElement<NonNullable<Parameters<typeof AVenir>[0]>>(AVenir, { onPlanifier: vi.fn() }));
    const lignes = [...html.matchAll(/<li id="av-etape-([^"]+)" draggable="(true|false)"[\s\S]*?<\/li>/g)];
    expect(lignes.length).toBeGreaterThan(0);
    for (const [ligne, id, draggable] of lignes) {
      const etape = toutesLesEtapes.find(e => e.id === id);
      if (draggable === "true") expect(etape && estAttribuable(etape), id).toBeTruthy();
      if (id === "14.7") {
        expect(draggable).toBe("false");
        expect(ligne).toContain("Préparation requise");
        expect(ligne).not.toContain("task-poignee");
        expect(ligne).not.toContain(">Planifier</button>");
      }
      if (id === "3.6") { expect(ligne).not.toContain(">Planifier</button>"); expect(ligne).toContain("cadrage manquant"); }
    }
    expect(html).toContain('id="av-etape-14.7"');
  });

  it("prépare la référence, le projet et les critères sans exclure Claude ni Codex", () => {
    const etape = avecCadrage(toutesLesEtapes.find((e) => e.id === "4.3")!);
    const spec = construireSpecAttribution(etape, "business-pipelines", ["Revue faite"]);
    expect(spec.projectId).toBe("business-pipelines");
    expect(spec.contexte).toEqual({ _roadmapObjective: { id: "4.3", revision: 1 } });
    expect(spec.runtimesExclus).toEqual(["omniroute"]);
    expect(spec.criteres).toEqual(["Le résultat synthétique est vérifié.", "Revue faite"]);
    expect(spec.exigences).toEqual(["revue-securite"]);
    expect(spec.document).toContain("Fichier protégé annoncé : BP bin/cockpit.js:590-592.");
  });

  it("transmet la revue de sécurité pour un chemin protégé ou un risque motivé", () => {
    for (const id of ["2.6", "4.3", "11.5"]) {
      const etape = avecCadrage(toutesLesEtapes.find((e) => e.id === id)!);
      expect(construireSpecAttribution(etape, "business-pipelines", ["Vérifié"]).exigences, id).toEqual(["revue-securite"]);
    }
    const presentation = avecCadrage(toutesLesEtapes.find((e) => e.id === "13.1")!);
    expect(construireSpecAttribution(presentation, "business-pipelines", ["Vérifié"]).exigences).toEqual([]);
    const planification = avecCadrage(toutesLesEtapes.find((e) => e.id === "11.5")!);
    expect(construireSpecAttribution(planification, "business-pipelines", ["Vérifié"]).document).toContain("Planifier une tâche autorise un lancement différé.");
  });

  it("affiche la provenance du badge et le contrôle séparé de la fusion", () => {
    const html = renderToStaticMarkup(createElement(AVenir));
    const fichierProtegeVisible = toutesLesEtapes.filter(e => e.statut !== "fait")
      .flatMap(e => e.fichiers).find(f => f.includes("Dockerfile") || f.includes(".github/"));
    expect(fichierProtegeVisible).toBeDefined();
    expect(html).toContain(`Fichier protégé annoncé : ${fichierProtegeVisible}.`);
    expect(html).toContain("Risque signalé dans le cadrage : Publier un pipeline modifie les actions que le moteur peut exécuter.");
    expect(html).toContain("La fusion explicite dépend des fichiers réellement modifiés.");
  });

  it("réunit tâches projet, fix et fonctionnalités système avec leurs filtres", () => {
    const html = renderToStaticMarkup(createElement(AVenir));
    expect(html).toContain("Revue hebdomadaire du portefeuille");
    expect(html).toContain("Prochain départ le 26 oct. 2026, 07:30");
    expect(html).toContain("chaque semaine");
    for (const libelle of ["Tâches projet", "Fonctionnalités système", "Fix", "Nouvelle tâche projet"]) expect(html).toContain(libelle);
    expect(html).toContain('aria-label="Filtrer par projet"');
    expect(html).toContain('option value="systeme"');
    expect(html).toContain('value="croissant" selected=""');
    const lots = [...html.matchAll(/id="av-lot-(\d+)"/g)].map(m => Number(m[1]));
    expect(lots).toEqual([...lots].sort((a,b) => a-b));
  });

  it("masque le fix livré de 7.3 et affiche le badge actif du lot", () => {
    const html = renderToStaticMarkup(createElement(AVenir));
    expect(html).not.toContain('id="av-etape-O2"');
    const ligne = html.match(/<li id="av-etape-5\.2"[\s\S]*?<\/li>/)?.[0];
    expect(ligne).toBeDefined();
    expect(ligne).toContain('class="av-statut en-cours"');
    expect(ligne).not.toContain('class="av-statut a-faire"');
  });

  it("explique un conflit de réservation concurrente", () => {
    expect(expliquerConflitAttribution("OBJECTIF_OCCUPE")).toMatch(/pris par un autre run/);
    expect(expliquerConflitAttribution("réseau hors ligne")).toBe("réseau hors ligne");
  });
});

it("permet de renforcer manuellement une tâche non sensible et retire le renommage 11.1", () => {
  const presentation = avecCadrage(toutesLesEtapes.find((e) => e.id === "13.1")!);
  expect(construireSpecAttribution(presentation, "business-pipelines", ["Vérifié"], true).exigences).toEqual(["revue-securite"]);
  expect(toutesLesEtapes.some((e) => e.id === "11.1")).toBe(false);
  expect(LOTS.find((l) => l.id === "11")?.titre).toContain("TaskBoard");
});


it("affiche les phases persistantes et garde les anciennes tâches non cadrées visibles sans départ", () => {
  const html = renderToStaticMarkup(createElement(AVenir));
  expect(html).toContain("Phase :");
  expect(html).toContain("Critères de fin et dépendances");
  expect(html).toContain('id="av-etape-3.6" draggable="false"');
});

it.each(["Attribuer", "Calendrier"])("%s conserve les critères canoniques, le but et la fin du détail long", (parcours) => {
  const fin = "FIN DU DÉTAIL À CONSERVER";
  const e = avecCadrage({ ...toutesLesEtapes[0]!, detail: "x".repeat(1100) + fin });
  e.cadrage.criteres = ["Premier résultat attendu.", "Deuxième résultat attendu."];
  const supplement = "Résultat supplémentaire demandé.";
  const spec = parcours === "Attribuer"
    ? construireSpecAttribution(e, "business-pipelines", [supplement])
    : cadrerEtape(e, { projectId: "business-pipelines", criteres: [supplement] });
  // Une égalité entre deux sorties également amputées ne prouve pas le contrat.
  expect(spec.criteres, parcours).toEqual([...e.cadrage.criteres, supplement]);
  expect(spec.document, parcours).toContain(e.detail);
  expect(spec.document, parcours).toContain(fin);
  expect(spec.document, parcours).toContain(LOTS[0]!.but);
});


it("distingue fusion, recette et blocage avec sa raison", () => {
  for (const [phase, libelle] of [["fusion-attendue", "Fusion attendue"], ["recette-attendue", "Recette attendue"], ["bloque", "Bloqué"]] as const) {
    const attente = phase === "bloque" ? "Attente de la livraison opérateur." : null;
    const html = renderToStaticMarkup(createElement(SuiviPersistant, { suivi: { phase, attente, preuves: [] } }));
    expect(html).toContain(libelle);
    if (attente) expect(html).toContain(attente);
  }
});
