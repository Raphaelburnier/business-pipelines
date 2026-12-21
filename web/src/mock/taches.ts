// Tâches du vault dans la maquette : quelques notes fictives qui couvrent chaque pastille.
// L'ordre et les lancements vivent en mémoire, comme le ferait l'instantané du NAS.
import type { TacheVault } from "../donnees/taches";

const base = (id: string, priorite: number, titre: string): TacheVault => ({
  id, chemin: `Tâches/${titre}.md`, empreinte: id.replace("T-", "").padStart(64, "0"), idDansNote: true, titre,
  objectif: `Objectif de ${titre.toLowerCase()}.${/^\d+\./.test(titre) ? `\n\n## Lot\n\nLot ${titre.split(".")[0]}, Lot fictif au nom assez long pour déborder sur un petit écran. But.` : ""}`, projet: "business-pipelines", priorite, depend: [], fichiers: [],
  criteres: ["Les tests passent"], recette: true, statut: "a-faire", phase: null, run: null, pr: null, anomalies: [],
  horsCockpit: false, ecritureEnAttente: false, recuLe: "2026-12-14T10:00:00.000Z", lancement: null,
});

function tachesInitiales(): TacheVault[] {
  return [
    base("T-0001", 10, "1.1 · Page Planning branchée sur le vault"),
    { ...base("T-0002", 20, "2.1 · Flux SSE des tâches"), statut: "en-cours", phase: "developpement", run: "run-maquette-1",
      lancement: { actif: true, runId: "run-maquette-1", runStatut: "running", commandeStatut: "done", livraison: null } },
    { ...base("T-0003", 30, "1.2 · Relance depuis le blocage"), statut: "en-cours", phase: "fusion-attendue", run: "run-maquette-2", pr: 377 },
    { ...base("T-0004", 40, "2.2 · Synchronisation du vault"), statut: "en-cours", phase: "recette-attendue", run: "run-maquette-3", pr: 379 },
    { ...base("T-0005", 50, "1.3 · Migration de la feuille"), depend: ["T-0001"] },
    { ...base("T-0006", 60, "Règles des agents"), statut: "en-cours", phase: "bloque", run: "run-maquette-4" },
    { ...base("T-0007", 70, "Spec validée"), statut: "fait" },
  ];
}

export function tachesMaquette() {
  let taches = tachesInitiales();
  const ecouteurs = new Set<() => void>();
  const prevenir = () => ecouteurs.forEach((f) => f());
  const trouver = (id: string, empreinte: string) => {
    const t = taches.find((x) => x.id === id);
    if (!t) throw new Error(`La note ${id} n'est plus dans le vault.`);
    if (t.empreinte !== empreinte) throw new Error("La note a changé depuis son affichage : recharge le Planning.");
    return t;
  };
  return {
    async tachesVault() { return taches.map((t) => ({ ...t })); },
    ecouterTaches(surMaj: () => void) {
      ecouteurs.add(surMaj);
      return () => { ecouteurs.delete(surMaj); };
    },
    async ordonnerTaches(ordre: string[]) {
      const rang = new Map(ordre.map((id, i) => [id, (i + 1) * 10]));
      taches = taches.map((t) => (rang.has(t.id) ? { ...t, priorite: rang.get(t.id)! } : t)).sort((a, b) => (a.priorite ?? 1e9) - (b.priorite ?? 1e9));
      prevenir();
    },
    async lancerTache(id: string, empreinte: string) {
      trouver(id, empreinte);
      taches = taches.map((t) => (t.id === id ? { ...t, statut: "en-cours", phase: "developpement", ecritureEnAttente: true,
        lancement: { actif: true, runId: null, runStatut: null, commandeStatut: "pending", livraison: null } } : t));
      prevenir();
      return { commande: { id: `commande-${id}`, statut: "pending" }, pipeline: "Développement et revue" };
    },
    async validerRecette(id: string, empreinte: string) {
      trouver(id, empreinte);
      taches = taches.map((t) => (t.id === id ? { ...t, statut: "fait", phase: null } : t));
      prevenir();
    },
  };
}
