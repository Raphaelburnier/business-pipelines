// Les graphiques de la page d'analyse, en SVG comme ceux de Finance : un axe Y seul, une
// unité écrite, une infobulle au survol, et toujours une vue tableau en repli.
// Couleurs : sémantiques pour un statut (vert succès ou local, orange quota ou cloud, rouge
// échec ou rejet), catégorielles sinon, dans un ordre fixe qui suit l'entité et non son rang.
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { VIDE } from "../format";
import type { Point, Resultat } from "./api";

// Quatre teintes : le vert, l'orange et le rouge sont réservés aux statuts.
const PALETTE = Array.from({ length: 4 }, (_, i) => `var(--serie-${i + 1})`);
const AUTRE = "var(--color-douce)";
const SEMANTIQUE: Record<string, string> = {
  success: "var(--color-ok)",
  local: "var(--color-ok)",
  passé: "var(--color-ok)",
  quota: "var(--color-alerte)",
  cloud: "var(--color-alerte)",
  tool_error: "var(--color-danger)",
  timeout: "var(--color-danger)",
  gate_rejected: "var(--color-danger)",
  rejeté: "var(--color-danger)",
  cancelled: "var(--color-douce)",
};
const LIBELLES: Record<string, string> = {
  success: "succès",
  quota: "quota atteint",
  tool_error: "erreur d'outil",
  timeout: "délai dépassé",
  gate_rejected: "rejet de contrôle",
  cancelled: "annulé",
  cinq_heures: "fenêtre 5 h",
  sept_jours: "fenêtre 7 jours",
  moteur: "runs du moteur",
  claude_code: "Claude Code",
  codex: "Codex",
  ollama: "Ollama",
  session: "session",
  "sous-agent": "sous-agent",
  Total: "Total",
};
export const libelle = (v: string): string => LIBELLES[v] ?? v;

/** L'ordre connu (liste complète du schéma) ; à défaut, les séries du résultat par nom. */
const ordreEffectif = (ordre: ReadonlyArray<string>, toutes: string[]): ReadonlyArray<string> => (ordre.length ? ordre : [...toutes].sort());

export function couleur(serie: string, ordre: ReadonlyArray<string>): string {
  const semantique = SEMANTIQUE[serie];
  if (semantique) return semantique;
  const i = ordre.indexOf(serie);
  return i >= 0 && i < PALETTE.length ? (PALETTE[i] ?? AUTRE) : AUTRE;
}

const COMPACT = new Intl.NumberFormat("fr-CH", { notation: "compact", maximumFractionDigits: 1 });
const DECIMAL = new Intl.NumberFormat("fr-CH", { maximumFractionDigits: 1 });

export function formater(v: number | null, unite: string | null): string {
  if (v === null || !Number.isFinite(v)) return VIDE;
  switch (unite) {
    case "ms":
      if (v < 1000) return `${Math.round(v)} ms`;
      if (v < 60_000) return `${DECIMAL.format(v / 1000)} s`;
      return `${DECIMAL.format(v / 60_000)} min`;
    case "%":
      return `${DECIMAL.format(v)} %`;
    case "tokens":
      return `${COMPACT.format(v)} tokens`;
    case "Mo":
      return v >= 1024 ? `${DECIMAL.format(v / 1024)} Go` : `${Math.round(v)} Mo`;
    case null:
      return DECIMAL.format(v);
    default:
      // « 1 étape », « 0 exécution » : le pluriel français commence à 2.
      return `${v >= 10_000 ? COMPACT.format(v) : DECIMAL.format(v)} ${Math.abs(v) < 2 && /^\p{L}+s$/u.test(unite) ? unite.slice(0, -1) : unite}`;
  }
}

/** La valeur sans unité, pour les graduations : l'unité est écrite une fois, dans le titre de l'axe. */
function graduation(v: number, unite: string | null): string {
  if (unite === "ms") return formater(v, "ms");
  if (unite === "Mo") return formater(v, "Mo");
  return v >= 10_000 ? COMPACT.format(v) : DECIMAL.format(v);
}

