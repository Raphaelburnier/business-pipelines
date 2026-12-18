// Édition d'une vue personnelle (lots 22.4 et 22.5). Le brouillon reste dans la page jusqu'à
// « Enregistrer » ; le serveur revalide chaque widget et renvoie la raison d'un refus.
// Depuis 22.5, l'éditeur ne change que titre, description, taille, tags et ordre : ce qu'un widget
// montre vient de sa question au modèle local, ou de la vue préconfigurée d'où il est copié.
// Les déplacements passent par des boutons ↑ ↓ : pas de glisser-déposer, utilisable au doigt.
import { useState, type ReactNode } from "react";
import { Bouton } from "../composants/Bouton";
import { lireErreur } from "../donnees/erreurs";
import { enregistrerVue } from "./api";
import { CHAMP, ChoixTaille, lireTags } from "./AjoutWidget";
import { estQuestion, type VuePerso, type WidgetPerso } from "./presets";

function LigneWidget({ widget, rang, total, onChange, onDeplacer, onSupprimer }: {
  widget: WidgetPerso;
  rang: number;
  total: number;
  onChange: (w: WidgetPerso) => void;
  onDeplacer: (sens: -1 | 1) => void;
  onSupprimer: () => void;
}) {
  // Le texte saisi garde ses virgules en cours de frappe ; la liste de tags en est déduite.
  const [tags, setTags] = useState((widget.tags ?? []).join(", "));
  const maj = (partiel: Partial<WidgetPerso>) => onChange({ ...widget, ...partiel } as WidgetPerso);

  return (
    <li className="flex flex-col gap-2 rounded-lg border border-trait bg-surface p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate text-xs text-douce">
          Widget {rang} sur {total}
          {estQuestion(widget) ? ` · « ${widget.question} »` : ""}
        </span>
        <div className="flex shrink-0 gap-1">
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
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="flex min-w-0 flex-col gap-1 text-xs text-douce">
          Titre
          <input className={CHAMP} value={widget.titre} maxLength={80} onChange={(e) => maj({ titre: e.target.value })} />
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-xs text-douce">
          Tags (séparés par des virgules, 5 au plus)
          <input
            className={CHAMP}
            value={tags}
            maxLength={130}
            onChange={(e) => {
              setTags(e.target.value);
              const liste = lireTags(e.target.value);
              maj({ tags: liste.length ? liste : undefined });
            }}
          />
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-xs text-douce sm:col-span-2">
          Description (facultative)
          <textarea className={`${CHAMP} h-16 py-1 md:h-14`} value={widget.description ?? ""} maxLength={300} onChange={(e) => maj({ description: e.target.value || undefined })} />
        </label>
        <ChoixTaille valeur={widget.taille} onChange={(taille) => maj({ taille })} />
      </div>
    </li>
  );
}

export function EditeurVue({ vue, apercu, onEnregistree, onAnnuler }: {
  vue: VuePerso;
  apercu: (widgets: WidgetPerso[]) => ReactNode;
  onEnregistree: (vue: VuePerso) => void;
  onAnnuler: () => void;
}) {
  const [brouillon, setBrouillon] = useState<VuePerso>(vue);
  const [erreur, setErreur] = useState<unknown>(null);
  const widgets = brouillon.widgets;
  const changerWidgets = (liste: WidgetPerso[]) => setBrouillon((b) => ({ ...b, widgets: liste }));

  function deplacer(i: number, sens: -1 | 1) {
    const j = i + sens;
    if (j < 0 || j >= widgets.length) return;
    const liste = [...widgets];
    const [deplace] = liste.splice(i, 1);
    if (!deplace) return;
    liste.splice(j, 0, deplace);
    changerWidgets(liste);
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
        <label className="flex min-w-0 flex-col gap-1 text-xs text-douce">
          Nom de la vue
          <input className={`${CHAMP} min-w-56`} value={brouillon.libelle} maxLength={40} onChange={(e) => setBrouillon((b) => ({ ...b, libelle: e.target.value }))} />
        </label>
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
      {widgets.length === 0 && <p className="text-[13px] text-douce">Enregistre la vue, puis « Ajouter un widget » pour demander une statistique au modèle local.</p>}
      <ol className="flex flex-col gap-2">
        {widgets.map((w, i) => (
          <LigneWidget
            key={w.id}
            widget={w}
            rang={i + 1}
            total={widgets.length}
            onChange={(nouveau) => changerWidgets(widgets.map((x, j) => (j === i ? nouveau : x)))}
            onDeplacer={(sens) => deplacer(i, sens)}
            onSupprimer={() => changerWidgets(widgets.filter((_, j) => j !== i))}
          />
        ))}
      </ol>
      {widgets.length > 0 && (
        <>
          <h2 className="text-sm font-semibold text-encre">Aperçu</h2>
          {apercu(widgets)}
        </>
      )}
    </section>
  );
}
