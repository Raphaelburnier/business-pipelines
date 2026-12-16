import { ErreurApi } from "../donnees/erreurs";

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
  valeurs: Record<"pipeline" | "provider" | "modele", string[]>;
  valeursDemo: Record<"pipeline" | "provider" | "modele", string[]>;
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
