import { ErreurApi } from "../donnees/erreurs";
import type { VuePerso } from "./presets";

export type TableAnalyse = "execution" | "gate" | "quota";
export type Periode = "24h" | "7j" | "30j" | "tout";
export type CleFiltre = "pipeline" | "provider" | "modele" | "projet";
export type Filtres = Partial<Record<CleFiltre, string[]>>;

export interface Descripteur {
  cle: string;
  libelle: string;
  unite: string | null;
  masquee?: boolean;
}

export interface SchemaAnalyse {
  tables: Record<TableAnalyse, { libelle: string; dimensions: Descripteur[]; metriques: Descripteur[] }>;
  periodes: Periode[];
  valeurs: Record<"pipeline" | "provider" | "modele" | "source", string[]>;
  valeursDemo: Record<"pipeline" | "provider" | "modele" | "source", string[]>;
  volumes: { execution: number; gate: number; quota: number; demo: number };
  ingestion: { source: string; synchroLe: string | null; lignes: number; erreur: string | null }[];
  operateur: boolean;
}

export interface Demande {
  table: TableAnalyse;
  metrique: string;
  x: string | null;
  serie?: string | null;
  periode: Periode;
  filtres: Filtres;
  demo: boolean;
}

export interface Point {
  x: string;
  serie: string;
  valeur: number;
  n: number;
}

export interface Resultat {
  table: TableAnalyse;
  metrique: { cle: string; libelle: string; unite: string | null };
  x: { cle: string; libelle: string; pas: "heure" | "jour" | "semaine" | null } | null;
  serie: { cle: string; libelle: string } | null;
  periode: { cle: Periode; depuis: string | null };
  filtresIgnores?: string[];
  points: Point[];
  total: { valeur: number | null; n: number };
}

async function requete<T>(chemin: string, corps?: object, signal?: AbortSignal): Promise<T> {
  const reponse = await fetch(`/api/analytics/${chemin}`, {
    signal,
    method: corps ? "POST" : "GET",
    headers: corps ? { "Content-Type": "application/json" } : undefined,
    body: corps ? JSON.stringify(corps) : undefined,
  });
  const donnees = (await reponse.json().catch(() => ({}))) as { erreur?: unknown };
  if (!reponse.ok) throw new ErreurApi(typeof donnees.erreur === "string" ? donnees.erreur : `${reponse.status}`, reponse.status);
  return donnees as T;
}

export const lireSchema = (signal?: AbortSignal) => requete<SchemaAnalyse>("schema", undefined, signal);
export const interroger = (demande: Demande, signal?: AbortSignal) => requete<Resultat>("query", demande, signal);
export const synchroniser = () => requete<{ synchronisation: unknown }>("sync", {});
export const demo = (action: "charger" | "purger") => requete<Record<string, unknown>>("demo", { action });

// --- Question vers graphique (22.3) et export CSV ---------------------------------------------

export type TypeLibre = "kpi" | "barres" | "ligne" | "tableau";

export interface ConfigGraphique {
  sql: string;
  chartType: TypeLibre;
  title: string;
  xLabel: string;
  yLabel: string;
  unit: string | null;
}

export interface DonneesGraphique {
  colonnes: string[];
  lignes: Record<string, string | number | null>[];
  tronque: boolean;
}

/** Une configuration revalidée par le NAS : soit des données, soit la raison du refus. */
export interface GraphiqueValide {
  config: ConfigGraphique | null;
  donnees?: DonneesGraphique;
  refus?: string;
}

export interface EtatQuestion extends Partial<GraphiqueValide> {
  id: number;
  statut: "a_faire" | "en_cours" | "fait" | "echec" | "expire" | "abandonne";
  question: string;
  creeLe: string;
  finiLe: string | null;
  erreur: string | null;
  pcVuLe: string | null;
  modele?: string | null;
}

export interface Epingle extends GraphiqueValide {
  id: string;
  question: string;
  epingleLe: string;
}

export const demanderGraphique = (question: string) => requete<{ id: number }>("demander", { question });
export const lireQuestion = (id: number, signal?: AbortSignal) => requete<EtatQuestion>(`demande?id=${id}`, undefined, signal);
export const lireEpingles = (signal?: AbortSignal) => requete<{ epingles: Epingle[] }>("epingles", undefined, signal);
export const epingler = (demande: number) => requete<{ epingles: number }>("epingles", { action: "ajouter", demande });
export const retirerEpingle = (id: string) => requete<{ epingles: number }>("epingles", { action: "retirer", id });
export const urlExport = (table: TableAnalyse, periode: Periode, source = "") =>
  `/api/analytics/export?table=${table}&periode=${periode}${source ? `&source=${encodeURIComponent(source)}` : ""}`;

// --- Vues personnelles (22.4) -------------------------------------------------------------------

export const lireVuesPerso = (signal?: AbortSignal) => requete<{ vues: VuePerso[] }>("vues", undefined, signal);
export const enregistrerVue = (vue: VuePerso) => requete<{ vue: VuePerso; vues: VuePerso[] }>("vues", { action: "enregistrer", vue });
export const supprimerVue = (id: string) => requete<{ vues: VuePerso[] }>("vues", { action: "supprimer", id });
/** Données d'un widget « question » (22.5) : le NAS revalide et réexécute son SQL. */
export const lireDonneesWidget = (vue: string, widget: string, signal?: AbortSignal) =>
  requete<GraphiqueValide>(`vues/donnees?vue=${encodeURIComponent(vue)}&widget=${encodeURIComponent(widget)}`, undefined, signal);
