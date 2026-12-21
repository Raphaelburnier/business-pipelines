import { useEffect, useState } from "react";
import { useSource } from "../donnees/contexte";
import { ErreurApi } from "../donnees/erreurs";
import type {
  EtatRevueLocale,
  RevueLocale as Travail,
} from "../donnees/revuesLocales";
import { Bouton } from "./Bouton";

export function RevueLocale({
  depot,
  numero,
  headSha,
  baseSha,
  operateur,
}: {
  depot: string;
  numero: number;
  headSha: string;
  baseSha: string;
  operateur: boolean;
}) {
  const { source } = useSource();
  const [etat, setEtat] = useState<EtatRevueLocale | null>(null);
  const [travail, setTravail] = useState<Travail | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [occupe, setOccupe] = useState(false);
  const [id, setId] = useState<number | null>(null);
  const cle = `revue-locale:${source.nom}:${depot}:${numero}`;

  useEffect(() => {
    setEtat(null);
    setTravail(null);
    setErreur(null);
    try {
      const lu = Number(localStorage.getItem(cle));
      setId(Number.isSafeInteger(lu) && lu > 0 ? lu : null);
    } catch {
      setId(null);
    }
  }, [cle]);

  useEffect(() => {
    let arrete = false;
    let minuterie: ReturnType<typeof setTimeout>;
    async function relever() {
      // L'historique peut disparaître sans rendre le PC indisponible. Une lecture
      // en échec ne doit donc ni masquer la capacité ni bloquer un nouveau départ.
      const [capacite, historique] = await Promise.allSettled([
        Promise.resolve()
          .then(() => source.etatRevueLocale?.())
          .then(
            (e) => {
              if (!arrete) setEtat(e ?? null);
              return e;
            },
            (error) => {
              if (!arrete) setEtat(null);
              throw error;
            },
          ),
        Promise.resolve().then(() =>
          id && source.revueLocale ? source.revueLocale(id) : null,
        ),
      ]);
      if (arrete) return;
      let message =
        capacite.status === "rejected"
          ? "État du PC indisponible. Réessai automatique dans quelques secondes."
          : null;
      if (historique.status === "fulfilled") {
        setTravail(historique.value);
      } else if (
        historique.reason instanceof ErreurApi &&
        historique.reason.code === 404
      ) {
        setId(null);
        setTravail(null);
        try {
          localStorage.removeItem(cle);
        } catch {
          /* L'état en mémoire suffit à débloquer le bouton. */
        }
      } else {
        message ??=
          "Résultat de la revue temporairement indisponible. Réessai automatique dans quelques secondes.";
      }
      setErreur(message);
      if (!arrete) minuterie = setTimeout(relever, id ? 3000 : 15000);
    }
    void relever();
    return () => {
      arrete = true;
      clearTimeout(minuterie);
    };
  }, [source, cle, id]);

  async function lancer() {
    if (!source.demanderRevueLocale || occupe) return;
    setOccupe(true);
    setErreur(null);
    try {
      const r = await source.demanderRevueLocale({ depot, pr: numero });
      setId(r.id);
      try {
        localStorage.setItem(cle, String(r.id));
      } catch {
        /* Le résultat reste conservé sur le serveur. */
      }
      const t = await source.revueLocale?.(r.id);
      if (t) setTravail(t);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Revue locale indisponible.");
    } finally {
      setOccupe(false);
    }
  }
  const enCours =
    travail?.statut === "a_faire" || travail?.statut === "en_cours";
  const perime =
    travail &&
    (travail.perime ||
      travail.charge.head_sha !== headSha ||
      travail.charge.base_sha !== baseSha);
  const revue = travail?.statut === "fait" ? travail.resultat?.review : null;
  return (
    <section
      className="flex min-w-0 flex-col gap-2 border-t border-trait pt-2"
      aria-label="Revue locale de la PR"
    >
      <p className="m-0 text-[12px] text-douce">
        Revue locale consultative · {etat?.model ?? "Qwen2.5-Coder 7B"} ·{" "}
        {etat?.model_origin === "qlora"
          ? "affiné QLoRA"
          : "modèle de base, non affiné"}
      </p>
      <Bouton
        onClick={lancer}
        disabled={
          !operateur || !etat?.active || !etat.available || Boolean(enCours)
        }
        enCours={occupe}
      >
        {enCours ? "Revue locale en cours…" : "Revue locale"}
      </Bouton>
      {!etat && !erreur && (
        <p role="status" className="m-0 text-[12px]">
          Vérification du PC et du modèle…
        </p>
      )}
      {etat && !etat.available && (
        <p className="m-0 text-[12px]">
          {etat.reason ?? "Modèle indisponible."}
        </p>
      )}
      {erreur && (
        <p role="alert" className="m-0 text-[12px]">
          {erreur}
        </p>
      )}
      {perime && (
        <p role="status" className="m-0 text-[12px]">
          Résultat périmé : les révisions de la PR ont changé ou leur relevé est
          trop ancien.
        </p>
      )}
      {travail?.erreur && (
        <p role="alert" className="m-0 text-[12px]">
          {travail.erreur}
        </p>
      )}
      {revue && (
        <div className="min-w-0 text-[13px]">
          <p className="m-0">
            <strong>{revue.verdict}</strong> · risque {revue.risk_level} · avis
            consultatif
          </p>
          <p>{revue.summary}</p>
          {revue.findings.map((f, i) => (
            <details key={i} className="min-w-0">
              <summary className="[overflow-wrap:anywhere]">
                {f.file}:{f.line} · {f.category}
              </summary>
              <p>{f.explanation}</p>
              <pre className="max-w-full overflow-x-auto text-[12px]">
                {f.suggested_patch}
              </pre>
            </details>
          ))}
          <p className="text-[12px] text-douce">
            Aucun patch appliqué. Les contrôles de fusion restent requis.
          </p>
        </div>
      )}
    </section>
  );
}
