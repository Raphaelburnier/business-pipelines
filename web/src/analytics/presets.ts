// Les vues préconfigurées de la page d'analyse. Chaque widget répond à une question ; le
// titre la pose, la métrique et la dimension y répondent.
import type { ConfigGraphique, Filtres, TableAnalyse } from "./api";

export type TypeGraphique = "ligne" | "barres" | "tableau" | "kpi";
export type Taille = "S" | "M" | "L";

export interface Widget {
  id: string;
  titre: string;
  table: TableAnalyse;
  metrique: string;
  x: string | null;
  serie?: string;
  graphique: TypeGraphique;
  taille: Taille;
  /** Filtres propres au widget, ajoutés aux filtres de la barre. */
  filtres?: Filtres;
  /** Ce que la donnée ne dit pas encore (source manquante, approximation). */
  note?: string;
  /** Vues personnelles (22.5) : texte libre et pastilles qui filtrent la vue. */
  description?: string;
  tags?: string[];
}

/** Widget d'une vue personnelle créé par une question au modèle local (22.5). */
export interface WidgetQuestion {
  id: string;
  type: "question";
  titre: string;
  question: string;
  config: ConfigGraphique;
  taille: Taille;
  description?: string;
  tags?: string[];
}

export type WidgetPerso = Widget | WidgetQuestion;

export const estQuestion = (w: WidgetPerso): w is WidgetQuestion => "type" in w && w.type === "question";

export type CleVue = "global" | "locaux" | "quota" | "fiabilite";

export interface Vue {
  cle: CleVue;
  libelle: string;
  widgets: Widget[];
}

const LOCAUX: Filtres = { provider: ["ollama", "local_pytorch", "local_lmstudio"] };
const NOTE_HARNESS = "Mesuré sur les appels Ollama du harness et de « Demander un graphique ». Le harness ne génère qu'un jeton : sa vitesse reste vide.";
const NOTE_VRAM = "Relevée par le collecteur du PC toutes les 15 minutes, quand un modèle Ollama est chargé.";
// Les sessions Claude Code et Codex comptent dans les tokens ; les taux et décomptes d'étapes ne lisent que les runs.
const NOTE_SESSIONS = "Inclut les sessions Claude Code et Codex du PC (collecteur 22.2).";

/** Une vue personnelle (22.4), gardée dans analytics-layouts.json ; widgets « question » depuis 22.5. */
export interface VuePerso {
  id: string;
  libelle: string;
  widgets: WidgetPerso[];
}

