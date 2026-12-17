// Édition d'une vue personnelle (lot 22.4). Le brouillon reste dans la page jusqu'à
// « Enregistrer » ; le serveur revalide chaque widget et renvoie la raison d'un refus.
// Les déplacements passent par des boutons ↑ ↓ : pas de glisser-déposer, utilisable au doigt.
import { useState, type ReactNode } from "react";
import { Bouton } from "../composants/Bouton";
import { lireErreur } from "../donnees/erreurs";
import { enregistrerVue, type SchemaAnalyse, type TableAnalyse } from "./api";
import type { Taille, TypeGraphique, VuePerso, Widget } from "./presets";

const CHAMP = "h-9 rounded-md border border-trait bg-surface px-2 text-[16px] text-encre md:h-8 md:text-[13px]";
const GRAPHIQUES: ReadonlyArray<{ cle: TypeGraphique; libelle: string }> = [
  { cle: "kpi", libelle: "Nombre" },
  { cle: "barres", libelle: "Barres" },
  { cle: "ligne", libelle: "Courbe" },
  { cle: "tableau", libelle: "Tableau" },
];
const TAILLES: ReadonlyArray<Taille> = ["S", "M", "L"];
const MAX_WIDGETS = 24;

const nouvelId = () => (typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `w-${Date.now()}-${Math.random().toString(36).slice(2)}`);

function Champ({ libelle, children }: { libelle: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs text-douce">
      {libelle}
      {children}
    </label>
  );
}

function LigneWidget({ widget, schema, rang, total, onChange, onDeplacer, onSupprimer }: {
  widget: Widget;
  schema: SchemaAnalyse;
  rang: number;
  total: number;
  onChange: (w: Widget) => void;
  onDeplacer: (sens: -1 | 1) => void;
  onSupprimer: () => void;
}) {
  const table = schema.tables[widget.table];
  const metriques = table.metriques.filter((m) => !m.masquee);
  const dimensions = table.dimensions;
  const kpi = widget.graphique === "kpi";
  const maj = (partiel: Partial<Widget>) => onChange({ ...widget, ...partiel });

  function changerTable(cle: TableAnalyse) {
    const t = schema.tables[cle];
    const premiere = t.metriques.find((m) => !m.masquee)?.cle ?? "";
    // Les filtres propres et le détail ne valent que pour la table d'origine.
    onChange({ ...widget, table: cle, metrique: premiere, x: kpi ? null : "temps", serie: undefined, filtres: undefined });
  }

  return (
    <li className="flex flex-col gap-2 rounded-lg border border-trait bg-surface p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-douce">
          Widget {rang} sur {total}
        </span>
        <div className="flex gap-1">
          <Bouton taille="petit" variante="fantome" aria-label={`Monter « ${widget.titre} »`} disabled={rang === 1} onClick={() => onDeplacer(-1)}>
            ↑
          </Bouton>
          <Bouton taille="petit" variante="fantome" aria-label={`Descendre « ${widget.titre} »`} disabled={rang === total} onClick={() => onDeplacer(1)}>
            ↓
          </Bouton>
          <Bouton taille="petit" variante="fantome" onClick={onSupprimer}>
            Supprimer
          </Bouton>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <Champ libelle="Titre">
          <input className={CHAMP} value={widget.titre} maxLength={80} onChange={(e) => maj({ titre: e.target.value })} />
        </Champ>
        <Champ libelle="Données">
          <select className={CHAMP} value={widget.table} onChange={(e) => changerTable(e.target.value as TableAnalyse)}>
            {(Object.keys(schema.tables) as TableAnalyse[]).map((cle) => (
              <option key={cle} value={cle}>
                {schema.tables[cle].libelle}
              </option>
            ))}
          </select>
        </Champ>
        <Champ libelle="Métrique">
          <select className={CHAMP} value={widget.metrique} onChange={(e) => maj({ metrique: e.target.value })}>
            {metriques.map((m) => (
              <option key={m.cle} value={m.cle}>
                {m.libelle}
                {m.unite ? ` (${m.unite})` : ""}
              </option>
            ))}
          </select>
        </Champ>
        <Champ libelle="Graphique">
          <select
            className={CHAMP}
            value={widget.graphique}
            onChange={(e) => {
              const graphique = e.target.value as TypeGraphique;
              maj(graphique === "kpi" ? { graphique, x: null, serie: undefined } : { graphique, x: widget.x ?? "temps" });
            }}
          >
            {GRAPHIQUES.map((g) => (
              <option key={g.cle} value={g.cle}>
                {g.libelle}
              </option>
            ))}
          </select>
        </Champ>
        <Champ libelle="Dimension (axe)">
          <select className={CHAMP} value={widget.x ?? ""} disabled={kpi} onChange={(e) => maj({ x: e.target.value || null, serie: widget.serie === e.target.value ? undefined : widget.serie })}>
            <option value="">Aucune</option>
            {dimensions.map((d) => (
              <option key={d.cle} value={d.cle}>
                {d.libelle}
              </option>
            ))}
          </select>
        </Champ>
        <Champ libelle="Détail (séries)">
          <select className={CHAMP} value={widget.serie ?? ""} disabled={kpi || !widget.x} onChange={(e) => maj({ serie: e.target.value || undefined })}>
            <option value="">Aucun</option>
            {dimensions
              .filter((d) => d.cle !== "temps" && d.cle !== widget.x)
              .map((d) => (
                <option key={d.cle} value={d.cle}>
                  {d.libelle}
                </option>
              ))}
          </select>
        </Champ>
        <fieldset className="flex flex-col gap-1 text-xs text-douce">
          <legend className="mb-1">Taille</legend>
          <div className="flex w-fit overflow-hidden rounded-md border border-trait">
            {TAILLES.map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={widget.taille === t}
                onClick={() => maj({ taille: t })}
                className={`h-9 min-w-10 cursor-pointer px-3 text-[13px] md:h-8 ${widget.taille === t ? "bg-accent-doux text-encre" : "text-douce hover:text-encre"}`}
              >
                {t}
              </button>
            ))}
          </div>
        </fieldset>
        {widget.filtres && Object.keys(widget.filtres).length > 0 && (
          <p className="self-end text-xs text-douce">
            Filtre propre gardé :{" "}
            {Object.entries(widget.filtres)
              .map(([cle, v]) => `${cle} = ${(v ?? []).join(", ")}`)
              .join(" ; ")}
          </p>
        )}
      </div>
    </li>
  );
}

