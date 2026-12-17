// La page Analyse (lot 22.1) : des vues préconfigurées sur la base `telemetry.db` du
// cockpit. Une barre de filtres commune, des onglets de vues, une grille de widgets. Chaque
// widget pose sa question au serveur ; le serveur ne connaît que des clés de sa liste blanche.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Bouton } from "../composants/Bouton";
import { Carte } from "../composants/Carte";
import { EtatErreur, EtatVide, Squelette } from "../composants/Etats";
import { Onglets } from "../composants/Onglets";
import { lireErreur } from "../donnees/erreurs";
import { depuis } from "../format";
import { demo, interroger, lireSchema, synchroniser, urlExport, type Filtres, type Periode, type Resultat, type SchemaAnalyse, type TableAnalyse } from "./api";
import { Demander, Epingles } from "./Demander";
import { Barres, Colonnes, estAdditive, Kpi, Ligne, Tableau } from "./graphiques";
import { VUES, type CleVue, type Taille, type Widget } from "./presets";
import "./analytics.css";

const PERIODES: ReadonlyArray<{ cle: Periode; libelle: string }> = [
  { cle: "24h", libelle: "24 h" },
  { cle: "7j", libelle: "7 jours" },
  { cle: "30j", libelle: "30 jours" },
  { cle: "tout", libelle: "Tout" },
];
const TAILLES: Record<Taille, string> = { S: "md:col-span-2", M: "md:col-span-3", L: "md:col-span-6" };

interface Controle {
  periode: Periode;
  pipeline: string;
  provider: string;
  modele: string;
  demo: boolean;
}

type Onglet = CleVue | "epingles";
const ONGLETS: ReadonlyArray<{ cle: Onglet; libelle: string }> = [...VUES.map((v) => ({ cle: v.cle, libelle: v.libelle })), { cle: "epingles", libelle: "Épinglés" }];
const EXPORTS: ReadonlyArray<{ table: TableAnalyse; libelle: string }> = [
  { table: "execution", libelle: "Exécutions" },
  { table: "gate", libelle: "Contrôles" },
  { table: "quota", libelle: "Quota" },
];

function lireVue(): Onglet {
  const v = new URLSearchParams(window.location.search).get("vue");
  return ONGLETS.some((x) => x.cle === v) ? (v as Onglet) : "global";
}

function fusionner(controle: Controle, propres: Filtres | undefined): Filtres {
  const f: Filtres = { ...(propres ?? {}) };
  if (controle.pipeline) f.pipeline = [controle.pipeline];
  // Un filtre de la barre restreint celui du widget, il ne l'élargit jamais.
  if (controle.provider) f.provider = propres?.provider && !propres.provider.includes(controle.provider) ? ["__aucun__"] : [controle.provider];
  if (controle.modele) f.modele = [controle.modele];
  return f;
}

function SelectFiltre({ libelle, valeur, options, onChange }: { libelle: string; valeur: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-douce">
      {libelle}
      <select value={valeur} onChange={(e) => onChange(e.target.value)} className="h-8 min-w-36 rounded-md border border-trait bg-surface px-2 text-[13px] text-encre">
        <option value="">Tous</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  );
}

