// Question en langage naturel vers graphique (lot 22.3). La question part au PC par le pont ;
// Ollama y écrit une configuration, que le NAS valide et exécute en lecture seule. La page
// interroge l'état toutes les 2 s et affiche le graphique, ou la raison d'un refus avec le SQL.
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Bouton } from "../composants/Bouton";
import { Carte } from "../composants/Carte";
import { EtatErreur, EtatVide, Squelette } from "../composants/Etats";
import { effacerBrouillon, ecrireBrouillon, lireBrouillon, useTexteBrouillon } from "../donnees/brouillons";
import { ErreurApi, lireErreur } from "../donnees/erreurs";
import { depuis } from "../format";
import {
  demanderGraphique,
  epingler,
  lireEpingles,
  lireQuestion,
  retirerEpingle,
  type ConfigGraphique,
  type DonneesGraphique,
  type Epingle,
  type EtatQuestion,
  type Resultat,
} from "./api";
import { Barres, Colonnes, estAdditive, Kpi, Ligne, Tableau } from "./graphiques";
import { enCsv, nomFichier, telecharger } from "./csv";

const EN_ATTENTE = new Set(["a_faire", "en_cours"]);
const JOUR = /^\d{4}-\d{2}-\d{2}$/;
// La page abrège déjà (2,5 M) : une unité qui n'est qu'un multiplicateur doublerait le suffixe.
const MULTIPLICATEUR = /^(k|m|md|mds|milliers?|millions?|milliards?)$/i;

const estNombre = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * Lit les lignes rendues par le SQL comme un résultat des widgets. Les alias x, y et serie
 * priment ; sinon x est la première colonne, y la dernière colonne numérique, et une autre
 * colonne de texte devient la série.
 */
export function versResultat(config: ConfigGraphique, donnees: DonneesGraphique): Resultat {
  const { colonnes, lignes } = donnees;
  const numeriques = colonnes.filter((c) => lignes.some((l) => estNombre(l[c])));
  const y = colonnes.includes("y") ? "y" : numeriques[numeriques.length - 1] ?? colonnes[colonnes.length - 1] ?? "y";
  const x = colonnes.includes("x") ? "x" : colonnes.find((c) => c !== y) ?? null;
  const serie = colonnes.includes("serie") ? "serie" : colonnes.find((c) => c !== x && c !== y && !numeriques.includes(c)) ?? null;
  const points = lignes
    .filter((l) => estNombre(l[y]))
    .map((l) => ({ x: x ? String(l[x] ?? "(aucun)") : "Total", serie: serie ? String(l[serie] ?? "(aucun)") : "Total", valeur: Number(l[y]), n: 1 }));
  const somme = points.reduce((s, p) => s + p.valeur, 0);
  const pas = points.length && points.every((p) => JOUR.test(p.x)) ? "jour" : null;
  return {
    table: "execution",
    metrique: { cle: y, libelle: config.yLabel || y, unite: config.unit && !MULTIPLICATEUR.test(config.unit.trim()) ? config.unit : null },
    x: x ? { cle: x, libelle: config.xLabel || x, pas } : null,
    serie: serie ? { cle: serie, libelle: serie } : null,
    periode: { cle: "tout", depuis: null },
    points,
    total: { valeur: config.chartType === "kpi" ? points[0]?.valeur ?? null : somme, n: points.length },
  };
}

export function GraphiqueLibre({ config, donnees }: { config: ConfigGraphique; donnees: DonneesGraphique }) {
  const r = versResultat(config, donnees);
  if (!donnees.lignes.length || (!r.points.length && config.chartType !== "tableau")) {
    return <EtatVide message="La requête ne rend aucune ligne" detail="Le SQL est valide mais ne trouve rien : vérifie la période ou les sources qu'il filtre." />;
  }
  const ordre = [...new Set(r.points.map((p) => p.serie))];
  if (config.chartType === "kpi") return <Kpi r={r} />;
  if (config.chartType === "tableau" || !r.points.length || (r.serie && !estAdditive(r.metrique.unite) && config.chartType === "barres")) return <Tableau r={r} />;
  if (config.chartType === "ligne") return <Ligne r={r} ordre={ordre} />;
  return r.x?.pas ? <Colonnes r={r} ordre={ordre} /> : <Barres r={r} ordre={ordre} />;
}

