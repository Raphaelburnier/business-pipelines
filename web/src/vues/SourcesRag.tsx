import type { MessageChat } from '../types';

export function SourcesRag({ rag, contenu }: { rag: NonNullable<MessageChat['rag']>; contenu: string }) {
  const cites = new Set([...contenu.matchAll(/\[(R[0-9]+)\]/g)].map((m) => m[1]));
  return <section aria-label="Sources documentaires" className="mr-auto w-full max-w-[92%] rounded-lg border border-trait p-3 text-xs">
    <p className="font-semibold">Sources documentaires · {rag.etat}</p>
    {rag.avertissements.map((a) => <p key={a} role="status" className="mt-1 text-douce">{a}</p>)}
    {rag.sources.map((s) => <details key={s.repere} className="mt-2 break-words rounded border border-trait p-2">
      <summary className="cursor-pointer">[{s.repere}] {s.titre} · {cites.has(s.repere) ? 'citée' : 'consultée'}{s.origine === 'graphe' ? ' · via le graphe' : ''}</summary>
      <p className="mt-2">{s.vault} · {s.chemin} · lignes {s.ligne_debut} à {s.ligne_fin}</p>
      <p>Indexation {s.indexe_le}{Date.now() - Date.parse(s.indexe_le) > 86_400_000 ? ' · index ancien' : ''}</p>
      <blockquote className="my-2 whitespace-pre-wrap border-l-2 border-trait pl-2">{s.extrait}</blockquote>
      {s.lien && <p>Lien {s.lien.relation} · {s.lien.source} → {s.lien.cible}</p>}
      <a href={s.ouvrir} className="text-accent underline">Ouvrir dans Obsidian</a>
      <p className="mt-1 text-douce">L’extrait conserve la version consultée. La note peut avoir changé depuis son indexation.</p>
    </details>)}
  </section>;
}
