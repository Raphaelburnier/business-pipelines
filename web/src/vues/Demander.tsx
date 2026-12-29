// « Demander au cockpit » (§11.7) : comprendre un run, un coût, un échec, sans rien lancer.
//
// Le toggle choisit qui répond à la prochaine question : l'assistant du cockpit (instantané
// des runs), ou un conseiller Claude ou Codex qui part du vault et lit le cockpit par ses
// outils. Un conseiller peut proposer une mission, une livraison ou une fusion : la carte
// s'affiche sous sa réponse et seul ton clic agit.
// Les réponses viennent du runner du NAS : le chat reste disponible quand le PC dort. Seul Qwen
// répond depuis le PC (28.3) : il lit et répond, et il est grisé avec son motif sinon.
// Pendant une réponse, le fil arrive par son propre flux SSE (`/api/chat/<id>/flux`).
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useTexteBrouillon } from "../donnees/brouillons";
import { useCharge, useHorloge, useSource } from "../donnees/contexte";
import { depuis, usd } from "../format";
import { retenirFilDemander } from "../navigation";
import type { AgentChat, FilDetaille, ListeFils, MessageChat, Repondant } from "../types";
import { Erreur, Titre, Vide } from "../ui";
import { EtatErreur, EtatVide, Squelette } from "../composants/Etats";
import { ActionsChat } from "./ActionsChat";
import { AttenteQwen, LecturesQwen } from "./ReponseQwen";
import { SourcesRag } from "./SourcesRag";
import { lireErreur } from "../donnees/erreurs";

const AGENTS: AgentChat[] = ["cockpit", "claude", "codex"];
const NOMS: Record<Repondant, string> = { cockpit: "Cockpit", claude: "Claude", codex: "Codex", qwen: "Qwen" };

const EXEMPLES: Record<Repondant, string[]> = {
  cockpit: ["Pourquoi le dernier run a échoué ?", "Qu'est-ce qui coûte le plus ce mois-ci ?", "Le PC est-il disponible pour lancer une tâche ?"],
  claude: ["Que devrais-je prioriser cette semaine d'après mes notes ?", "Écris la mission pour la prochaine étape du cockpit", "Y a-t-il une livraison prête ?"],
  codex: ["Critique l'architecture du cockpit d'après mes notes", "Explique-moi le protocole MCP simplement", "Quelles PR peuvent être fusionnées ?"],
  qwen: ["Quel est le dernier run qui a échoué ?", "Dans le moteur, où est écrit le verrou de la carte graphique ?", "Qu'ai-je décidé pour l'accès SSH du NAS ?"],
};

const INTRO: Record<Repondant, string> = {
  cockpit: "Pose une question sur tes runs, tes machines ou tes coûts. Le cockpit explique, il ne lance rien.",
  claude: "Claude part de ton vault et lit le cockpit au besoin, en prenant le temps de réfléchir. Il peut écrire une mission ou préparer une livraison : tu confirmes d'un clic.",
  codex: "Codex part de ton vault et lit le cockpit au besoin, avec un effort de raisonnement élevé. Il peut écrire une mission ou préparer une fusion : tu confirmes d'un clic.",
  qwen: "Qwen tourne sur ton PC. Il lit le cockpit, le code et le vault, puis répond d'ordinaire en moins de deux minutes, avec la liste de ce qu'il a lu. C'est un petit modèle : vérifie ce qui compte.",
};

const lireAgent = (brut: string): Repondant => (brut === "qwen" || AGENTS.includes(brut as AgentChat) ? (brut as Repondant) : "cockpit");
const modeleDe = (liste: ListeFils | null, agent: Repondant) => agent === "qwen" ? liste?.repondantLocal?.modele : liste?.agents?.find((a) => a.id === agent)?.modele ?? (agent === "cockpit" ? liste?.modele : undefined);

const enCours = (fil: FilDetaille | null) => !!fil?.messages.some((m) => m.role === "assistant" && (m.statut === "queued" || m.statut === "streaming"));

