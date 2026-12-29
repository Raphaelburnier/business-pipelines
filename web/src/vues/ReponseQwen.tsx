// Une réponse de Qwen (28.3) : son attente, puis ce qu'il a réellement lu. Les lectures sont
// relevées par le service du PC, jamais déclarées par le modèle.
import { useHorloge } from "../donnees/contexte";
import { duree } from "../format";
import type { MessageChat } from "../types";

type Locale = NonNullable<MessageChat["local"]>;

const LECTURES: Record<string, string> = {
  list_runs: "Liste des runs",
  get_run: "Run",
  get_step_log: "Journal d'étape",
  get_state: "État des machines",
  get_taskboard: "TaskBoard",
  list_pull_requests: "PR ouvertes",
  vault_search: "Recherche dans le vault",
  vault_read: "Note du vault",
  Read: "Fichier de code",
  Grep: "Recherche dans le code",
  Glob: "Recherche de fichiers",
};

/** Le temps écoulé remplace l'affichage mot à mot : la réponse arrive d'un bloc. */
export function AttenteQwen({ message }: { message: MessageChat }) {
  const maintenant = useHorloge(1000);
  if (message.statut === "queued") return <span className="text-douce">Envoi à Qwen, sur ton PC…</span>;
  return <span className="text-douce">Qwen réfléchit depuis {duree(Math.max(0, maintenant - Date.parse(message.creeLe)))}…</span>;
}

export function LecturesQwen({ local }: { local: Locale }) {
  const reussies = local.lectures.filter((l) => l.ok).length;
  const resume = reussies ? `${reussies} ${reussies > 1 ? "lectures" : "lecture"}` : "Réponse sans source lue";
  return (
    <section aria-label="Lectures de Qwen" className="mr-auto w-full max-w-[92%] rounded-lg border border-trait px-3 py-2 text-xs">
      <p className={reussies ? "font-semibold" : "font-semibold text-alerte"}>
        {resume}
        {local.dureeMs !== null && <span className="font-normal text-douce"> · {duree(local.dureeMs)}</span>}
      </p>
      {local.lectures.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer py-1 text-douce">Voir ce que Qwen a lu</summary>
          <ul className="mt-1 flex flex-col gap-1">
            {local.lectures.map((l, i) => (
              <li key={i} className="min-w-0 [overflow-wrap:anywhere]">
                {LECTURES[l.nom] ?? l.nom}
                {l.cible && <> : <code>{l.cible}</code></>}
                {!l.ok && <span className="text-danger"> (échec)</span>}
              </li>
            ))}
          </ul>
          {local.depots.length > 0 && (
            <p className="mt-2 text-douce [overflow-wrap:anywhere]">
              Code disponible : {local.depots.map((d) => `${d.id} ${d.sha.slice(0, 7)}`).join(", ")}
            </p>
          )}
        </details>
      )}
    </section>
  );
}