export function EditeurVue({ vue, schema, apercu, onEnregistree, onAnnuler }: {
  vue: VuePerso;
  schema: SchemaAnalyse;
  apercu: (widgets: Widget[]) => ReactNode;
  onEnregistree: (vue: VuePerso) => void;
  onAnnuler: () => void;
}) {
  const [brouillon, setBrouillon] = useState<VuePerso>(vue);
  const [erreur, setErreur] = useState<unknown>(null);
  const widgets = brouillon.widgets;
  const changerWidgets = (liste: Widget[]) => setBrouillon((b) => ({ ...b, widgets: liste }));

  function deplacer(i: number, sens: -1 | 1) {
    const j = i + sens;
    if (j < 0 || j >= widgets.length) return;
    const liste = [...widgets];
    const [deplace] = liste.splice(i, 1);
    if (!deplace) return;
    liste.splice(j, 0, deplace);
    changerWidgets(liste);
  }

  function ajouter() {
    changerWidgets([...widgets, { id: nouvelId(), titre: "Nouveau widget", table: "execution", metrique: "executions", x: "temps", graphique: "barres", taille: "M" }]);
  }

  async function enregistrer() {
    setErreur(null);
    try {
      const { vue: enregistree } = await enregistrerVue(brouillon);
      onEnregistree(enregistree);
    } catch (err) {
      setErreur(err);
    }
  }

  return (
    <section aria-label="Modifier la vue" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-2 rounded-xl border border-trait bg-surface p-3">
        <Champ libelle="Nom de la vue">
          <input className={`${CHAMP} min-w-56`} value={brouillon.libelle} maxLength={40} onChange={(e) => setBrouillon((b) => ({ ...b, libelle: e.target.value }))} />
        </Champ>
        <div className="ml-auto flex flex-wrap gap-2">
          <Bouton variante="fantome" onClick={onAnnuler}>
            Annuler
          </Bouton>
          <Bouton variante="primaire" libelleEnCours="Enregistrement…" onClick={enregistrer}>
            Enregistrer
          </Bouton>
        </div>
        {erreur !== null && (
          <p role="alert" className="w-full rounded-md border border-danger bg-danger-fond px-3 py-2 text-[13px] text-encre">
            Vue non enregistrée : {lireErreur(erreur).message}
          </p>
        )}
      </div>
      <ol className="flex flex-col gap-2">
        {widgets.map((w, i) => (
          <LigneWidget
            key={w.id}
            widget={w}
            schema={schema}
            rang={i + 1}
            total={widgets.length}
            onChange={(nouveau) => changerWidgets(widgets.map((x, j) => (j === i ? nouveau : x)))}
            onDeplacer={(sens) => deplacer(i, sens)}
            onSupprimer={() => changerWidgets(widgets.filter((_, j) => j !== i))}
          />
        ))}
      </ol>
      <div>
        <Bouton disabled={widgets.length >= MAX_WIDGETS} onClick={ajouter}>
          Ajouter un widget
        </Bouton>
        {widgets.length >= MAX_WIDGETS && <span className="ml-2 text-xs text-douce">{MAX_WIDGETS} widgets au plus.</span>}
      </div>
      {widgets.length > 0 && (
        <>
          <h2 className="text-sm font-semibold text-encre">Aperçu</h2>
          {apercu(widgets)}
        </>
      )}
    </section>
  );
}
