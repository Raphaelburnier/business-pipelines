// La carte d'action proposée sous la recherche des runs (21.1). La recherche texte filtre déjà
// la liste ; la carte arrive ensuite, si le service de décision du harness en propose une.
import { useEffect, useState } from "react";
import { useSource } from "../donnees/contexte";
import { ATTENTE_FRAPPE_MS, affichageRapide, texteAInterroger, type PropositionRapide } from "../donnees/decisionsRapides";
import { lireErreur } from "../donnees/erreurs";

export function CarteRapide({ texte, aller, ouvrirActivite }: { texte: string; aller: (href: string) => void; ouvrirActivite?: () => void }) {
  const { source } = useSource();
  const [proposition, setProposition] = useState<PropositionRapide | null>(null);
  const [attente, setAttente] = useState(false);

  useEffect(() => {
    setProposition(null);
    setAttente(false);
    const demande = texteAInterroger(texte);
    const interroger = source.decisionsRapides?.bind(source);
    if (!demande || !interroger) return undefined;
    // Seule la dernière frappe a le droit d'écrire l'état : une réponse lente arrivée après
    // un nouveau texte est écartée.
    let actuelle = true;
    const minuterie = window.setTimeout(() => {
      setAttente(true);
      interroger(demande)
        .then((p) => actuelle && setProposition(p))
        .catch((err: unknown) => actuelle && setProposition({ etat: "repli", message: `Cartes d'action indisponibles : ${lireErreur(err).message}` }))
        .finally(() => actuelle && setAttente(false));
    }, ATTENTE_FRAPPE_MS);
    return () => {
      actuelle = false;
      window.clearTimeout(minuterie);
    };
  }, [texte, source]);

  const vue = affichageRapide(proposition);
  const carte = vue.carte?.destination.type === "activite" && !ouvrirActivite ? null : vue.carte;

  if (attente) {
    return (
      <p className="text-[12px] text-douce" aria-live="polite">
        Recherche d'une action proposée…
      </p>
    );
  }
  if (!carte && !vue.badge && !vue.message) return null;

  return (
    <div className="flex flex-col gap-2" aria-live="polite">
      {carte && (
        <button
          type="button"
          onClick={() => (carte.destination.type === "adresse" ? aller(carte.destination.href) : ouvrirActivite?.())}
          className="flex w-full items-center justify-between gap-3 rounded-xl border border-trait bg-surface px-4 py-3 text-left hover:border-accent sm:max-w-md"
        >
          <span className="flex min-w-0 flex-col">
            <span className="text-[11px] uppercase tracking-wide text-douce">Action proposée</span>
            <span className="truncate font-medium text-encre">{carte.titre}</span>
          </span>
          <span className="shrink-0 text-[12px] text-douce">Ouvrir l'écran</span>
        </button>
      )}
      {(vue.badge || vue.message) && (
        <p className="flex flex-wrap items-center gap-2 text-[12px] text-douce">
          {vue.badge && <span className="ao-maquette">{vue.badge}</span>}
          {vue.message}
        </p>
      )}
    </div>
  );
}
