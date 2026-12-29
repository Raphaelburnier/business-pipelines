// Ajout d'un widget à une vue personnelle par une question au modèle local (lot 22.5,
// spécification validée le 2026-12-18). La question suit le circuit de 22.3 (pont du PC, Ollama,
// validation du SQL par le NAS) ; l'aperçu affiché, on choisit titre, description, taille et
// tags. Le serveur revalide le SQL à l'enregistrement.
import { useEffect, useState, type FormEvent } from "react";
import { Bouton } from "../composants/Bouton";
import { ecrireBrouillon, effacerBrouillon, lireBrouillon } from "../donnees/brouillons";
import { lireErreur } from "../donnees/erreurs";
import { GraphiqueLibre, SuiviQuestion, useQuestion } from "./Demander";
import type { Taille, WidgetQuestion } from "./presets";

export const CHAMP = "h-9 rounded-md border border-trait bg-surface px-2 text-[16px] text-encre md:h-8 md:text-[13px]";
export const MAX_TAGS = 5;
const TAILLES: ReadonlyArray<Taille> = ["S", "M", "L"];

const nouvelId = () => (typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `w-${Date.now()}-${Math.random().toString(36).slice(2)}`);

/** « coût, local » → ["coût", "local"] : sans doublon, 5 au plus. */
export function lireTags(texte: string): string[] {
  const tags: string[] = [];
  for (const t of texte.split(",").map((x) => x.trim()).filter(Boolean)) {
    if (!tags.some((x) => x.toLowerCase() === t.toLowerCase())) tags.push(t.slice(0, 24));
  }
  return tags.slice(0, MAX_TAGS);
}

export function ChoixTaille({ valeur, onChange }: { valeur: Taille; onChange: (t: Taille) => void }) {
  return (
    <fieldset className="flex flex-col gap-1 text-xs text-douce">
      <legend className="mb-1">Taille</legend>
      <div className="flex w-fit overflow-hidden rounded-md border border-trait">
        {TAILLES.map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={valeur === t}
            onClick={() => onChange(t)}
            className={`h-9 min-w-10 cursor-pointer px-3 text-[13px] md:h-8 ${valeur === t ? "bg-accent-doux text-encre" : "text-douce hover:text-encre"}`}
          >
            {t}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** Ce que l'on a saisi : gardé par vue dans le navigateur jusqu'à l'ajout ou l'annulation. */
interface Saisie {
  question: string;
  titre: string;
  description: string;
  taille: Taille;
  tags: string;
}
const SAISIE_VIDE: Saisie = { question: "", titre: "", description: "", taille: "M", tags: "" };
const saisieVide = (s: Saisie) => !s.question.trim() && !s.titre && !s.description && !s.tags;

export function AjoutWidget({ vueId, onAjouter, onFermer }: { vueId: string; onAjouter: (w: WidgetQuestion) => Promise<void>; onFermer: () => void }) {
  const cle = `analyse:ajout:${vueId}`;
  const [saisie, setSaisie] = useState<Saisie>(() => ({ ...SAISIE_VIDE, ...lireBrouillon<Partial<Saisie>>(cle) }));
  useEffect(() => { ecrireBrouillon(cle, saisie, saisieVide); }, [cle, saisie]);
  const { question, titre, description, taille, tags } = saisie;
  const changer = (champs: Partial<Saisie>) => setSaisie((s) => ({ ...s, ...champs }));
  const [refusEnregistrement, setRefusEnregistrement] = useState<unknown>(null);
  const q = useQuestion(vueId);
  const { etat, enAttente } = q;
  const reponse = etat?.statut === "fait" ? etat : null;
  const pret = reponse?.config && reponse.donnees && !reponse.refus ? reponse.config : null;

  function oublier() {
    q.clore();
    effacerBrouillon(cle);
  }

  function demander(e?: FormEvent) {
    e?.preventDefault();
    if (enAttente || question.trim().length < 3) return;
    changer({ titre: "" });
    setRefusEnregistrement(null);
    void q.poser(question.trim());
  }

  async function ajouter() {
    if (!pret || !reponse) return;
    setRefusEnregistrement(null);
    try {
      await onAjouter({
        id: nouvelId(),
        type: "question",
        titre: (titre.trim() || pret.title).slice(0, 80),
        question: reponse.question,
        config: pret,
        taille,
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(lireTags(tags).length ? { tags: lireTags(tags) } : {}),
      });
      oublier();
      onFermer();
    } catch (err) {
      setRefusEnregistrement(err);
    }
  }

  return (
    <section aria-label="Ajouter un widget" className="flex flex-col gap-3 rounded-xl border border-trait bg-surface p-3">
      <form onSubmit={demander} className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-0 flex-1 basis-64 flex-col gap-1 text-xs text-douce">
          Quelle statistique veux-tu voir ?
          <input
            value={question}
            onChange={(e) => changer({ question: e.target.value })}
            maxLength={500}
            placeholder="Ex. : vitesse en tok/s par modèle Ollama sur 7 jours"
            className={CHAMP}
          />
        </label>
        <Bouton variante="primaire" enCours={enAttente} libelleEnCours="Question en cours…" disabled={question.trim().length < 3} onClick={() => demander()}>
          {reponse ? "Reposer la question" : "Demander"}
        </Bouton>
        <Bouton variante="fantome" onClick={() => { oublier(); onFermer(); }}>
          Annuler
        </Bouton>
      </form>
      <p className="text-xs text-douce">Le modèle local écrit la requête sur le PC (25 à 60 s) ; le NAS la vérifie et l'exécute en lecture seule. La période est celle de la question : la barre de filtres ne s'y applique pas.</p>
      <SuiviQuestion q={q} />
      {reponse?.refus && <p role="alert" className="rounded-md border border-danger bg-danger-fond px-3 py-2 text-[13px] text-encre">Requête refusée : {reponse.refus}. Reformule la question.</p>}
      {pret && reponse?.donnees && (
        <>
          <div className="rounded-lg border border-trait p-3">
            <GraphiqueLibre config={pret} donnees={reponse.donnees} />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="flex min-w-0 flex-col gap-1 text-xs text-douce">
              Titre
              <input className={CHAMP} value={titre || pret.title} maxLength={80} onChange={(e) => changer({ titre: e.target.value })} />
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-xs text-douce">
              Tags (séparés par des virgules, 5 au plus)
              <input className={CHAMP} value={tags} maxLength={130} placeholder="Ex. : local, vitesse" onChange={(e) => changer({ tags: e.target.value })} />
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-xs text-douce sm:col-span-2">
              Description (facultative)
              <textarea className={`${CHAMP} h-16 py-1 md:h-14`} value={description} maxLength={300} onChange={(e) => changer({ description: e.target.value })} />
            </label>
            <ChoixTaille valeur={taille} onChange={(t) => changer({ taille: t })} />
          </div>
          {refusEnregistrement !== null && (
            <p role="alert" className="rounded-md border border-danger bg-danger-fond px-3 py-2 text-[13px] text-encre">
              Widget non ajouté : {lireErreur(refusEnregistrement).message}
            </p>
          )}
          <div>
            <Bouton variante="primaire" libelleEnCours="Ajout…" onClick={ajouter}>
              Ajouter à la vue
            </Bouton>
          </div>
        </>
      )}
    </section>
  );
}
