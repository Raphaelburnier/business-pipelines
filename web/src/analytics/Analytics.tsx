// La page Analyse (lot 22.1) : des vues préconfigurées sur la base `telemetry.db` du
// cockpit. Une barre de filtres commune, des onglets de vues, une grille de widgets. Chaque
// widget pose sa question au serveur ; le serveur ne connaît que des clés de sa liste blanche.
// Lot 22.4 : vues personnelles (onglets `perso:<id>`), créées vides ou copiées d'une vue
// préconfigurée, modifiées dans EditeurVue ; chaque widget se télécharge en CSV.
// Lot 22.5 : un widget s'ajoute par une question au modèle local (AjoutWidget), se supprime depuis
// sa carte après confirmation ; ses tags filtrent la vue.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Bouton } from "../composants/Bouton";
import { Carte } from "../composants/Carte";
import { EtatErreur, EtatVide, Squelette } from "../composants/Etats";
import { Onglets } from "../composants/Onglets";
import { ecrireBrouillon, lireBrouillon } from "../donnees/brouillons";
import { lireErreur } from "../donnees/erreurs";
import { depuis } from "../format";
import { demo, enregistrerVue, interroger, lireDonneesWidget, lireSchema, lireVuesPerso, supprimerVue, synchroniser, urlExport, type Filtres, type GraphiqueValide, type Periode, type Resultat, type SchemaAnalyse, type TableAnalyse } from "./api";
import { AjoutWidget } from "./AjoutWidget";
import { csvResultat, enCsv, nomFichier, telecharger } from "./csv";
import { Demander, Epingles, GraphiqueLibre } from "./Demander";
import { EditeurVue } from "./EditeurVue";
import { Barres, Colonnes, estAdditive, Kpi, Ligne, Tableau } from "./graphiques";
import { estQuestion, VUES, type Taille, type VuePerso, type Widget, type WidgetPerso, type WidgetQuestion } from "./presets";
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

// Une vue préconfigurée garde sa clé ; une vue personnelle est `perso:<id>`.
type Onglet = string;
const PREFIXE_PERSO = "perso:";
const EXPORTS: ReadonlyArray<{ table: TableAnalyse; libelle: string }> = [
  { table: "execution", libelle: "Exécutions" },
  { table: "gate", libelle: "Contrôles" },
  { table: "quota", libelle: "Quota" },
];

// Le menu ouvre /analytics sans vue : sans cette mémoire, un widget en cours de génération dans
// une vue personnelle semblerait perdu au retour.
const CLE_VUE = "analyse:vue";
const CLE_AJOUTS = "analyse:ajouts-ouverts";

function lireVue(): Onglet {
  return new URLSearchParams(window.location.search).get("vue") || lireBrouillon<string>(CLE_VUE) || "global";
}

const nouvelId = () => (typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `v-${Date.now()}-${Math.random().toString(36).slice(2)}`);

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

/** Ce qu'une carte d'une vue personnelle ajoute : suppression et tags. */
interface ActionsPerso {
  onSupprimer: () => Promise<void>;
  onTag: (tag: string) => void;
  tagActif: string | null;
}

function Supprimer({ titre, onSupprimer }: { titre: string; onSupprimer: () => Promise<void> }) {
  const [confirmer, setConfirmer] = useState(false);
  if (!confirmer) {
    return (
      <Bouton taille="petit" variante="fantome" aria-label={`Supprimer « ${titre} »`} onClick={() => setConfirmer(true)}>
        Supprimer
      </Bouton>
    );
  }
  return (
    <>
      <Bouton taille="petit" variante="danger" libelleEnCours="Suppression…" aria-label={`Confirmer la suppression de « ${titre} »`} onClick={onSupprimer}>
        Confirmer
      </Bouton>
      <Bouton taille="petit" variante="fantome" onClick={() => setConfirmer(false)}>
        Garder
      </Bouton>
    </>
  );
}