export function libelleX(x: string, pas: "heure" | "jour" | "semaine" | null | undefined): string {
  if (!pas) return libelle(x);
  const d = new Date(pas === "heure" ? x : `${x}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return x;
  if (pas === "heure") return d.toLocaleString("fr-CH", { day: "numeric", month: "short", hour: "2-digit" });
  const jour = d.toLocaleDateString("fr-CH", { day: "numeric", month: "short", timeZone: "UTC" });
  return pas === "semaine" ? `sem. du ${jour}` : jour;
}

function borneHaute(max: number): number {
  if (max <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(max));
  const n = max / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

type Pas = "heure" | "jour" | "semaine" | null;

const ADDITIVES = new Set(["exécutions", "tokens", "étapes", "contrôles"]);
export const estAdditive = (unite: string | null): boolean => unite !== null && ADDITIVES.has(unite);

interface Series {
  xs: string[];
  series: string[];
  toutes: string[];
  masquees: number;
  valeur: (x: string, s: string) => Point | undefined;
}

/** Les axes du résultat ; au-delà de 4 séries, les plus faibles sont masquées et comptées. */
function organiser(r: Resultat): Series {
  const xs = [...new Set(r.points.map((p) => p.x))];
  if (r.x?.cle === "temps") xs.sort();
  const totaux = new Map<string, number>();
  for (const p of r.points) totaux.set(p.serie, (totaux.get(p.serie) ?? 0) + p.valeur);
  const toutes = [...totaux.keys()].sort((a, b) => (totaux.get(b) ?? 0) - (totaux.get(a) ?? 0));
  const series = toutes.slice(0, PALETTE.length);
  const index = new Map(r.points.map((p) => [`${p.x}\u0000${p.serie}`, p]));
  return { xs, series, toutes, masquees: toutes.length - series.length, valeur: (x, s) => index.get(`${x}\u0000${s}`) };
}

function Legende({ series, ordre }: { series: string[]; ordre: ReadonlyArray<string> }) {
  if (series.length < 2) return null;
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-douce">
      {series.map((s) => (
        <li key={s} className="inline-flex items-center gap-1.5">
          <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: couleur(s, ordre) }} />
          {libelle(s)}
        </li>
      ))}
    </ul>
  );
}

// Le SVG est dessiné à la largeur mesurée du conteneur, à l'échelle 1:1 : les textes gardent
// leur taille du téléphone à l'écran large, au lieu de grossir ou de fondre avec un viewBox fixe.
const H = 220;
const M = { g: 56, d: 12, h: 14, b: 26 };
const HAUTEUR = H - M.h - M.b;

function useLargeur(): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [largeur, setLargeur] = useState(640);
  useEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const observateur = new ResizeObserver(([entree]) => {
      if (entree) setLargeur(Math.max(240, Math.round(entree.contentRect.width)));
    });
    observateur.observe(element);
    return () => observateur.disconnect();
  }, []);
  return [ref, largeur];
}

function Axes({ W, max, unite, xs, pas, position }: { W: number; max: number; unite: string | null; xs: string[]; pas: Pas; position: (i: number) => number }) {
  const reperes = [0, max / 2, max];
  const indices = xs.length <= 3 ? xs.map((_, i) => i) : [0, Math.floor((xs.length - 1) / 2), xs.length - 1];
  return (
    <g className="text-[11px]" fill="var(--color-douce)">
      {reperes.map((v) => {
        const y = M.h + HAUTEUR * (1 - v / max);
        return (
          <g key={v}>
            <line x1={M.g} x2={W - M.d} y1={y} y2={y} stroke="var(--color-trait)" strokeWidth={1} />
            <text x={M.g - 6} y={y + 4} textAnchor="end">{graduation(v, unite)}</text>
          </g>
        );
      })}
      {indices.map((i) => (
        <text key={i} x={position(i)} y={H - 6} textAnchor={i === 0 && xs.length > 1 ? "start" : i === xs.length - 1 && xs.length > 1 ? "end" : "middle"}>
          {libelleX(xs[i] ?? "", pas)}
        </text>
      ))}
    </g>
  );
}

function Infobulle({ gauche, titre, lignes, unite, ordre }: { gauche: number; titre: string; lignes: { serie: string; valeur: number }[]; unite: string | null; ordre: ReadonlyArray<string> }) {
  return (
    <div
      role="status"
      className="pointer-events-none absolute top-2 z-10 min-w-36 rounded-md border border-trait-fort bg-surface px-2.5 py-1.5 text-xs shadow-[var(--ombre-pop)]"
      style={{ left: `${Math.min(Math.max(gauche, 0), 70)}%` }}
    >
      <p className="mb-1 font-medium text-encre">{titre}</p>
      {lignes.map((l) => (
        <p key={l.serie} className="flex items-center justify-between gap-3 text-douce">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="inline-block h-2 w-2 rounded-sm" style={{ background: couleur(l.serie, ordre) }} />
            {libelle(l.serie)}
          </span>
          <span className="tabular-nums text-encre">{formater(l.valeur, unite)}</span>
        </p>
      ))}
    </div>
  );
}

function Masquees({ n }: { n: number }) {
  return n > 0 ? <p className="text-xs text-douce">{n} série(s) plus faibles masquées ; la vue tableau les montre toutes.</p> : null;
}

export function Ligne({ r, ordre: connu }: { r: Resultat; ordre: ReadonlyArray<string> }) {
  const [ref, W] = useLargeur();
  const LARGEUR = W - M.g - M.d;
  const { xs, series, toutes, masquees, valeur } = useMemo(() => organiser(r), [r]);
  const ordre = ordreEffectif(connu, toutes);
  const [survol, setSurvol] = useState<number | null>(null);
  const max = borneHaute(Math.max(0, ...r.points.map((p) => p.valeur)));
  const position = (i: number) => M.g + (xs.length === 1 ? LARGEUR / 2 : (i * LARGEUR) / (xs.length - 1));
  const y = (v: number) => M.h + HAUTEUR * (1 - v / max);
  const xSurvol = survol === null ? null : xs[survol];
  return (
    <div className="flex flex-col gap-2">
      <Legende series={series} ordre={ordre} />
      <div ref={ref} className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${r.metrique.libelle} dans le temps`}>
          <Axes W={W} max={max} unite={r.metrique.unite} xs={xs} pas={r.x?.pas ?? null} position={position} />
          {series.map((s) => {
            let d = "";
            let plume = false;
            xs.forEach((x, i) => {
              const p = valeur(x, s);
              if (!p) {
                plume = false;
                return;
              }
              d += `${plume ? "L" : "M"}${position(i)},${y(p.valeur)} `;
              plume = true;
            });
            return <path key={s} d={d} fill="none" stroke={couleur(s, ordre)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />;
          })}
          {xs.length <= 16 &&
            series.flatMap((s) =>
              xs.map((x, i) => {
                const p = valeur(x, s);
                return p ? <circle key={`${s}-${x}`} cx={position(i)} cy={y(p.valeur)} r={4} fill={couleur(s, ordre)} stroke="var(--color-surface)" strokeWidth={2} /> : null;
              }),
            )}
          {survol !== null && <line x1={position(survol)} x2={position(survol)} y1={M.h} y2={M.h + HAUTEUR} stroke="var(--color-trait-fort)" strokeWidth={1} />}
          {xs.map((x, i) => {
            const pasX = xs.length === 1 ? LARGEUR : LARGEUR / (xs.length - 1);
            return (
              <rect key={x} x={position(i) - pasX / 2} y={M.h} width={pasX} height={HAUTEUR} fill="transparent" onMouseEnter={() => setSurvol(i)} onMouseLeave={() => setSurvol(null)} onClick={() => setSurvol(i)} />
            );
          })}
        </svg>
        {xSurvol !== undefined && xSurvol !== null && survol !== null && (
          <Infobulle
            gauche={(position(survol) / W) * 100 - 10}
            titre={libelleX(xSurvol, r.x?.pas)}
            lignes={series.flatMap((s) => {
              const p = valeur(xSurvol, s);
              return p ? [{ serie: s, valeur: p.valeur }] : [];
            })}
            unite={r.metrique.unite}
            ordre={ordre}
          />
        )}
      </div>
      <Masquees n={masquees} />
    </div>
  );
}