function Bulle({ message, aller }: { message: MessageChat; aller: (href: string) => void }) {
  if (message.role === "user") {
    return <div className="ml-auto max-w-[85%] whitespace-pre-wrap break-words rounded-xl rounded-br-sm bg-accent px-3 py-2 text-sm text-sur-accent">{message.contenu}</div>;
  }
  const agent: Repondant = message.local ? "qwen" : message.agent ?? "cockpit";
  const attend = message.statut === "queued" || message.statut === "streaming";
  return (
    <>
      <div className={`mr-auto max-w-[92%] whitespace-pre-wrap break-words rounded-xl rounded-bl-sm border px-3 py-2 text-sm ${message.statut === "failed" ? "border-danger bg-danger-fond text-danger" : "border-trait bg-carte"}`}>
        {agent !== "cockpit" && <span className="mb-1 block text-[11px] font-semibold text-douce">{NOMS[agent]}</span>}
        {message.local && attend && <AttenteQwen message={message} />}
        {!message.local && message.statut === "queued" && <span className="text-douce">En file sur le runner du NAS…</span>}
        {!message.local && message.statut === "streaming" && !message.contenu && agent !== "cockpit" && <span className="text-douce">Réfléchit et consulte le vault…</span>}
        {message.contenu}
        {message.statut === "streaming" && <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-accent align-middle" aria-label="réponse en cours" />}
      </div>
      <ActionsChat actions={message.actions} aller={aller} />
      {message.local && message.statut === "complete" && <LecturesQwen local={message.local} />}
      {message.rag && <SourcesRag rag={message.rag} contenu={message.contenu} />}
    </>
  );
}

export function Demander({ filId, aller }: { filId: string | null; aller: (href: string) => void }) {
  const { source } = useSource();
  // L'horloge ne sert qu'à rafraîchir « il y a… » : un fil créé après son dernier tic
  // serait daté dans le futur, d'où Date.now() au rendu.
  useHorloge(30_000);
  const [tourListe, setTourListe] = useState(0);
  const liste = useCharge((s) => s.fils(), [tourListe]);
  const [fil, setFil] = useState<FilDetaille | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  // Une question pré-remplie par un autre écran (« Expliquer cette étape ») : lue une fois,
  // puis retirée de l'adresse pour qu'un rechargement ne la remette pas. Sinon, la question en
  // cours de saisie survit au rechargement jusqu'à son envoi.
  const [question, setQuestion, oublierQuestion] = useTexteBrouillon("demander:question");
  useEffect(() => {
    const prerempli = new URLSearchParams(window.location.search).get("question");
    if (prerempli !== null) {
      setQuestion(prerempli);
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, [setQuestion]);
  const [envoi, setEnvoi] = useState(false);
  // Le répondant choisi est retenu pour les prochaines questions, sur cet appareil.
  const [agentBrut, setAgentBrut] = useTexteBrouillon("demander:agent");
  const choisi = lireAgent(agentBrut);
  const qwen = liste.donnees?.repondantLocal;
  // Qwen désactivé sur ce cockpit : le choix retenu sur l'appareil ne vaut plus.
  const agent: Repondant = choisi === "qwen" && liste.donnees && !qwen ? "cockpit" : choisi;
  const [documentaire, setDocumentaire] = useState(false);
  const [runId, setRunId] = useState("");
  const runs = useCharge((s) => documentaire ? s.runs({ limite: 20 }) : Promise.resolve([]), [documentaire]);
  const bas = useRef<HTMLDivElement>(null);

  const relire = useCallback(async () => {
    if (!filId) return setFil(null);
    try {
      const lu = await source.fil(filId);
      setFil(lu);
      setErreur(lu ? null : "conversation introuvable");
      // Le menu ramène à ce fil ; un fil disparu ne doit plus y ramener.
      retenirFilDemander(lu ? filId : null);
    } catch (err) {
      setErreur(lireErreur(err).message);
    }
  }, [source, filId]);

  useEffect(() => {
    void relire();
  }, [relire]);

  // Tant qu'une réponse s'écrit, le fil arrive par son flux ; la liste est relue ensuite.
  const actif = enCours(fil);
  useEffect(() => {
    if (!actif || !filId) {
      setTourListe((t) => t + 1);
      return;
    }
    return source.ecouterFil(filId, setFil, () => setTourListe((t) => t + 1));
  }, [actif, filId, source]);

  // Le PC s'allume, s'éteint ou se libère sans que rien ne change ici : l'état de Qwen se relit.
  const suivreQwen = !!qwen;
  useEffect(() => {
    if (!suivreQwen) return;
    const t = setInterval(() => { if (!document.hidden) setTourListe((n) => n + 1); }, agent === "qwen" ? 5_000 : 15_000);
    return () => clearInterval(t);
  }, [suivreQwen, agent]);

  // Accolades obligatoires : les navigateurs récents font rendre une promesse à
  // scrollIntoView, que React prendrait pour une fonction de nettoyage.
  useEffect(() => {
    bas.current?.scrollIntoView({ block: "end" });
  }, [fil?.messages.length, fil?.messages.at(-1)?.contenu.length]);

  const nouvelle = () => {
    retenirFilDemander(null);
    aller("/demander");
  };

  const plafond = liste.donnees?.usage.bloque ?? false;
  // Le plafond suit l'abonnement, que Qwen ne consomme pas.
  const bloque = plafond && agent !== "qwen";
  const peutEnvoyer = !envoi && !actif && !bloque && (agent !== "qwen" || !!qwen?.disponible) && question.trim().length > 0 && (!documentaire || (!!runId && agent === "cockpit" && !!liste.donnees?.ragDisponible));

  async function envoyer(event?: FormEvent) {
    event?.preventDefault();
    if (!peutEnvoyer) return;
    setEnvoi(true);
    setErreur(null);
    try {
      const suite = await source.poser(question.trim(), filId, agent, documentaire ? { mode: "rag", runId } : undefined);
      oublierQuestion();
      setFil(suite);
      if (suite.id !== filId) aller(`/demander/${encodeURIComponent(suite.id)}`);
    } catch (err) {
      setErreur(lireErreur(err).message);
    } finally {
      setEnvoi(false);
    }
  }

  const touche = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) void envoyer(event);
  };

  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[17rem_minmax(0,1fr)]">
      <aside className={`flex min-h-0 flex-col gap-2 rounded-xl border border-trait bg-surface p-3 ${filId ? "hidden lg:flex" : ""}`}>
        <button type="button" onClick={nouvelle} className="rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-sur-accent">
          Nouvelle question
        </button>
        <Titre compteur={liste.donnees?.fils.length}>Conversations</Titre>
        {liste.erreur && <EtatErreur titre="Conversations illisibles" message={liste.erreur} detail={liste.detail} onReessayer={liste.recharger} />}
        {liste.chargement && !liste.erreur && <Squelette lignes={4} libelle="Lecture des conversations…" />}
        {liste.donnees && !liste.donnees.fils.length && <EtatVide icone="vide" message="Aucune conversation pour l'instant." />}
        <ul className="flex min-h-0 flex-col gap-1 overflow-y-auto">
          {liste.donnees?.fils.map((f) => (
            <li key={f.id}>
              <button
                type="button"
                onClick={() => aller(`/demander/${encodeURIComponent(f.id)}`)}
                aria-current={f.id === filId ? "page" : undefined}
                className={`flex w-full flex-col rounded-lg border px-2 py-1.5 text-left hover:border-accent ${f.id === filId ? "border-accent bg-carte" : "border-trait bg-carte"}`}
              >
                <span className="truncate text-sm font-semibold">{f.titre}</span>
                <span className="text-[11px] text-douce">il y a {depuis(f.majLe, Date.now())}</span>
              </button>
            </li>
          ))}
        </ul>
        {liste.donnees && (
          <p className={`mt-auto text-[11px] ${plafond ? "text-danger" : "text-douce"}`} title="Dépense du chat, suivie à part des runs">
            {usd(liste.donnees.usage.coutEquivalentUsd)} sur {usd(liste.donnees.usage.plafondUsd)} ce mois
            {plafond && " : plafond atteint, le chat reprend le mois prochain"}
          </p>
        )}
      </aside>

      <section className="flex min-h-[60vh] min-w-0 flex-col rounded-xl border border-trait bg-surface">
        <header className="flex flex-wrap items-center gap-2 border-b border-trait px-3 py-2">
          {filId && (
            <button type="button" onClick={() => aller("/demander")} className="text-xs text-douce hover:text-accent lg:hidden">
              ← conversations
            </button>
          )}
          <span className="min-w-0 flex-1 basis-24 truncate text-sm font-semibold">{fil?.titre ?? "Nouvelle question"}</span>
          <span className="ml-auto hidden whitespace-nowrap text-[11px] text-douce sm:inline">
            {NOMS[agent]}{modeleDe(liste.donnees, agent) ? ` ${modeleDe(liste.donnees, agent)}` : ""} {agent === "qwen" ? "sur ton PC" : "via le NAS"} · {agent === "cockpit" || agent === "qwen" ? "lecture seule" : "propose, tu confirmes"}
          </span>
          <div role="group" aria-label="Qui répond" className="flex shrink-0 overflow-hidden rounded-lg border border-trait text-xs">
            {(qwen ? [...AGENTS, "qwen" as const] : AGENTS).map((a) => (
              <button
                key={a}
                type="button"
                aria-pressed={agent === a}
                disabled={a === "qwen" && !qwen?.disponible}
                aria-describedby={a === "qwen" && !qwen?.disponible ? "motif-qwen" : undefined}
                onClick={() => { setAgentBrut(a); if (a !== "cockpit") setDocumentaire(false); }}
                title={modeleDe(liste.donnees, a) ?? undefined}
                className={`px-2.5 py-1 ${agent === a ? "bg-accent font-semibold text-sur-accent" : "bg-carte hover:text-accent"} disabled:opacity-50`}
              >
                {NOMS[a]}
              </button>
            ))}
          </div>
        </header>

        {/* Écrit à l'écran : une infobulle ne se lit pas au téléphone. Pendant une réponse, elle suffit. */}
        {qwen && !qwen.disponible && (
          <p id="motif-qwen" className={actif ? "sr-only" : "border-b border-trait px-3 py-1.5 text-xs text-douce [overflow-wrap:anywhere]"}>
            {qwen.motif === "Qwen occupé" ? "Qwen est occupé." : `Qwen indisponible : ${qwen.motif ?? "motif inconnu"}.`}
          </p>
        )}

        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3">
          {erreur && <Erreur>{erreur}</Erreur>}
          {!filId && (
            <Vide>
              <span className="block">{INTRO[agent]}</span>
              <span className="mt-3 flex flex-wrap justify-center gap-2">
                {EXEMPLES[agent].map((e) => (
                  <button key={e} type="button" onClick={() => setQuestion(e)} className="rounded-full border border-trait bg-surface px-3 py-1 text-xs hover:border-accent">
                    {e}
                  </button>
                ))}
              </span>
            </Vide>
          )}
          {fil?.messages.map((m) => <Bulle key={m.id} message={m} aller={aller} />)}
          <div ref={bas} />
        </div>

        {liste.donnees?.ragDisponible && <div className="flex flex-wrap items-center gap-2 border-t border-trait px-3 py-2 text-xs">
          <label className="flex items-center gap-2"><input type="checkbox" checked={documentaire} disabled={actif || envoi} onChange={(e) => { setDocumentaire(e.target.checked); if (e.target.checked) setAgentBrut("cockpit"); }} />Expliquer un run avec mes notes</label>
          {documentaire && <>
            <select aria-label="Run à expliquer" value={runId} disabled={actif || envoi || runs.chargement} onChange={(e) => setRunId(e.target.value)} className="max-w-full rounded border border-trait bg-carte p-2">
              <option value="">Choisir un run</option>
              {runs.donnees?.map((r) => <option key={r.id} value={r.id}>{r.id.slice(0, 8)} · {r.statut}</option>)}
            </select>
            {runs.erreur && <p role="alert">{String(runs.erreur)}</p>}
            {!runs.chargement && runs.donnees?.length === 0 && <p>Aucun run disponible.</p>}
          </>}
        </div>}
        <form onSubmit={envoyer} className="flex items-end gap-2 border-t border-trait p-2">
          <textarea
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={touche}
            rows={2}
            maxLength={4000}
            disabled={bloque}
            placeholder={bloque ? "Plafond mensuel atteint" : actif ? "Réponse en cours…" : `Ta question à ${NOMS[agent]} (Entrée pour envoyer, Maj+Entrée pour une ligne)`}
            aria-label={`Question à ${NOMS[agent]}`}
            className="min-h-[2.75rem] min-w-0 flex-1 resize-none rounded-lg border border-trait bg-carte px-3 py-2 text-sm"
          />
          <button type="submit" disabled={!peutEnvoyer} className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-sur-accent disabled:opacity-50">
            {envoi ? "Envoi…" : "Envoyer"}
          </button>
        </form>
      </section>
    </div>
  );
}
