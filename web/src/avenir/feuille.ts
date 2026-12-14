// Feuille de route et défauts issus de l'audit du 17 octobre 2026 (rapport « Boucle agentique
// business pipelines »). Préfixes : AO = agent-orchestrator, BP = business-pipelines,
// REG = agent-registry, AS = agent-secrets. Les données et statuts sont dans feuille.json ;
// les étapes faites (lots ouverts compris) et les défauts faits passent dans
// feuille-archive.json au formatage. Ce module garde
// les types et la présentation. Mettre le suivi à jour avec ses preuves.
import objectifsAttribuables from "./objectifs.json";
import principale from "./feuille.json";
import archive from "./feuille-archive.json";
import { assemblerFeuille, creerCadreur, construireCadrage, LIBELLES_PHASE } from "../../../src/cadrage-lots.mjs";

const donnees: { lots: Lot[]; defauts: Defaut[] } = assemblerFeuille(principale, archive);

export type Statut = "a-faire" | "en-cours" | "fait";
export type Severite = "critique" | "haute" | "moyenne" | "basse";

export interface Cadrage {
  revision: number;
  criteres: string[];
  directives: string[];
  exclusions: string[];
  dependances: string[];
  cloture?: { fusionRequise?: boolean; recetteRequise?: boolean; motifDispenseRecette?: string };
}
export interface Suivi {
  phase: "a-faire" | "developpement" | "fusion-attendue" | "recette-attendue" | "bloque" | "clos";
  attente: string | null;
  preuves: Array<{ type: "verification" | "fusion" | "recette"; reference: string; revision: number; commit: string }>;
}

export interface Etape {
  id: string;
  titre: string;
  detail: string;
  fichiers: string[];
  statut: Statut;
  cadrage?: Cadrage;
  suivi?: Suivi;
  // Un risque motivé peut renforcer la revue, en plus du classement des chemins.
  raisonSensibilite?: string;
}

export interface Lot {
  id: string;
  titre: string;
  but: string;
  prerequis?: string;
  etapes: Etape[];
}

export interface Defaut {
  id: string;
  severite: Severite;
  titre: string;
  fichiers: string;
  correctif: string;
  statut: Statut;
  cadrage?: Cadrage;
  suivi?: Suivi;
}

const cadreur = creerCadreur(donnees, objectifsAttribuables);
const REVISION_OBJECTIFS = new Map(objectifsAttribuables.map((objectif) => [objectif.id, objectif.revision]));
const PROJET_OBJECTIFS = new Map(objectifsAttribuables.map((objectif) => [objectif.id, objectif.projet]));

export function estAttribuable(etape: Pick<Etape, "id" | "statut">): boolean {
  return etape.statut === "a-faire" && cadreur.blocage(etape.id) === null;
}

export function raisonPreparation(id: string): string | null {
  return cadreur.blocage(id)?.replace(/^Cadrage [^:]+ : /, "").replace(/^préparation requise, /, "") ?? null;
}

export function libelleSuivi(suivi?: Suivi): string | null {
  return suivi ? LIBELLES_PHASE[suivi.phase] : null;
}

export function cadrerEtape(etape: Etape | Defaut, spec: Record<string, unknown>) {
  return construireCadrage(etape, donnees.lots.find(l => l.etapes.some(e => e.id === etape.id)), spec);
}

export function revisionObjectif(id: string): number | null {
  return REVISION_OBJECTIFS.get(id) ?? null;
}

// Le dépôt système où l'objectif se traite. null : plusieurs dépôts, à faire hors du cockpit.
export function projetObjectif(id: string): string | null {
  return PROJET_OBJECTIFS.get(id) ?? null;
}

export const DATE_AUDIT = "2026-10-17";