/** Colonnes empilées dans le temps (métrique additive seulement). */
export function Colonnes({ r, ordre: connu }: { r: Resultat; ordre: ReadonlyArray<string> }) {
  const [ref, W] = useLargeur();
  const LARGEUR = W - M.g - M.d;
  const { xs, series, toutes, masquees, valeur } = useMemo(() => organiser(r), [r]);
  const ordre = ordreEffectif(connu, toutes);
  const [survol, setSurvol] = useState<number | null>(null);
  const totaux = xs.map((x) => series.reduce((a, s) => a + (valeur(x, s)?.valeur ?? 0), 0));
  const max = borneHaute(Math.max(0, ...totaux));
  const pasX = LARGEUR / Math.max(1, xs.length);
  const largeur = Math.max(2, Math.min(28, pasX - 2));
  const position = (i: number) => M.g + pasX * i + pasX / 2;
  const h = (v: number) => (HAUTEUR * v) / max;
  const xSurvol = survol === null ? undefined : xs[survol];
  return (
    <div className="flex flex-col gap-2">
      <Legende series={series} ordre={ordre} />
      <div ref={ref} className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${r.metrique.libelle} par ${r.x?.libelle ?? "groupe"}`}>
          <Axes W={W} max={max} unite={r.metrique.unite} xs={xs} pas={r.x?.pas ?? null} position={position} />
          {xs.map((x, i) => {
            let base = M.h + HAUTEUR;
            return (
              <g key={x} opacity={survol === null || survol === i ? 1 : 0.55}>
                {series.map((s) => {
                  const v = valeur(x, s)?.valeur ?? 0;
                  if (v <= 0) return null;
                  const hauteur = h(v);
                  base -= hauteur;
                  // 2 px de surface entre deux segments : un liseré, pas un trou.
                  return <rect key={s} x={position(i) - largeur / 2} y={base} width={largeur} height={Math.max(1, hauteur - 2)} rx={2} fill={couleur(s, ordre)} />;
                })}
                <rect x={position(i) - pasX / 2} y={M.h} width={pasX} height={HAUTEUR} fill="transparent" onMouseEnter={() => setSurvol(i)} onMouseLeave={() => setSurvol(null)} onClick={() => setSurvol(i)} />
              </g>
            );
          })}
        </svg>
        {xSurvol !== undefined && survol !== null && (
          <Infobulle
            gauche={(position(survol) / W) * 100 - 10}
            titre={`${libelleX(xSurvol, r.x?.pas)} · total ${formater(totaux[survol] ?? 0, r.metrique.unite)}`}
            lignes={series.flatMap((s) => {
              const p = valeur(xSurvol, s);
              return p ? [{ serie: s, valeur: p.valeur }] : [];
            })}
            unite={r.metrique.unite}
            ordre={ordre}
          />
        )}
      </div>
      <Masquees n={masquees} />
    </div>
  );
}

/** Barres horizontales par catégorie : le nom à gauche, la valeur écrite au bout. */
export function Barres({ r, ordre: connu }: { r: Resultat; ordre: ReadonlyArray<string> }) {
  const { xs, series, toutes, valeur } = useMemo(() => organiser(r), [r]);
  const ordre = ordreEffectif(connu, toutes);
  const lignes = xs.slice(0, 12);
  const totaux = lignes.map((x) => series.reduce((a, s) => a + (valeur(x, s)?.valeur ?? 0), 0));
  const max = Math.max(...totaux, 0) || 1;
  const echelle = r.metrique.unite === "%" ? 100 : max;
  return (
    <div className="flex flex-col gap-2">
      <Legende series={series} ordre={ordre} />
      <ul className="flex flex-col gap-1.5">
        {lignes.map((x, i) => (
          <li key={x} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-2 text-xs" title={`${libelle(x)} : ${formater(totaux[i] ?? 0, r.metrique.unite)}`}>
            <span className="truncate text-douce">{libelle(x)}</span>
            <span className="flex h-3 overflow-hidden rounded-sm bg-carte">
              {series.map((s) => {
                const v = valeur(x, s)?.valeur ?? 0;
                return v > 0 ? <span key={s} className="h-full border-r-2 border-surface last:border-r-0" style={{ width: `${(v / echelle) * 100}%`, background: couleur(s, ordre) }} /> : null;
              })}
            </span>
            <span className="tabular-nums text-encre">{formater(totaux[i] ?? 0, r.metrique.unite)}</span>
          </li>
        ))}
      </ul>
      {xs.length > lignes.length && <p className="text-xs text-douce">{xs.length - lignes.length} autre(s) dans la vue tableau.</p>}
    </div>
  );
}

type Tri = { cle: "x" | "serie" | "valeur" | "n"; sens: 1 | -1 };

export function Tableau({ r }: { r: Resultat }) {
  const [tri, setTri] = useState<Tri>({ cle: r.x?.cle === "temps" ? "x" : "valeur", sens: r.x?.cle === "temps" ? 1 : -1 });
  const lignes = [...r.points].sort((a, b) => {
    const va = a[tri.cle];
    const vb = b[tri.cle];
    return (typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb))) * tri.sens;
  });
  const entete = (cle: Tri["cle"], texte: string, droite = false) => (
    <th scope="col" aria-sort={tri.cle === cle ? (tri.sens === 1 ? "ascending" : "descending") : "none"} className={`px-2 py-1.5 font-medium ${droite ? "text-right" : "text-left"}`}>
      <button type="button" className="cursor-pointer hover:text-encre" onClick={() => setTri((t) => ({ cle, sens: t.cle === cle ? (t.sens === 1 ? -1 : 1) : -1 }))}>
        {texte}
      </button>
    </th>
  );
  return (
    <div className="max-h-72 overflow-auto rounded-md border border-trait">
      <table className="w-full text-xs">
        <thead className="sticky top-0 bg-surface text-douce">
          <tr>
            {entete("x", r.x?.libelle ?? "Groupe")}
            {r.serie && entete("serie", r.serie.libelle)}
            {entete("valeur", `${r.metrique.libelle}${r.metrique.unite ? ` (${r.metrique.unite})` : ""}`, true)}
            {entete("n", "Mesures", true)}
          </tr>
        </thead>
        <tbody>
          {lignes.map((p) => (
            <tr key={`${p.x}-${p.serie}`} className="border-t border-trait">
              <td className="px-2 py-1 text-encre">{libelleX(p.x, r.x?.pas)}</td>
              {r.serie && <td className="px-2 py-1 text-douce">{libelle(p.serie)}</td>}
              <td className="px-2 py-1 text-right tabular-nums text-encre">{formater(p.valeur, r.metrique.unite)}</td>
              <td className="px-2 py-1 text-right tabular-nums text-douce">{p.n}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Kpi({ r }: { r: Resultat }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-3xl font-semibold tabular-nums text-encre">{formater(r.total.valeur, r.metrique.unite)}</p>
      <p className="text-xs text-douce">
        {r.metrique.libelle} · {r.total.n} mesure{r.total.n > 1 ? "s" : ""}
      </p>
    </div>
  );
}