export const VUES: ReadonlyArray<Vue> = [
  {
    cle: "global",
    libelle: "Vue globale",
    widgets: [
      { id: "g-exec", titre: "Exécutions", table: "execution", metrique: "executions", x: null, graphique: "kpi", taille: "S" },
      { id: "g-1er", titre: "Succès au premier coup", table: "execution", metrique: "succes_premier_coup", x: null, graphique: "kpi", taille: "S" },
      { id: "g-rejet", titre: "Taux de rejet des contrôles", table: "gate", metrique: "taux_rejet", x: null, graphique: "kpi", taille: "S" },
      { id: "g-statut", titre: "Exécutions par statut", table: "execution", metrique: "executions", x: "temps", serie: "statut", graphique: "barres", taille: "L" },
      { id: "g-tokens-pipeline", titre: "Tokens par pipeline", table: "execution", metrique: "tokens_total", x: "pipeline", graphique: "barres", taille: "M" },
      { id: "g-rejet-controle", titre: "Où les contrôles rejettent", table: "gate", metrique: "taux_rejet", x: "gate", graphique: "barres", taille: "M" },
    ],
  },
  {
    cle: "locaux",
    libelle: "Modèles locaux",
    widgets: [
      { id: "l-part", titre: "Part des appels en local", table: "execution", metrique: "part_locale", x: null, graphique: "kpi", taille: "S" },
      { id: "l-vram", titre: "VRAM maximale", table: "execution", metrique: "vram_max", x: null, graphique: "kpi", taille: "S", filtres: LOCAUX, note: NOTE_VRAM },
      { id: "l-ttft", titre: "TTFT P95 des modèles locaux", table: "execution", metrique: "ttft_p95", x: null, graphique: "kpi", taille: "S", filtres: LOCAUX, note: NOTE_HARNESS },
      { id: "l-tok-s", titre: "Vitesse de génération par modèle", table: "execution", metrique: "tok_s_p50", x: "temps", serie: "modele", graphique: "ligne", taille: "L", filtres: LOCAUX, note: NOTE_HARNESS },
      { id: "l-part-temps", titre: "Part locale dans le temps", table: "execution", metrique: "part_locale", x: "temps", graphique: "ligne", taille: "M" },
      { id: "l-duree", titre: "Durée P95 par modèle", table: "execution", metrique: "duree_p95", x: "modele", graphique: "barres", taille: "M" },
    ],
  },
  {
    cle: "quota",
    libelle: "Quota et tokens",
    widgets: [
      { id: "q-tokens", titre: "Tokens consommés", table: "execution", metrique: "tokens_total", x: null, graphique: "kpi", taille: "S", note: NOTE_SESSIONS },
      { id: "q-arrets", titre: "Arrêts sur quota", table: "execution", metrique: "quota_atteint", x: null, graphique: "kpi", taille: "S" },
      { id: "q-cache", titre: "Tokens lus en cache", table: "execution", metrique: "tokens_cache_read", x: null, graphique: "kpi", taille: "S", note: "Mesuré sur les sessions du PC. Pour les runs, le moteur le compte dans l'entrée sans le séparer." },
      { id: "q-fenetres", titre: "Utilisation des fenêtres de quota", table: "quota", metrique: "utilisation_max", x: "temps", serie: "fenetre", graphique: "ligne", taille: "L" },
      { id: "q-source", titre: "Tokens par source", table: "execution", metrique: "tokens_total", x: "temps", serie: "source", graphique: "barres", taille: "L" },
      { id: "q-projet", titre: "Tokens par projet", table: "execution", metrique: "tokens_total", x: "projet", graphique: "barres", taille: "L" },
      { id: "q-modele-in", titre: "Tokens d'entrée par modèle", table: "execution", metrique: "tokens_in", x: "modele", graphique: "barres", taille: "M" },
      { id: "q-modele-out", titre: "Tokens de sortie par modèle", table: "execution", metrique: "tokens_out", x: "modele", graphique: "barres", taille: "M" },
    ],
  },
  {
    cle: "fiabilite",
    libelle: "Fiabilité outils et gates",
    widgets: [
      { id: "f-passage", titre: "Taux de passage des contrôles", table: "gate", metrique: "taux_passage", x: null, graphique: "kpi", taille: "S" },
      { id: "f-erreurs", titre: "Erreurs d'exécution", table: "execution", metrique: "erreurs", x: null, graphique: "kpi", taille: "S" },
      { id: "f-reprises", titre: "Reprises moyennes par contrôle", table: "gate", metrique: "retries_moy", x: null, graphique: "kpi", taille: "S" },
      { id: "f-rejets-temps", titre: "Contrôles par résultat", table: "gate", metrique: "controles", x: "temps", serie: "resultat", graphique: "barres", taille: "L" },
      { id: "f-rejet-gate", titre: "Taux de rejet par contrôle", table: "gate", metrique: "taux_rejet", x: "gate", graphique: "barres", taille: "M" },
      { id: "f-categories", titre: "Erreurs par catégorie", table: "execution", metrique: "erreurs", x: "erreur", graphique: "barres", taille: "M" },
      { id: "f-1er-pipeline", titre: "Succès au premier coup par pipeline", table: "execution", metrique: "succes_premier_coup", x: "pipeline", graphique: "tableau", taille: "M" },
      { id: "f-duree-gate", titre: "Durée P95 par contrôle", table: "gate", metrique: "duree_p95", x: "gate", graphique: "barres", taille: "M" },
    ],
  },
];