// Classement éditorial validé le 22 octobre : il ne change pas la priorité des runs.
// Seul l'ordre des lots sert à l'affichage ; les textes servent aux agents qui choisissent
// une étape. Textes remis à jour le 13 décembre 2026 sur l'état réel, ordre inchangé.
// Les lots 14, 15, 16 et 20 ne sont pas encore classés : ils s'affichent après les autres.
// L'état calculé (cadence, étapes attribuables, statuts périmés) : node bin/etat-feuille.js.
export const PRIORITES = [
  {
    titre: "Confiner le PC et réduire le travail en cours",
    detail: "Revue du 16 novembre : bac à sable du PC (18.4) et plafond de trois étapes en développement (18.11) sont faits. Restent des recettes sur la version installée : proxy de sortie du runner (18.12, après sa livraison), durcissement des services du compose (18.13, un run complet sur cette version) et sortie garantie avant le plafond (18.26, sur un vrai run Claude).",
    lots: ["18"],
  },
  {
    titre: "Fiabiliser les runs",
    detail: "Seule la recette de 2.11 reste : retenir un appel Codex en plein run, puis reprendre le même run.",
    lots: ["2"],
  },
  {
    titre: "Sécuriser les fusions et les livraisons",
    detail: "Lot 0 clos et archivé.",
    lots: ["0"],
  },
  {
    titre: "Installer les garde-fous d'exploitation",
    detail: "Lot 4 clos et archivé.",
    lots: ["4"],
  },
  {
    titre: "Consolider les contrats et le pilotage",
    detail: "Recettes en attente : 1.3, 6.4, 10.4 et 10.6. 6.2 est bloquée sur la configuration protégée et la recette du relais de revue. À faire : 7.1, le catalogue (9.3 à 9.5) et le suivi des runs (10.2, 10.3, 10.5). Les lots 11 et 12 sont clos.",
    lots: ["1", "7", "6", "10", "9", "11", "12"],
  },
  {
    titre: "Étendre les métiers et simplifier l'interface",
    detail: "Branches métier pluggables à faire (3.6 à 3.8). La refonte UX (17) n'attend plus que la recette de 17.7. Les lots 8 et 13 sont clos.",
    lots: ["3", "8", "13", "17"],
  },
  {
    titre: "Activer l'autonomie supplémentaire",
    detail: "Superviseur et missions automatiques (5.1, 5.2) après la recette de 5.3 et la mise en service des lots sécurité, fiabilité et exploitation.",
    lots: ["5"],
  },
];

export const LOTS: Lot[] = donnees.lots as unknown as Lot[];

const ordreLots = PRIORITES.flatMap((priorite) => priorite.lots);
// Un futur lot absent du classement reste visible à la fin de la feuille.
const rangLot = (id: string) => ordreLots.includes(id) ? ordreLots.indexOf(id) : ordreLots.length;
const ordreExploitation = ["4.1", "4.4", "4.5", "4.3", "4.2"];
export const LOTS_PRIORISES = [...LOTS]
  .sort((a, b) => rangLot(a.id) - rangLot(b.id))
  .map((lot) => ({
    ...lot,
    etapes: [...lot.etapes].sort((a, b) =>
      Number(a.statut === "fait") - Number(b.statut === "fait") ||
      (lot.id === "4" ? ordreExploitation.indexOf(a.id) - ordreExploitation.indexOf(b.id) : 0)
    ),
  }));

export const DEFAUTS: Defaut[] = donnees.defauts as unknown as Defaut[];

export const SUGGESTIONS: string[] = [
  "Écrire la politique d'escalade (profondeur de missions dérivées, modèles de secours, tours cumulés) avant de coder le superviseur.",
  "Garder deux clics humains : fusion d'un fichier sensible et mise en production.",
  "Afficher dans la carte de livraison les commits auto-fusionnés depuis la dernière release.",
  "Ventiler le verdict des reviewers par critère d'acceptation.",
  "Faire des findings P2 et P3 une file de dette consultable avant d'en faire des missions automatiques.",
  "Séparer l'abonnement Claude de la CI de celui du poste local.",
  "Ouvrir une concurrence par projet quand le superviseur tournera.",
  "Retirer le chemin legacy marketing (orchestrator.js, pipelines/marketing.json) et le code eBay.",
];