function CarteGraphique({ titre, question, config, donnees, refus, actions }: { titre: string; question: string; config: ConfigGraphique | null; donnees?: DonneesGraphique; refus?: string; actions?: ReactNode }) {
  return (
    <Carte
      className="col-span-1 md:col-span-3"
      titre={titre}
      sousTitre={`« ${question} »`}
      actions={
        <>
          {donnees && donnees.lignes.length > 0 && (
            <Bouton
              taille="petit"
              variante="fantome"
              aria-label={`Télécharger « ${titre} » en CSV`}
              onClick={() => telecharger(nomFichier(titre), enCsv(donnees.colonnes, donnees.lignes.map((l) => donnees.colonnes.map((c) => l[c]))))}
            >
              CSV
            </Bouton>
          )}
          {actions}
        </>
      }
    >
      {refus ? <EtatErreur titre="Requête refusée" message={refus} /> : config && donnees ? <GraphiqueLibre config={config} donnees={donnees} /> : null}
      {donnees?.tronque && <p className="text-xs text-douce">Résultat limité aux 500 premières lignes.</p>}
      {config?.sql && (
        <details className="text-xs text-douce">
          <summary className="cursor-pointer">SQL généré</summary>
          <pre className="mt-1 overflow-x-auto whitespace-pre-wrap rounded-md border border-trait bg-surface p-2 text-[11.5px] text-encre">{config.sql}</pre>
        </details>
      )}
    </Carte>
  );
}