function WidgetCarte({ widget, controle, ordre, version }: { widget: Widget; controle: Controle; ordre: (dimension: string | undefined) => ReadonlyArray<string>; version: number }) {
  const [resultat, setResultat] = useState<Resultat | null>(null);
  const [erreur, setErreur] = useState<unknown>(null);
  const [tableau, setTableau] = useState(widget.graphique === "tableau");
  const filtres = useMemo(() => fusionner(controle, widget.filtres), [controle, widget.filtres]);

  useEffect(() => {
    const abandon = new AbortController();
    setErreur(null);
    interroger({ table: widget.table, metrique: widget.metrique, x: widget.x, serie: widget.serie ?? null, periode: controle.periode, filtres, demo: controle.demo }, abandon.signal)
      .then(setResultat)
      .catch((err: unknown) => {
        if (!abandon.signal.aborted) setErreur(err);
      });
    return () => abandon.abort();
  }, [widget, controle.periode, controle.demo, filtres, version]);

  const vide = resultat !== null && (resultat.total.n === 0 || (widget.graphique !== "kpi" && resultat.points.length === 0));
  const ordreSeries = widget.serie ? ordre(widget.serie) : ["Total"];
  const unite = resultat?.metrique.unite ?? null;
  // Empiler n'a de sens que pour une somme : on n'empile pas des taux ni des percentiles.
  const forme = !resultat || widget.graphique === "kpi" || tableau ? null : widget.serie && !estAdditive(unite) && widget.graphique === "barres" ? "tableau" : widget.graphique;

  return (
    <Carte
      className={`col-span-1 ${TAILLES[widget.taille]}`}
      titre={widget.titre}
      sousTitre={resultat && widget.graphique !== "kpi" ? `${resultat.metrique.libelle}${unite && !resultat.metrique.libelle.toLowerCase().includes(unite) ? ` (${unite})` : ""}${resultat.x ? ` par ${resultat.x.libelle.toLowerCase()}` : ""}${resultat.serie ? `, détail par ${resultat.serie.libelle.toLowerCase()}` : ""}` : undefined}
      actions={
        widget.graphique !== "kpi" && widget.graphique !== "tableau" ? (
          <Bouton taille="petit" variante="fantome" aria-pressed={tableau} onClick={() => setTableau((t) => !t)}>
            {tableau ? "Graphique" : "Tableau"}
          </Bouton>
        ) : undefined
      }
    >
      {erreur !== null ? (
        <EtatErreur message={lireErreur(erreur).message} detail={lireErreur(erreur).detail} />
      ) : resultat === null ? (
        <Squelette lignes={widget.graphique === "kpi" ? 1 : 4} />
      ) : vide ? (
        <EtatVide message="Aucune mesure sur cette période" detail={widget.note} />
      ) : widget.graphique === "kpi" ? (
        <Kpi r={resultat} />
      ) : tableau || forme === "tableau" ? (
        <Tableau r={resultat} />
      ) : forme === "ligne" ? (
        <Ligne r={resultat} ordre={ordreSeries} />
      ) : resultat.x?.cle === "temps" ? (
        <Colonnes r={resultat} ordre={ordreSeries} />
      ) : (
        <Barres r={resultat} ordre={ordreSeries} />
      )}
      {widget.note && resultat !== null && !vide && <p className="text-xs text-douce">{widget.note}</p>}
      {resultat?.filtresIgnores && resultat.filtresIgnores.length > 0 && (
        <p className="text-xs text-douce">Filtre non applicable à cette mesure : {resultat.filtresIgnores.join(", ")}.</p>
      )}
    </Carte>
  );
}