function Pied({ widget, perso }: { widget: WidgetPerso; perso?: ActionsPerso }) {
  if (!widget.description && !widget.tags?.length) return null;
  return (
    <>
      {widget.description && <p className="text-xs text-douce">{widget.description}</p>}
      {widget.tags && widget.tags.length > 0 && (
        <ul className="flex flex-wrap gap-1" aria-label="Tags">
          {widget.tags.map((t) => (
            <li key={t}>
              {perso ? (
                <button
                  type="button"
                  aria-pressed={perso.tagActif === t}
                  onClick={() => perso.onTag(t)}
                  className={`min-h-7 cursor-pointer rounded-full border px-2 text-xs ${perso.tagActif === t ? "border-accent bg-accent-doux text-encre" : "border-trait text-douce hover:text-encre"}`}
                >
                  {t}
                </button>
              ) : (
                <span className="rounded-full border border-trait px-2 text-xs text-douce">{t}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function WidgetQuestionCarte({ widget, vueId, version, perso }: { widget: WidgetQuestion; vueId: string; version: number; perso?: ActionsPerso }) {
  const [r, setR] = useState<GraphiqueValide | null>(null);
  const [erreur, setErreur] = useState<unknown>(null);
  useEffect(() => {
    const abandon = new AbortController();
    setErreur(null);
    lireDonneesWidget(vueId, widget.id, abandon.signal)
      .then(setR)
      .catch((err: unknown) => {
        if (!abandon.signal.aborted) setErreur(err);
      });
    return () => abandon.abort();
    // Le SQL ne change pas après l'ajout : seuls la vue, le widget et « Synchroniser » relancent.
  }, [vueId, widget.id, version]);
  const donnees = r?.donnees;
  return (
    <Carte
      className={`col-span-1 ${TAILLES[widget.taille]}`}
      titre={widget.titre}
      sousTitre={`« ${widget.question} »`}
      actions={
        <>
          {donnees && donnees.lignes.length > 0 && (
            <Bouton
              taille="petit"
              variante="fantome"
              aria-label={`Télécharger « ${widget.titre} » en CSV`}
              onClick={() => telecharger(nomFichier(widget.titre), enCsv(donnees.colonnes, donnees.lignes.map((l) => donnees.colonnes.map((c) => l[c]))))}
            >
              CSV
            </Bouton>
          )}
          {perso && <Supprimer titre={widget.titre} onSupprimer={perso.onSupprimer} />}
        </>
      }
    >
      {erreur !== null ? (
        <EtatErreur message={lireErreur(erreur).message} detail={lireErreur(erreur).detail} />
      ) : r === null ? (
        <Squelette lignes={4} />
      ) : r.refus ? (
        <EtatErreur titre="Requête refusée" message={r.refus} />
      ) : r.config && donnees ? (
        <GraphiqueLibre config={r.config} donnees={donnees} />
      ) : null}
      {donnees?.tronque && <p className="text-xs text-douce">Résultat limité aux 500 premières lignes.</p>}
      <Pied widget={widget} perso={perso} />
    </Carte>
  );
}

function WidgetCarte({ widget, controle, ordre, version, perso }: { widget: Widget; controle: Controle; ordre: (dimension: string | undefined) => ReadonlyArray<string>; version: number; perso?: ActionsPerso }) {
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
    // Pas l'objet widget entier : changer son titre dans l'éditeur ne relance pas la requête.
  }, [widget.table, widget.metrique, widget.x, widget.serie, controle.periode, controle.demo, filtres, version]);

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
        <>
          {resultat !== null && !vide && (
            <Bouton taille="petit" variante="fantome" aria-label={`Télécharger « ${widget.titre} » en CSV`} onClick={() => telecharger(nomFichier(widget.titre), csvResultat(resultat))}>
              CSV
            </Bouton>
          )}
          {widget.graphique !== "kpi" && widget.graphique !== "tableau" && (
            <Bouton taille="petit" variante="fantome" aria-pressed={tableau} onClick={() => setTableau((t) => !t)}>
              {tableau ? "Graphique" : "Tableau"}
            </Bouton>
          )}
          {perso && <Supprimer titre={widget.titre} onSupprimer={perso.onSupprimer} />}
        </>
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
      <Pied widget={widget} perso={perso} />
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
  const [vuesPerso, setVuesPerso] = useState<VuePerso[] | null>(null);
  const [edition, setEdition] = useState<VuePerso | null>(null);
  const [aSupprimer, setASupprimer] = useState(false);
  const [sourceExport, setSourceExport] = useState("");
  const [ajoutsOuverts, setAjoutsOuverts] = useState<string[]>(() => lireBrouillon<string[]>(CLE_AJOUTS) ?? []);
  const [tagActif, setTagActif] = useState<string | null>(null);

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
    lireVuesPerso(abandon.signal)
      .then((r) => setVuesPerso(r.vues))
      .catch((err: unknown) => {
        if (!abandon.signal.aborted) setErreur(err);
      });
    return () => abandon.abort();
  }, [charger, version]);

  function choisirVue(cle: Onglet) {
    setVue(cle);
    setEdition(null);
    setASupprimer(false);
    setTagActif(null);
    ecrireBrouillon(CLE_VUE, cle, (v) => v === "global");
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

  const onglets = [
    ...VUES.map((v) => ({ cle: v.cle as string, libelle: v.libelle })),
    ...(vuesPerso ?? []).map((v) => ({ cle: `${PREFIXE_PERSO}${v.id}`, libelle: v.libelle })),
    { cle: "epingles", libelle: "Épinglés" },
  ];
  const persoActive = vue.startsWith(PREFIXE_PERSO) ? (vuesPerso ?? []).find((v) => `${PREFIXE_PERSO}${v.id}` === vue) ?? null : null;
  const ajout = persoActive !== null && ajoutsOuverts.includes(persoActive.id);
  const presetActif = VUES.find((v) => v.cle === vue) ?? null;
  // Une adresse vers une vue inconnue (supprimée, ou pas encore chargée) retombe sur la vue globale.
  const ongletActif = onglets.some((o) => o.cle === vue) ? vue : vue.startsWith(PREFIXE_PERSO) && vuesPerso === null ? vue : "global";
  const tagsVue = persoActive ? [...new Set(persoActive.widgets.flatMap((w) => w.tags ?? []))] : [];
  const tagFiltre = tagActif && tagsVue.includes(tagActif) ? tagActif : null;
  const widgetsActifs: ReadonlyArray<WidgetPerso> | null = persoActive
    ? persoActive.widgets.filter((w) => !tagFiltre || (w.tags ?? []).includes(tagFiltre))
    : (presetActif ?? (ongletActif === "global" ? VUES[0] : null))?.widgets ?? null;
  const operateur = schema?.operateur === true;

  function apresEnregistrement(v: VuePerso) {
    setVuesPerso((liste) => {
      const l = liste ?? [];
      return l.some((x) => x.id === v.id) ? l.map((x) => (x.id === v.id ? v : x)) : [...l, v];
    });
    setEdition(null);
    choisirVue(`${PREFIXE_PERSO}${v.id}`);
  }

  /** Ouvre ou ferme l'ajout d'une vue. Écrit tout de suite : l'ajout peut finir page quittée. */
  function basculerAjout(vueId: string, ouvert: boolean) {
    const autres = (lireBrouillon<string[]>(CLE_AJOUTS) ?? ajoutsOuverts).filter((id) => id !== vueId);
    const suivants = ouvert ? [...autres, vueId] : autres;
    ecrireBrouillon(CLE_AJOUTS, suivants, (l) => l.length === 0);
    setAjoutsOuverts(suivants);
  }

  /** Enregistre la vue personnelle modifiée hors de l'éditeur (ajout ou retrait d'un widget). */
  async function remplacerWidgets(v: VuePerso, widgets: WidgetPerso[]) {
    const { vue: enregistree } = await enregistrerVue({ ...v, widgets });
    setVuesPerso((liste) => (liste ?? []).map((x) => (x.id === enregistree.id ? enregistree : x)));
  }

  async function supprimer(v: VuePerso) {
    try {
      const r = await supprimerVue(v.id);
      setVuesPerso(r.vues);
      basculerAjout(v.id, false);
      choisirVue("global");
    } catch (err) {
      setErreur(err);
    }
  }

  const grille = (widgets: ReadonlyArray<WidgetPerso>, cle: string, vuePerso?: VuePerso): ReactNode => (
    <div className="analyse-grille grid grid-cols-1 gap-3 md:grid-cols-6">
      {widgets.map((w) => {
        const perso: ActionsPerso | undefined = vuePerso && operateur
          ? {
              onSupprimer: () => remplacerWidgets(vuePerso, vuePerso.widgets.filter((x) => x.id !== w.id)).catch((err: unknown) => setErreur(err)),
              onTag: (t) => setTagActif((actif) => (actif === t ? null : t)),
              tagActif: tagFiltre,
            }
          : undefined;
        // Dans l'aperçu de l'éditeur, la vue est celle en cours d'édition.
        const idVue = vuePerso?.id ?? edition?.id;
        return estQuestion(w) ? (
          idVue ? <WidgetQuestionCarte key={`${cle}-${w.id}`} widget={w} vueId={idVue} version={version} perso={perso} /> : null
        ) : (
          <WidgetCarte key={`${cle}-${w.id}`} widget={w} controle={controle} ordre={ordrePourWidget} version={version} perso={perso} />
        );
      })}
    </div>
  );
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
          <label className="sr-only" htmlFor="analyse-source-export">
            Source de l'export
          </label>
          <select id="analyse-source-export" value={sourceExport} onChange={(e) => setSourceExport(e.target.value)} className="h-8 rounded-md border border-trait bg-surface px-2 text-[16px] text-encre md:text-[13px]">
            <option value="">Toutes les sources</option>
            {(schema?.valeurs.source ?? []).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          {EXPORTS.map((e) => (
            <a key={e.table} href={urlExport(e.table, controle.periode, sourceExport)} download className="inline-flex h-8 items-center rounded-md px-2 text-[13px] text-accent hover:bg-carte">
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

      <Onglets libelle="Vues" onglets={onglets} actif={ongletActif} onChoisir={choisirVue} />

      {operateur && edition === null && ongletActif !== "epingles" && (
        <div className="flex flex-wrap items-center gap-2">
          {presetActif && (
            <Bouton taille="petit" variante="fantome" onClick={() => setEdition({ id: nouvelId(), libelle: `${presetActif.libelle} (copie)`.slice(0, 40), widgets: presetActif.widgets.map((w) => ({ ...w, id: nouvelId() })) })}>
              Copier dans mes vues
            </Bouton>
          )}
          {persoActive && (
            <>
              <Bouton taille="petit" variante="primaire" disabled={ajout || persoActive.widgets.length >= 24} onClick={() => basculerAjout(persoActive.id, true)}>
                Ajouter un widget
              </Bouton>
              <Bouton taille="petit" variante="fantome" onClick={() => setEdition(persoActive)}>
                Modifier
              </Bouton>
              {aSupprimer ? (
                <>
                  <span className="text-xs text-douce">Supprimer « {persoActive.libelle} » définitivement ?</span>
                  <Bouton taille="petit" variante="danger" libelleEnCours="Suppression…" onClick={() => supprimer(persoActive)}>
                    Confirmer la suppression
                  </Bouton>
                  <Bouton taille="petit" variante="fantome" onClick={() => setASupprimer(false)}>
                    Garder
                  </Bouton>
                </>
              ) : (
                <Bouton taille="petit" variante="fantome" onClick={() => setASupprimer(true)}>
                  Supprimer la vue
                </Bouton>
              )}
            </>
          )}
          <Bouton taille="petit" variante="fantome" className="ml-auto" disabled={(vuesPerso?.length ?? 0) >= 12} onClick={() => setEdition({ id: nouvelId(), libelle: "Ma vue", widgets: [] })}>
            Nouvelle vue
          </Bouton>
        </div>
      )}

      {erreur !== null && <EtatErreur message={lireErreur(erreur).message} detail={lireErreur(erreur).detail} onReessayer={() => setVersion((v) => v + 1)} />}
      {schema === null && erreur === null && <Squelette lignes={6} />}
      {vide && (
        <EtatVide
          message="Aucun run du moteur enregistré pour l'instant"
          detail={schema?.operateur ? "Charge la démo pour juger la page, ou lance un run depuis le cockpit." : "Coche « Données de démo » pour juger la page."}
        />
      )}
      {ongletActif === "epingles" && schema !== null && (
        <div className="flex flex-col gap-3">
          <Demander operateur={schema.operateur} onEpingle={() => setVersionEpingles((v) => v + 1)} />
          <p className="text-xs text-douce">Chaque graphique épinglé porte sa propre période dans son SQL : la barre de filtres ne s'y applique pas.</p>
          <Epingles operateur={schema.operateur} version={version + versionEpingles} />
        </div>
      )}
      {schema !== null && edition !== null && (
        <EditeurVue key={edition.id} vue={edition} apercu={(w) => grille(w, "apercu")} onEnregistree={apresEnregistrement} onAnnuler={() => setEdition(null)} />
      )}
      {operateur && edition === null && persoActive && ajout && (
        <AjoutWidget
          key={persoActive.id}
          vueId={persoActive.id}
          onFermer={() => basculerAjout(persoActive.id, false)}
          onAjouter={(w) => remplacerWidgets(persoActive, [...persoActive.widgets, w])}
        />
      )}
      {schema !== null && edition === null && ongletActif !== "epingles" && persoActive && persoActive.widgets.length === 0 && !ajout && (
        <EtatVide message="Cette vue n'a pas encore de widget" detail={operateur ? "« Ajouter un widget » pour demander une statistique au modèle local." : undefined} />
      )}
      {edition === null && tagFiltre && (
        <p className="flex flex-wrap items-center gap-2 text-[13px] text-douce">
          Widgets avec le tag « {tagFiltre} »
          <Bouton taille="petit" variante="fantome" onClick={() => setTagActif(null)}>
            Retirer le filtre
          </Bouton>
        </p>
      )}
      {schema !== null && edition === null && ongletActif !== "epingles" && widgetsActifs && grille(widgetsActifs, ongletActif, persoActive ?? undefined)}
    </div>
  );
}