export function Attente({ etat }: { etat: EtatQuestion }) {
  const [, battre] = useState(0);
  useEffect(() => {
    const t = setInterval(() => battre((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const pcMuet = !etat.pcVuLe || Date.now() - Date.parse(etat.pcVuLe) > 90_000;
  return (
    <div className="flex flex-col gap-1 rounded-md border border-trait bg-surface px-3 py-2 text-[13px] text-encre" role="status">
      <span>{etat.statut === "a_faire" ? "En attente du PC, qui passe prendre les questions toutes les 20 s…" : "Ollama écrit la requête sur le PC…"} ({depuis(etat.creeLe)})</span>
      {pcMuet && <span className="text-xs text-douce">Le pont du PC n'a pas donné signe de vie {etat.pcVuLe ? `depuis ${depuis(etat.pcVuLe)}` : "récemment"} : la question expirera après 3 minutes sans réponse.</span>}
    </div>
  );
}

/**
 * Une question au modèle local : envoi, puis relecture de l'état toutes les 2 s jusqu'à la
 * réponse. Partagé par « Demander un graphique » (22.3) et l'ajout de widget (22.5).
 *
 * Le PC travaille et le NAS garde la réponse même si la page est quittée : seul le numéro de la
 * question est retenu dans le navigateur, sous `cle`, pour reprendre le suivi au retour.
 */
export function useQuestion(cle: string) {
  const cleReprise = `analyse:question:${cle}`;
  const [etat, setEtat] = useState<EtatQuestion | null>(null);
  const [erreur, setErreur] = useState<unknown>(null);
  const [envoi, setEnvoi] = useState(false);
  const [reprise, setReprise] = useState<number | null>(() => lireBrouillon<number>(cleReprise));
  // Annuler pendant l'envoi ne doit pas laisser l'ancienne question réapparaître ensuite.
  const tour = useRef(0);

  useEffect(() => {
    if (reprise === null) return undefined;
    const abandon = new AbortController();
    lireQuestion(reprise, abandon.signal)
      .then((e) => { setEtat(e); setReprise(null); })
      .catch((err: unknown) => {
        if (abandon.signal.aborted) return;
        // Question disparue du NAS : rien à reprendre. Autre erreur : le prochain passage réessaie.
        if (err instanceof ErreurApi && err.code === 404) effacerBrouillon(cleReprise);
        else setErreur(err);
        setReprise(null);
      });
    return () => abandon.abort();
  }, [reprise, cleReprise]);

  useEffect(() => {
    if (!etat || !EN_ATTENTE.has(etat.statut)) return undefined;
    const abandon = new AbortController();
    const t = setTimeout(() => {
      lireQuestion(etat.id, abandon.signal).then(setEtat).catch((err: unknown) => { if (!abandon.signal.aborted) setErreur(err); });
    }, 2000);
    return () => { clearTimeout(t); abandon.abort(); };
  }, [etat]);

  const enAttente = envoi || reprise !== null || (etat !== null && EN_ATTENTE.has(etat.statut));

  // La touche Entrée soumet le formulaire même quand le bouton est bloqué : sans ce garde, une
  // seconde question partirait vers Ollama pendant que la première attend.
  async function poser(question: string) {
    if (enAttente) return;
    setErreur(null);
    setEnvoi(true);
    const monTour = ++tour.current;
    try {
      const { id } = await demanderGraphique(question);
      if (monTour !== tour.current) return;
      // Avant la première lecture : la page peut être quittée à tout moment.
      ecrireBrouillon(cleReprise, id, () => false);
      setEtat(await lireQuestion(id));
    } catch (err) {
      setErreur(err);
    } finally {
      setEnvoi(false);
    }
  }
  const echec = etat !== null && (etat.statut === "echec" || etat.statut === "expire" || etat.statut === "abandonne");
  /** La question est traitée ou annulée : elle ne reviendra pas au prochain passage. */
  const clore = () => { tour.current++; effacerBrouillon(cleReprise); };
  return { etat, erreur, setErreur, enAttente, echec, poser, clore };
}

/** L'état d'une question : attente du PC, échec ou erreur. Rien une fois la réponse arrivée. */
export function SuiviQuestion({ q }: { q: ReturnType<typeof useQuestion> }) {
  const { etat, erreur, enAttente, echec } = q;
  return (
    <>
      {erreur !== null && <EtatErreur message={lireErreur(erreur).message} detail={lireErreur(erreur).detail} />}
      {etat && enAttente && <Attente etat={etat} />}
      {etat && echec && <EtatErreur titre={etat.statut === "expire" ? "PC injoignable" : "Le PC n'a pas pu répondre"} message={etat.erreur ?? etat.statut} />}
    </>
  );
}

export function Demander({ operateur, onEpingle }: { operateur: boolean; onEpingle: () => void }) {
  const [question, setQuestion, effacerQuestion] = useTexteBrouillon("analyse:epingles");
  const [epinglee, setEpinglee] = useState(false);
  const q = useQuestion("epingles");
  const { etat, enAttente, setErreur } = q;

  function envoyer(e?: FormEvent) {
    e?.preventDefault();
    if (enAttente) return;
    setEpinglee(false);
    void q.poser(question);
  }

  if (!operateur) return <p className="text-[13px] text-douce">Poser une question est réservé à l'opérateur. Les graphiques épinglés restent visibles ci-dessous.</p>;
  return (
    <section aria-label="Demander un graphique" className="flex flex-col gap-3 rounded-xl border border-trait bg-surface p-3">
      <form onSubmit={envoyer} className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-64 flex-1 flex-col gap-1 text-xs text-douce">
          Demander un graphique
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={500}
            placeholder="Ex. : tokens par jour sur 7 jours, par source"
            className="h-9 rounded-md border border-trait bg-surface px-2 text-[16px] md:text-[14px] text-encre"
          />
        </label>
        <Bouton variante="primaire" enCours={enAttente} libelleEnCours="Question en cours…" onClick={() => envoyer()}>
          Demander
        </Bouton>
      </form>
      <p className="text-xs text-douce">Ollama écrit la requête sur le PC (25 à 60 s, plus au premier appel) ; le NAS la vérifie et l'exécute en lecture seule.</p>
      <SuiviQuestion q={q} />
      {etat?.statut === "fait" && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-6">
          <CarteGraphique
            titre={etat.config?.title ?? "Graphique"}
            question={etat.question}
            config={etat.config ?? null}
            donnees={etat.donnees}
            refus={etat.refus}
            actions={
              etat.donnees && !epinglee ? (
                <Bouton taille="petit" variante="secondaire" libelleEnCours="Épinglage…" onClick={async () => { await epingler(etat.id).then(() => { q.clore(); effacerQuestion(); setEpinglee(true); onEpingle(); }).catch((err: unknown) => setErreur(err)); }}>
                  Épingler à ma vue
                </Bouton>
              ) : epinglee ? <span className="text-xs text-douce">Épinglé</span> : undefined
            }
          />
        </div>
      )}
    </section>
  );
}

export function Epingles({ operateur, version }: { operateur: boolean; version: number }) {
  const [epingles, setEpingles] = useState<Epingle[] | null>(null);
  const [erreur, setErreur] = useState<unknown>(null);
  const [tour, setTour] = useState(0);
  const charger = useCallback((signal?: AbortSignal) => {
    lireEpingles(signal).then((r) => { setEpingles(r.epingles); setErreur(null); }).catch((err: unknown) => { if (!signal?.aborted) setErreur(err); });
  }, []);
  useEffect(() => {
    const abandon = new AbortController();
    charger(abandon.signal);
    return () => abandon.abort();
  }, [charger, version, tour]);

  if (erreur !== null) return <EtatErreur message={lireErreur(erreur).message} detail={lireErreur(erreur).detail} onReessayer={() => setTour((t) => t + 1)} />;
  if (epingles === null) return <Squelette lignes={4} />;
  if (!epingles.length) return <EtatVide message="Aucun graphique épinglé" detail="Pose une question ci-dessus, puis « Épingler à ma vue »." />;
  return (
    <div className="analyse-grille grid grid-cols-1 gap-3 md:grid-cols-6">
      {epingles.map((e) => (
        <CarteGraphique
          key={e.id}
          titre={e.config?.title ?? "Graphique"}
          question={e.question}
          config={e.config}
          donnees={e.donnees}
          refus={e.refus}
          actions={
            operateur ? (
              <Bouton taille="petit" variante="fantome" libelleEnCours="Retrait…" onClick={async () => { await retirerEpingle(e.id).catch((err: unknown) => setErreur(err)); setTour((t) => t + 1); }}>
                Retirer
              </Bouton>
            ) : undefined
          }
        />
      ))}
    </div>
  );
}