export function Analytics() {
  const [vue, setVue] = useState<Onglet>(lireVue);
  const [versionEpingles, setVersionEpingles] = useState(0);
  const [schema, setSchema] = useState<SchemaAnalyse | null>(null);
  const [erreur, setErreur] = useState<unknown>(null);
  const [version, setVersion] = useState(0);
  const [controle, setControle] = useState<Controle>({ periode: "7j", pipeline: "", provider: "", modele: "", demo: false });

  const charger = useCallback((signal?: AbortSignal) => {
    lireSchema(signal)
      .then((s) => {
        setSchema(s);
        setErreur(null);
      })
      .catch((err: unknown) => {
        if (!signal?.aborted) setErreur(err);
      });
  }, []);
  useEffect(() => {
    const abandon = new AbortController();
    charger(abandon.signal);
    return () => abandon.abort();
  }, [charger, version]);

  function choisirVue(cle: Onglet) {
    setVue(cle);
    const url = new URL(window.location.href);
    url.searchParams.set("vue", cle);
    window.history.replaceState(null, "", url);
  }
  const changer = (champ: keyof Controle) => (v: string | boolean) => setControle((c) => ({ ...c, [champ]: v }));

  const valeurs = schema ? (controle.demo ? schema.valeursDemo : schema.valeurs) : null;
  // L'ordre des couleurs suit la liste complète des valeurs connues : filtrer ne repeint pas.
  const ordre = useCallback(
    (dimension: string | undefined): ReadonlyArray<string> => {
      if (!valeurs || !dimension) return [];
      if (dimension === "pipeline" || dimension === "provider") return valeurs[dimension];
      if (dimension === "modele") return valeurs.modele;
      return [];
    },
    [valeurs],
  );
  const ordrePourWidget = useCallback((dimension: string | undefined) => {
    const connu = ordre(dimension);
    return connu.length ? connu : [];
  }, [ordre]);

  const vueActive = VUES.find((v) => v.cle === vue) ?? VUES[0];
  const synchro = schema?.ingestion.find((i) => i.source === "moteur");
  const vide = schema !== null && !controle.demo && schema.volumes.execution === 0 && schema.volumes.gate === 0;

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-encre">Analyse</h1>
          <p className="text-[13px] text-douce">
            Performances des modèles, tokens et quota, fiabilité des contrôles. Sources : les runs du moteur et les sessions du PC
            {synchro?.synchroLe ? `, synchronisé ${depuis(synchro.synchroLe)}` : ""}.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-douce">Télécharger en CSV ({PERIODES.find((p) => p.cle === controle.periode)?.libelle}) :</span>
          {EXPORTS.map((e) => (
            <a key={e.table} href={urlExport(e.table, controle.periode)} download className="inline-flex h-8 items-center rounded-md px-2 text-[13px] text-accent hover:bg-carte">
              {e.libelle}
            </a>
          ))}
          <Bouton
            icone="reessayer"
            libelleEnCours="Synchronisation…"
            onClick={async () => {
              await synchroniser().catch((err: unknown) => setErreur(err));
              setVersion((v) => v + 1);
            }}
          >
            Synchroniser
          </Bouton>
        </div>
      </header>

      <section aria-label="Filtres" className="flex flex-wrap items-end gap-3 rounded-xl border border-trait bg-surface p-3">
        <fieldset className="flex flex-col gap-1 text-xs text-douce">
          <legend className="mb-1">Période</legend>
          <div className="flex overflow-hidden rounded-md border border-trait">
            {PERIODES.map((p) => (
              <button
                key={p.cle}
                type="button"
                aria-pressed={controle.periode === p.cle}
                onClick={() => changer("periode")(p.cle)}
                className={`h-8 cursor-pointer px-3 text-[13px] ${controle.periode === p.cle ? "bg-accent-doux text-encre" : "text-douce hover:text-encre"}`}
              >
                {p.libelle}
              </button>
            ))}
          </div>
        </fieldset>
        <SelectFiltre libelle="Pipeline" valeur={controle.pipeline} options={valeurs?.pipeline ?? []} onChange={changer("pipeline")} />
        <SelectFiltre libelle="Fournisseur" valeur={controle.provider} options={valeurs?.provider ?? []} onChange={changer("provider")} />
        <SelectFiltre libelle="Modèle" valeur={controle.modele} options={valeurs?.modele ?? []} onChange={changer("modele")} />
        <label className="flex h-8 items-center gap-2 text-[13px] text-douce">
          <input type="checkbox" checked={controle.demo} onChange={(e) => changer("demo")(e.target.checked)} />
          Données de démo
        </label>
        {schema?.operateur && (
          <div className="ml-auto flex gap-2">
            <Bouton taille="petit" variante="fantome" libelleEnCours="Chargement…" onClick={async () => { await demo("charger").catch((err: unknown) => setErreur(err)); setControle((c) => ({ ...c, demo: true })); setVersion((v) => v + 1); }}>
              Charger la démo
            </Bouton>
            {schema.volumes.demo > 0 && (
              <Bouton taille="petit" variante="fantome" libelleEnCours="Retrait…" onClick={async () => { await demo("purger").catch((err: unknown) => setErreur(err)); setControle((c) => ({ ...c, demo: false })); setVersion((v) => v + 1); }}>
                Retirer la démo
              </Bouton>
            )}
          </div>
        )}
      </section>

      {controle.demo && <p className="rounded-md border border-alerte bg-alerte-fond px-3 py-2 text-[13px] text-encre">Données de démonstration générées : elles ne décrivent aucun run réel.</p>}
      {synchro?.erreur && <p className="rounded-md border border-danger bg-danger-fond px-3 py-2 text-[13px] text-encre">Dernière synchronisation en échec : {synchro.erreur}</p>}

      <Onglets libelle="Vues" onglets={ONGLETS} actif={vue} onChoisir={choisirVue} />

      {erreur !== null && <EtatErreur message={lireErreur(erreur).message} detail={lireErreur(erreur).detail} onReessayer={() => setVersion((v) => v + 1)} />}
      {schema === null && erreur === null && <Squelette lignes={6} />}
      {vide && (
        <EtatVide
          message="Aucun run du moteur enregistré pour l'instant"
          detail={schema?.operateur ? "Charge la démo pour juger la page, ou lance un run depuis le cockpit." : "Coche « Données de démo » pour juger la page."}
        />
      )}
      {vue === "epingles" && schema !== null && (
        <div className="flex flex-col gap-3">
          <Demander operateur={schema.operateur} onEpingle={() => setVersionEpingles((v) => v + 1)} />
          <p className="text-xs text-douce">Chaque graphique épinglé porte sa propre période dans son SQL : la barre de filtres ne s'y applique pas.</p>
          <Epingles operateur={schema.operateur} version={version + versionEpingles} />
        </div>
      )}
      {schema !== null && vue !== "epingles" && vueActive && (
        <div className="analyse-grille grid grid-cols-1 gap-3 md:grid-cols-6">
          {vueActive.widgets.map((w) => (
            <WidgetCarte key={`${vue}-${w.id}`} widget={w} controle={controle} ordre={ordrePourWidget} version={version} />
          ))}
        </div>
      )}
    </div>
  );
}
