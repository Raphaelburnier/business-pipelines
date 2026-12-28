// « À venir » : toutes les tâches au même endroit, filtrables. La feuille de route et les défauts
// vivent dans feuille.ts (une PR qui avance un point met son statut à jour) ; les tâches des
// projets sont les objectifs de l'atelier, ceux du calendrier.
import "./avenir.css";
import { nomRole } from "../donnees/agents-taches";
import { AgentsTache } from "../AgentsTache";
import { PoigneeTache } from "../PoigneeTache";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { dateCivile, FUSEAU, instantZurich } from "../calendrier/semaine";
import { formaterInstant } from "../dates";
import { useCharge, useSource } from "../donnees/contexte";
import { lignes, type OptionsMission, type PropositionPlan, type SpecMission } from "../donnees/missions";
import type { AttributionAvenir } from "../donnees/source";
import { type Objectif, type SourceCalendrier, sourceCalendrierApi, sourceCalendrierMaquette } from "../calendrier/api";
import { Planifier } from "../calendrier/Calendrier";
import { MOT_REPETITION } from "../calendrier/semaine";
import { DATE_AUDIT, DEFAUTS, LOTS, LOTS_PRIORISES, SUGGESTIONS, cadrerEtape, estAttribuable, raisonPreparation, libelleSuivi, projetObjectif, revisionObjectif, type Etape, type Statut, type Suivi } from "./feuille";
import { compter, construireTaches, filtrer, FILTRE_DEFAUT, parSeverite, projetsDisponibles, type Filtre, type Tache } from "./taches";
import { sensibiliteEtape } from "./sensibilite";
import { InterrupteurPrioritaire } from "../InterrupteurPrioritaire";
import { Icone } from "../icones";

const MOT_STATUT: Record<Statut, string> = { "a-faire": "à faire", "en-cours": "en cours", fait: "fait" };

function Pastille({ statut }: { statut: Statut }) {
  return <span className={`av-statut ${statut}`}>{MOT_STATUT[statut]}</span>;
}

export function SuiviPersistant({ suivi }: { suivi?: Suivi }) {
  return suivi ? <span className="av-description">Phase : {libelleSuivi(suivi)}{suivi.attente ? ` · ${suivi.attente}` : ""}</span> : null;
}

// Les sections dépliées à la main le restent d'une visite à l'autre, dans ce navigateur
// seulement. Sans stockage (navigation privée), tout repart replié.
const CLE_SECTIONS = "planning.sections-ouvertes";
function lireSections(): Set<string> {
  try {
    const liste: unknown = JSON.parse(window.localStorage.getItem(CLE_SECTIONS) ?? "[]");
    return new Set(Array.isArray(liste) ? liste.filter((cle): cle is string => typeof cle === "string") : []);
  } catch { return new Set(); }
}
function ecrireSections(sections: Set<string>) {
  try { window.localStorage.setItem(CLE_SECTIONS, JSON.stringify([...sections])); } catch { /* stockage refusé : l'état vaut pour la visite */ }
}
const avecOuSans = (sections: Set<string>, cle: string, present: boolean) => {
  const suite = new Set(sections);
  if (present) suite.add(cle); else suite.delete(cle);
  return suite;
};

/** Une description coupée à trois lignes dans le Planning ; « Lire la suite » la montre en entier. */
function DescriptionRepliable({ texte }: { texte: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [deplie, setDeplie] = useState(false);
  const [tronque, setTronque] = useState(false);
  // Mesurée à chaque changement de taille : un lot replié mesure zéro, puis le texte apparaît.
  useEffect(() => {
    const p = ref.current;
    if (!p || deplie || typeof ResizeObserver === "undefined") return;
    const observateur = new ResizeObserver(() => setTronque(p.scrollHeight > p.clientHeight + 1));
    observateur.observe(p);
    return () => observateur.disconnect();
  }, [deplie, texte]);
  return <>
    <p ref={ref} className={`av-description${deplie ? " deplie" : ""}`}>{texte}</p>
    {(tronque || deplie) && <button type="button" className="av-lien-action" aria-expanded={deplie} onClick={() => setDeplie((v) => !v)}>{deplie ? "Réduire" : "Lire la suite"}</button>}
  </>;
}

const STATUT_ATTRIBUTION: Record<string, string> = {
  queued: "en file", running: "en cours", waiting_quota: "en attente de quota", waiting_machine: "en attente du worker", waiting_freshness: "base à synchroniser",
  waiting_approval: "en attente d'arbitrage", waiting_auth: "en attente d'authentification", paused: "en pause", succeeded: "terminé", completed: "terminé", failed: "échoué",
  cancelled: "annulé", review: "en revue",
};

const PREFIXES: Record<string, string> = { "business-pipelines": "BP ", "agent-orchestrator": "AO " };
const prefixeDepot = (projectId: string) => PREFIXES[projectId] ?? `${projectId} `;

// Pas de choix de runtime : un pipeline de développement planifie et relit avec Claude et code
// avec Codex. Exclure l'un des deux bloquait le plan ; le planificateur choisit étape par étape.
export function construireSpecAttribution(etape: Etape, projectId: string, criteres: string[], sensibleManuel = false): SpecMission {
  const ailleurs = etape.fichiers.filter((f) => !f.startsWith(prefixeDepot(projectId)));
  const sensibilite = sensibiliteEtape(etape);
  return cadrerEtape(etape, {
    projectId, objectif: `${etape.titre} — ${etape.detail}`, criteres,
    document: `${etape.detail}\n\nFichiers annoncés : ${etape.fichiers.join(", ")}.${sensibilite.sensible ? `\n\nSensibilité :\n${sensibilite.raisons.join("\n")}` : ""}`,
    directives: "Respecter les instructions du dépôt et produire une PR vérifiable.",
    exclusions: ailleurs.length ? `Ce run ne modifie que ${projectId}. Hors périmètre, à traiter dans une autre mission : ${ailleurs.join(", ")}.` : "",
    exigences: sensibilite.sensible || sensibleManuel ? ["revue-securite"] : [], runtimesExclus: ["omniroute"],
    contexte: { _roadmapObjective: { id: etape.id, revision: revisionObjectif(etape.id) ?? 1 } },
  }) as SpecMission;
}

type ChoixAgents = NonNullable<SpecMission["agents"]>;

export function AgentsAttribution({ projectId, index, choix, onChange, disabled, titre = "Agents du plan" }: {
  titre?: string; projectId: string; index: number; choix: ChoixAgents; onChange: (choix: ChoixAgents) => void; disabled: boolean;
}) {
  const { source } = useSource();
  const [options, setOptions] = useState<OptionsMission | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  useEffect(() => {
    let annule = false;
    setOptions(null); setErreur(null);
    source.preparerMission(projectId, index).then((o) => { if (!annule) setOptions(o); })
      .catch((err: unknown) => { if (!annule) setErreur(err instanceof Error ? err.message : String(err)); });
    return () => { annule = true; };
  }, [source, projectId, index]);
  return <fieldset className="av-choix-agents" disabled={disabled}>
    <legend>{titre}</legend>
    <p>Le choix automatique tient compte des disponibilités. Un agent choisi explicitement doit être disponible pour lancer le run.</p>
    {erreur && <p role="status">Choix des agents indisponible : {erreur}</p>}
    {!options && !erreur && <p>Chargement des agents compatibles…</p>}
    {options?.roles.map((r) => <label key={r.noeud}>{nomRole(r.noeud)}{r.type === "review" ? " · revue indépendante" : ""}
      <select aria-label={`Agent pour ${nomRole(r.noeud)}`} value={choix.find((c) => c.noeud === r.noeud)?.membre ?? ""} onChange={(e) => {
        const autres = choix.filter((c) => c.noeud !== r.noeud);
        onChange(e.target.value ? [...autres, { noeud: r.noeud, membre: e.target.value }] : autres);
      }}>
        <option value="">Automatique — orchestrateur</option>
        {r.membres.map((m) => <option key={m.id} value={m.id}>{m.nom} · {m.role} · {m.llm.via}</option>)}
      </select>
    </label>)}
  </fieldset>;
}

export function expliquerConflitAttribution(message: string): string {
  return /déjà attribué|objectif.*actif|OBJECTIF_OCCUPE/i.test(message)
    ? "Cet objectif vient d'être pris par un autre run. Son attribution affichée ci-dessus va être actualisée."
    : message;
}

function Attribution({ etape, attribution, projetNom, agentNom, onRefresh }: {
  etape: Etape;
  attribution: AttributionAvenir;
  projetNom: string;
  agentNom: string;
  onRefresh: () => void;
}) {
  const projectId = projetObjectif(etape.id);
  const { source } = useSource();
  const [ouvert, setOuvert] = useState(false);
  const [proposition, setProposition] = useState<{ spec: SpecMission; reponse: PropositionPlan } | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [attente, setAttente] = useState(false);
  const [sensibleManuel, setSensibleManuel] = useState(false);
  const [choixAgents, setChoixAgents] = useState<ChoixAgents>([]);
  const [choixModifies, setChoixModifies] = useState(false);
  const [indexAgents, setIndexAgents] = useState<number>(0);
  const [accepteDegrade, setAccepteDegrade] = useState(false);
  const [priorite, setPriorite] = useState<"haute" | "normale">(attribution.priorite === "haute" ? "haute" : "normale");
  const [reclassement, setReclassement] = useState(false);
  const [commandeId, setCommandeId] = useState<string | null>(null);
  // « Planifier » place le départ dans le calendrier au lieu de le lancer tout de suite (11.5).
  const [quand, setQuand] = useState<{ planifie: boolean; date: string; heure: string }>(() => {
    const demain = dateCivile(Date.now() + 86_400_000);
    return { planifie: false, date: demain.date, heure: "" };
  });
  const tentative = useRef<{ empreinte: string; requestId: string } | null>(null);
  async function proposer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formulaire = new FormData(event.currentTarget);
    const criteres = lignes(String(formulaire.get("criteres") || ""));
    if (!projectId) return;
    setChoixModifies(false);
    setErreur(null); setAttente(true);
    try {
      const spec = { ...construireSpecAttribution(etape, projectId, criteres, sensibleManuel), agents: choixAgents };
      const reponse = await source.proposerPlan(spec);
      setProposition({ spec, reponse }); setIndexAgents(reponse.plan?.pipeline.index ?? indexAgents); setAccepteDegrade(false);
    }
    catch (err) { setErreur(err instanceof Error ? err.message : String(err)); }
    finally { setAttente(false); }
  }

  async function recalculer() {
    if (!proposition) return;
    const spec = { ...proposition.spec, agents: choixAgents };
    setErreur(null); setAttente(true);
    try {
      const reponse = await source.proposerPlan(spec);
      setProposition({ spec, reponse });
      if (reponse.plan) setIndexAgents(reponse.plan.pipeline.index);
      setChoixModifies(false); setAccepteDegrade(false); tentative.current = null;
    } catch (err) { setErreur(err instanceof Error ? err.message : String(err)); }
    finally { setAttente(false); }
  }

  async function lancer() {
    if (!proposition?.reponse.empreinte || choixModifies) return;
    let notBefore: string | undefined;
    try { notBefore = quand.planifie ? instantZurich(quand.date, quand.heure || "00:00") : undefined; }
    catch (err) { setErreur(err instanceof Error ? err.message : String(err)); return; }
    setErreur(null); setAttente(true);
    try {
      const empreinte = proposition.reponse.empreinte;
      if (tentative.current?.empreinte !== empreinte) tentative.current = { empreinte, requestId: crypto.randomUUID() };
      await source.lancerPlan({ spec: proposition.spec, empreinte: proposition.reponse.empreinte,
        requestId: tentative.current.requestId, accepterDegrade: accepteDegrade,
        scheduling: notBefore ? { priority: priorite, source: "calendar", notBefore } : { priority: priorite } });
      setCommandeId("envoyée");
      setOuvert(false);
      onRefresh();
      setProposition(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setErreur(expliquerConflitAttribution(message));
      onRefresh();
    } finally { setAttente(false); }
  }

  async function reclasser(nouvelle: "haute" | "normale") {
    setErreur(null); setReclassement(true);
    try {
      await source.reclasserObjectif(etape.id, nouvelle);
      setPriorite(nouvelle);
      onRefresh();
    } catch (err) { setErreur(err instanceof Error ? err.message : String(err)); onRefresh(); }
    finally { setReclassement(false); }
  }

  const plan = proposition?.reponse;
  const indisponible = ["queued", "running", "paused", "waiting_quota", "waiting_machine", "waiting_freshness", "waiting_approval", "waiting_auth", "review"].includes(attribution.statut);
  return <div className="av-attribution">
    {attribution.commandeId && <div className="av-attribution-meta">
      <span>{agentNom}</span><span>{projetNom}</span>
      {attribution.runId ? <a href={`/run/${encodeURIComponent(attribution.runId)}`}>Run {attribution.runId.slice(0, 8)}</a> : <span>Commande {attribution.commandeId.slice(0, 8)}</span>}
      <span className={`av-statut ${indisponible ? "en-cours" : attribution.statut === "failed" ? "a-faire" : "fait"}`}>{STATUT_ATTRIBUTION[attribution.statut] ?? attribution.statut}</span>
      {attribution.prevuLe && !attribution.runId && <a href="/calendrier">Prévu le {new Date(attribution.prevuLe).toLocaleString("fr-CH", { timeZone: FUSEAU, dateStyle: "medium", timeStyle: "short" })}</a>}
      {attribution.positionFile != null && <span>Objectifs #{attribution.positionFile}</span>}
      <span>{attribution.priorite === "haute" ? "Prioritaire" : "Non prioritaire"}</span>
    </div>}
    {attribution.statut === "waiting_quota" && attribution.attente?.commandeStatut === "pending" && attribution.attente.commandeAutomatique && <p className="av-file-attente">Reprise automatique en file{attribution.attente.runtime ? ` · ${attribution.attente.runtime}` : ""}</p>}
    {attribution.statut === "waiting_quota" && attribution.attente?.commandeStatut === "pending" && !attribution.attente.commandeAutomatique && <p className="av-file-attente">Reprise manuelle en file{attribution.attente.runtime ? ` · ${attribution.attente.runtime}` : ""}</p>}
    {attribution.statut === "waiting_quota" && attribution.attente?.commandeStatut === "taken" && <p className="av-file-attente">{attribution.attente.commandeAutomatique ? "Reprise automatique en cours" : "Reprise manuelle en cours"}{attribution.attente.runtime ? ` · ${attribution.attente.runtime}` : ""}</p>}
    {attribution.statut === "waiting_quota" && !attribution.attente?.commandeStatut && <p className="av-file-attente">Quota atteint{attribution.attente?.runtime ? ` · ${attribution.attente.runtime}` : ""}{attribution.attente?.prochaineReprise ? ` · reprise automatique prévue ${formaterInstant(attribution.attente.prochaineReprise)}` : " · aucune reprise automatique planifiée"}</p>}
    {attribution.attente?.raisonManuelle && <p className="av-attribution-erreur">Reprise manuelle requise : {attribution.attente.raisonManuelle}</p>}
    {attribution.raison && <p className="av-attribution-erreur">{attribution.raison}</p>}
    {attribution.reclassable && <InterrupteurPrioritaire libelleAccessible={`Run prioritaire ${etape.id}`} checked={priorite === "haute"} disabled={reclassement} onChange={(prioritaire) => void reclasser(prioritaire ? "haute" : "normale")} />}
    {commandeId && <p role="status">{quand.planifie ? <>Mission planifiée : elle apparaît dans le <a href="/calendrier">calendrier</a> et partira à l'heure dite.</> : "Mission envoyée au cockpit. L'attribution se mettra à jour avec le prochain événement."}</p>}
    {!projectId && <p className="av-attribution-erreur">Touche plusieurs dépôts ou un dépôt hors du cockpit : à traiter à la main.</p>}
    {projectId && etape.statut === "a-faire" && !indisponible && <button type="button" className="av-action" onClick={() => { setOuvert((v) => !v); setProposition(null); setErreur(null); setCommandeId(null); }}>
      {ouvert ? "Fermer" : attribution.statut === "failed" || attribution.statut === "cancelled" ? "Relancer l'objectif" : "Attribuer"}
    </button>}
    {erreur && <p className="av-attribution-erreur" role="alert">{erreur}</p>}
    {ouvert && etape.statut === "a-faire" && !indisponible && !proposition && !commandeId && <form className="av-form" onSubmit={proposer}>
      <p className="av-form-depot">Dépôt : <code>{projectId}</code></p>
      <AgentsAttribution projectId={projectId!} index={indexAgents} titre="Choisir les agents" choix={choixAgents} disabled={attente} onChange={setChoixAgents} />
      <label className="av-case"><input type="checkbox" aria-label={`Tâche sensible ${etape.id}`} checked={sensibiliteEtape(etape).sensible || sensibleManuel} disabled={sensibiliteEtape(etape).sensible} onChange={(e) => setSensibleManuel(e.target.checked)} /> Sensible — revue de sécurité et vérifications renforcées</label>
      {sensibiliteEtape(etape).sensible && <p className="av-form-depot">Imposé par les fichiers annoncés ou le risque du cadrage. Le serveur revérifie cette exigence.</p>}
      <InterrupteurPrioritaire checked={priorite === "haute"} onChange={(prioritaire) => setPriorite(prioritaire ? "haute" : "normale")} />
      <ul>{etape.cadrage?.criteres.map(c => <li key={c}>{c}</li>)}</ul>
      <label className="av-form-criteres">Critères supplémentaires (facultatif)<textarea name="criteres" defaultValue="" rows={3} /></label>
      <button type="submit" disabled={attente}>{attente ? "Préparation du plan…" : "Proposer le plan"}</button>
    </form>}
    {plan && <section className="av-plan" aria-live="polite"><b>{plan.statut === "bloque" ? "Plan bloqué" : "Plan proposé"}{plan.projet ? ` · ${plan.projet.nom}` : ""}</b>
      {plan.blocages.map((b, i) => <p key={i}>{b.message}</p>)}
      {plan.plan?.etapes.map((e) => <p key={e.noeud}>{e.nom} · {e.llm?.via}:{e.llm?.model}</p>)}
      {indexAgents !== null && <>
        <AgentsAttribution projectId={projectId!} index={indexAgents} choix={choixAgents} disabled={attente} onChange={(choix) => { setChoixAgents(choix); setChoixModifies(true); }} />
        {choixModifies && <button type="button" disabled={attente} onClick={() => void recalculer()}>{attente ? "Recalcul du plan…" : "Appliquer les choix et recalculer le plan"}</button>}
      </>}
      {plan.plan && <details><summary>Critères vérifiés par le plan</summary><ul>{plan.plan.criteres.map((c) => <li key={c.texte}>{c.texte}</li>)}</ul></details>}
      {plan.statut === "degrade" && <label><input type="checkbox" checked={accepteDegrade} onChange={(e) => setAccepteDegrade(e.target.checked)} /> Accepter ce plan dégradé</label>}
      {plan.statut !== "bloque" && <fieldset className="av-quand">
        <legend>Départ</legend>
        <label><input type="radio" name={`quand-${etape.id}`} checked={!quand.planifie} onChange={() => setQuand({ ...quand, planifie: false })} /> Tout de suite</label>
        <label><input type="radio" name={`quand-${etape.id}`} checked={quand.planifie} onChange={() => setQuand({ ...quand, planifie: true })} /> Planifier</label>
        {quand.planifie && <>
          <label>Date<input type="date" value={quand.date} min={dateCivile(Date.now()).date} onChange={(e) => setQuand({ ...quand, date: e.target.value })} /></label>
          <label>Heure ({FUSEAU}, facultative : minuit si vide)<input type="time" value={quand.heure} onChange={(e) => setQuand({ ...quand, heure: e.target.value })} /></label>
        </>}
      </fieldset>}
      {plan.statut !== "bloque" && <button type="button" disabled={attente || choixModifies || (plan.statut === "degrade" && !accepteDegrade) || (quand.planifie && !quand.date)} onClick={lancer}>{attente ? "Envoi…" : quand.planifie ? "Planifier la mission" : "Lancer la mission"}</button>}
      <button type="button" disabled={attente} onClick={() => { setProposition(null); tentative.current = null; }}>Modifier la mission</button>
    </section>}
  </div>;
}

function SuiviPlans({ objectifs }: { objectifs: Objectif[] }) {
  const derniers = objectifs.filter((o, i) => objectifs.findIndex(x => x.projectId === o.projectId) === i);
  if (!derniers.length) return null;
  return <ul className="av-suivi-plans" aria-label="Exécutions de cette tâche">{derniers.map(o => {
    const occurrence = o.occurrences[0];
    return <li key={o.id}><span>{o.projectId} · {occurrence ? STATUT_ATTRIBUTION[occurrence.statut] ?? occurrence.statut : o.active ? 'planifiée' : 'programmation en pause'}</span>
      {occurrence?.runId && <> · <a href={`/run/${encodeURIComponent(occurrence.runId)}`}>Ouvrir le run {occurrence.runId.slice(0, 8)}</a></>}
      {occurrence?.raison && <p>{occurrence.raison}</p>}
      {occurrence?.attente?.prochaineReprise && <p>Nouvelle tentative : {new Date(occurrence.attente.prochaineReprise).toLocaleString('fr-CH', { timeZone: FUSEAU })}</p>}
    </li>;
  })}</ul>;
}

function EtapeLigne({ e, attribution, projetNom, onRefresh, reservations = [], suivis = [], onPlanifier }: { reservations?: Objectif[]; suivis?: Objectif[]; e: Etape; attribution: AttributionAvenir | undefined; projetNom: string; onRefresh: () => void; onPlanifier?: (id: string) => void }) {
  const sensibilite = sensibiliteEtape(e);
  const departDeplacable = attribution?.statut === "queued" && attribution.prevuLe && !attribution.runId;
  const planifiable = estAttribuable(e) && !reservations.length && (!attribution || departDeplacable || ["failed", "cancelled", "non_attribue"].includes(attribution.statut));
  return <li id={`av-etape-${e.id}`} draggable={Boolean(planifiable)} data-task-payload={JSON.stringify(departDeplacable ? {type:"depart",commandeId:attribution!.commandeId,prevuLe:attribution!.prevuLe} : { type: "fonctionnalite", titre: e.titre, detail: e.detail, ref: e.id, fichiers: e.fichiers })}>
    <div className="av-ligne">
      <b>{e.id}</b>
      {planifiable && <PoigneeTache titre={e.titre} />}
      <span className="av-titre">{e.titre}</span>
      {sensibilite.sensible && <span className="av-sensible" title={`Revue de sécurité demandée. ${sensibilite.raisons.join(" ")} La fusion explicite dépend des fichiers réellement modifiés.`}>sensible</span>}
      <Pastille statut={e.statut} />
    </div>
    <DescriptionRepliable texte={e.detail} />
    <SuiviPersistant suivi={e.suivi} />
    {e.cadrage && <details><summary>Critères de fin et dépendances</summary><ul>{e.cadrage.criteres.map(c => <li key={c}>{c}</li>)}</ul><p>Dépendances : {e.cadrage.dependances.join(", ") || "aucune"}</p></details>}
    {planifiable && !departDeplacable && onPlanifier && <button type="button" className="av-action" onClick={() => onPlanifier(e.id)}>Planifier</button>}
    {e.statut === "a-faire" && !estAttribuable(e) && <p className="av-plan-indisponible">Préparation requise : {raisonPreparation(e.id)}.</p>}
    {(e.statut !== "fait" || attribution || reservations.length > 0) && <AgentsTache agents={reservations.flatMap(o => o.agents || []).concat(attribution?.agents || (attribution?.agent ? [{ id: attribution.agent.id, nom: attribution.agent.nom, role: "Responsable", via: attribution.agent.llm.via }] : []))} />}
    {!!reservations.length && <p>Planifiée pour {reservations.map(o=>`${o.projectId} (${o.date})`).join(", ")} · <a href="#taskboard-calendrier">Voir dans le calendrier</a></p>}
    <SuiviPlans objectifs={suivis} />
    {attribution && <Attribution etape={e} attribution={attribution} onRefresh={onRefresh} projetNom={projetNom} agentNom={attribution.agent?.nom ?? "Agent inconnu"} />}
    {estAttribuable(e) && !attribution && !reservations.length && <Attribution etape={e} onRefresh={onRefresh} attribution={{ objectif: { id: e.id, revision: revisionObjectif(e.id) ?? 1 }, commandeId: "", runId: null, projetId: "", agent: null, statut: "non_attribue", creeLe: "", raison: null, livraison: null }} projetNom="" agentNom="" />}
    <details className="av-fichiers-details"><summary>Fichiers concernés</summary><div className="av-fichiers">{e.fichiers.map((f) => <code key={f}>{f}</code>)}</div></details>
  </li>;
}

function TacheProjet({ tache }: { tache: Tache }) {
  const o = tache.objectif!;
  const prochain = o.nextAt ? new Date(o.nextAt).toLocaleString("fr-CH", { timeZone: FUSEAU, dateStyle: "medium", timeStyle: "short" }) : null;
  const dernier = o.occurrences[0];
  return <li draggable={tache.statut === "a-faire"} data-task-payload={JSON.stringify({ type: tache.type, titre: tache.titre, detail: tache.detail, objectif: { id: o.id, revision: o.revision, heure: o.heure, nextAt: o.nextAt, active: o.active, aDeplacer: o.occurrences.some((occurrence) => occurrence.statut === "queued") } })}>
    <div className="av-ligne">
      <span className="av-type projet">{tache.ref}</span>
      {tache.statut === "a-faire" && <PoigneeTache titre={o.titre} />}
      <span className="av-titre">{o.titre}</span>
      <Pastille statut={tache.statut} />
    </div>
    <p className="av-description">{tache.detail}</p>
    <AgentsTache agents={o.agents} />
    <div className="av-attribution-meta">
      {prochain && o.active ? <a href="/calendrier">Prochain départ le {prochain}</a> : <a href="/calendrier">{o.active ? "Aucun départ prévu" : "À planifier : en pause dans le calendrier"}</a>}
      {o.repetition !== "none" && <span>{MOT_REPETITION[o.repetition]}</span>}
      <span>{o.priority === "haute" ? "Prioritaire" : "Non prioritaire"}</span>
      {dernier?.runId && <a href={`/run/${encodeURIComponent(dernier.runId)}`}>Dernier run {dernier.runId.slice(0, 8)} · {STATUT_ATTRIBUTION[dernier.statut] ?? dernier.statut}</a>}
    </div>
  </li>;
}

function Fix({ tache, reservations = [], onPlanifier }: { tache: Tache; reservations?: Objectif[]; onPlanifier?: (id: string) => void }) {
  const d = { ...DEFAUTS.find((x) => x.id === tache.ref)!, statut: tache.statut };
  const planifiable = estAttribuable(d) && !reservations.length;
  return <li id={`av-etape-${d.id}`} draggable={planifiable} data-task-payload={JSON.stringify({ type: tache.type, titre: tache.titre, detail: `${d.correctif} · ${d.fichiers}`, ref: d.id, fichiers: d.fichiers.split(/,\s*(?=(?:BP|AO|REG|AS)\s)/) })} className={`av-defaut av-compact ${d.severite}`} title={d.fichiers}>
    <div className="av-ligne">
      <b>{d.id}</b>
      {planifiable && <PoigneeTache titre={d.titre} />}
      <span className={`av-severite ${d.severite}`}>{d.severite}</span>
      <span className="av-titre">{d.titre}</span>
      <span className="av-correctif">{d.correctif}</span>
      <SuiviPersistant suivi={d.suivi} />
      {!!reservations.length && <a href="#taskboard-calendrier">Planifiée ({reservations.length} dépôt(s))</a>}
      <Pastille statut={d.statut} />
    </div>
    <AgentsTache agents={reservations.flatMap(o => o.agents || [])} />
    {planifiable && onPlanifier && <button type="button" className="av-action" onClick={() => onPlanifier(d.id)}>Planifier</button>}
    {d.statut === "a-faire" && !estAttribuable(d) && <p className="av-plan-indisponible">Préparation requise : ce correctif n’a pas encore de plan exécutable dans le cockpit.</p>}
  </li>;
}

const TYPES: Array<{ id: Filtre["type"]; nom: string }> = [
  { id: "tous", nom: "Tout" },
  { id: "projet", nom: "Tâches projet" },
  { id: "fonctionnalite", nom: "Fonctionnalités système" },
  { id: "fix", nom: "Fix" },
];

export function AVenir({ integre = false, sourceCalendrier, revisionExterne = 0, onChangement, onPlanifier }: { integre?: boolean; sourceCalendrier?: SourceCalendrier; revisionExterne?: number; onChangement?: () => void; onPlanifier?: (id: string) => void } = {}) {
  const { source } = useSource();
  const calendrier = useMemo(() => (sourceCalendrier ?? (source.nom === "maquette" ? sourceCalendrierMaquette() : sourceCalendrierApi)), [source.nom, sourceCalendrier]);
  const [revision, setRevision] = useState(0);
  const { donnees: attributions } = useCharge((s) => s.attributionsAvenir(), [revision, revisionExterne]);
  const { donnees: topo } = useCharge((s) => s.topologie(), []);
  const { donnees: objectifs, erreur: erreurObjectifs } = useCharge(() => calendrier.objectifs(), [calendrier, revision, revisionExterne]);
  const [filtre, setFiltre] = useState<Filtre>(FILTRE_DEFAUT);
  const [nouvelle, setNouvelle] = useState(false);
  const [ordre, setOrdre] = useState("croissant");
  const rafraichir = () => { setRevision((n) => n + 1); onChangement?.(); };
  // Sections repliées par défaut. L'état suit l'événement toggle du navigateur : un rendu ne
  // rouvre ni ne referme jamais une section à la place de l'utilisateur. Pendant une recherche,
  // tout ce qui correspond s'ouvre, et ce qu'il referme reste fermé jusqu'à la recherche suivante.
  const [sections, setSections] = useState<Set<string>>(lireSections);
  const [fermeesRecherche, setFermeesRecherche] = useState<Set<string>>(() => new Set());
  const [autresEtapes, setAutresEtapes] = useState<Set<string>>(() => new Set());
  const recherche = filtre.recherche.trim() !== "";
  useEffect(() => { ecrireSections(sections); }, [sections]);
  useEffect(() => { setFermeesRecherche(new Set()); }, [filtre.recherche]);
  const estOuverte = (cle: string) => (recherche ? !fermeesRecherche.has(cle) : sections.has(cle));
  function basculer(cle: string, ouverte: boolean) {
    if (ouverte === estOuverte(cle)) return;
    if (recherche) setFermeesRecherche((f) => avecOuSans(f, cle, !ouverte));
    else setSections((s) => avecOuSans(s, cle, ouverte));
  }
  // Le calendrier renvoie vers une étape : son lot s'ouvre, puis la page y défile.
  useEffect(() => {
    if (!window.location.hash) return;
    const cible = decodeURIComponent(window.location.hash.slice(1));
    const ref = cible.startsWith("av-etape-") ? cible.slice("av-etape-".length) : "";
    const lot = LOTS.find((l) => l.etapes.some((e) => e.id === ref));
    const cle = lot ? `lot:${lot.id}` : DEFAUTS.some((d) => d.id === ref) ? "fix" : null;
    if (cle) setSections((s) => avecOuSans(s, cle, true));
    requestAnimationFrame(() => document.getElementById(cible)?.scrollIntoView({ block: "center" }));
  }, []);

  const taches = useMemo(() => construireTaches(LOTS, DEFAUTS, objectifs ?? [], attributions ?? []), [objectifs, attributions]);
  const statuts = new Map(taches.map(t => [t.cle, t.statut]));
  const visibles = filtrer(taches, filtre);
  const projets = projetsDisponibles(taches, (topo?.projets ?? []).map((p) => ({ id: p.id, nom: p.nom })));
  const reservations = (id: string) => (objectifs ?? []).filter(o=>o.taskBoard?.id===id && (o.nextAt || ['queued','running','waiting_quota','waiting_machine','waiting_approval','waiting_auth','waiting_freshness'].includes(o.occurrences[0]?.statut || '')));
  const nomProjet = (id: string) => projets.find((p) => p.id === id)?.nom ?? id;
  const parObjectif = new Map((attributions ?? []).map((a) => [a.objectif.id, a]));
  const ouvertesDe = (projet: string) => taches.filter((t) => t.projet === projet && t.statut !== "fait").length;

  const projetsVisibles = [...new Set(visibles.filter((t) => t.type === "projet").map((t) => t.projet))];
  const fix = visibles.filter((t) => t.type === "fix").sort(parSeverite);
  const etapesVisibles = new Set(visibles.filter((t) => t.type === "fonctionnalite").map((t) => t.ref));
  const lots = (ordre === "conseille" ? LOTS_PRIORISES : [...LOTS].sort((a,b) => (Number(a.id) - Number(b.id)) * (ordre === "decroissant" ? -1 : 1)))
    .map(l => ({ ...l, etapes: l.etapes.map(e => ({ ...e, statut: statuts.get(`etape:${e.id}`) ?? e.statut })) }))
    .filter((l) => l.etapes.some((e) => etapesVisibles.has(e.id)));
  const critiques = taches.filter((t) => t.type === "fix" && t.severite === "critique" && t.statut !== "fait").length;
  const aujourdhui = dateCivile(Date.now()).date;
  // Les étapes d'un lot que seul le filtre de statut cache : un lot « 3/4 » peut montrer ses faites.
  const horsStatut = new Set(filtrer(taches, { ...filtre, statut: "toutes" }).filter((t) => t.type === "fonctionnalite").map((t) => t.ref));
  const motAutres = filtre.statut === "faites" ? ["ouverte", "ouvertes"] : ["faite", "faites"];
  const clesLots = lots.map((l) => `lot:${l.id}`);
  const tousOuverts = clesLots.length > 0 && clesLots.every(estOuverte);
  function basculerTous(ouvrir: boolean) {
    if (recherche) setFermeesRecherche(ouvrir ? new Set() : new Set(clesLots));
    else setSections((s) => clesLots.reduce((suite, cle) => avecOuSans(suite, cle, ouvrir), s));
  }

  return (
    <div className={`av-page ${integre ? "av-embarque" : ""}`}>
      {!integre && <section className="av-hero">
        <div>
          <span className="kicker">Audit du {DATE_AUDIT} · tâches des projets en direct</span>
          <h2>Tâches à venir</h2>
          <p>Les tâches des projets (dev, marketing, finance), les fonctionnalités système de la feuille de route et les fix, au même endroit. Filtre par projet ou par type ; une tâche datée apparaît aussi dans le <a href="/calendrier">calendrier</a>.</p>
          <p>Le badge « sensible » demande une revue de sécurité : il vient des fichiers annoncés ou d'un risque motivé. La fusion est contrôlée sur les fichiers réellement modifiés.</p>
        </div>
        <dl className="av-chiffres">
          <div><dt>tâches projet</dt><dd>{compter(taches, "projet")}</dd></div>
          <div><dt>fonctionnalités</dt><dd>{compter(taches, "fonctionnalite")}</dd></div>
          <div><dt>fix ouverts</dt><dd>{compter(taches, "fix")}</dd></div>
          <div className={critiques ? "alerte" : ""}><dt>critiques</dt><dd>{critiques}</dd></div>
        </dl>
      </section>}
      {integre && <header className="av-embarque-titre" aria-label="Tâches à planifier">
        <dl className="av-chiffres av-chiffres-compact">
          <div><dt>projets</dt><dd>{compter(taches, "projet")}</dd></div>
          <div><dt>fonctionnalités</dt><dd>{compter(taches, "fonctionnalite")}</dd></div>
          <div><dt>fix ouverts</dt><dd>{compter(taches, "fix")}</dd></div>
          <div className={critiques ? "alerte" : ""}><dt>critiques</dt><dd>{critiques}</dd></div>
        </dl>
      </header>}

      <section className="av-filtres-bloc" aria-label="Filtres">
        <div className="av-filtres av-filtres-dropdown">
          <label>Projet<select aria-label="Filtrer par projet" value={filtre.projet} onChange={e=>setFiltre({...filtre,projet:e.target.value})}>
            <option value="tous">Tous les projets</option>{projets.map(p=><option key={p.id} value={p.id}>{p.nom} · {ouvertesDe(p.id)}</option>)}
          </select></label>
          <label>Type<select aria-label="Filtrer par type" value={filtre.type} onChange={e=>setFiltre({...filtre,type:e.target.value as Filtre["type"]})}>
            {TYPES.map(t=><option key={t.id} value={t.id}>{t.nom}</option>)}
          </select></label>
          <label>Statut<select aria-label="Filtrer par statut" value={filtre.statut} onChange={e=>setFiltre({...filtre,statut:e.target.value as Filtre["statut"]})}>
            <option value="ouvertes">À faire et en cours</option><option value="toutes">Toutes</option><option value="faites">Faites</option>
          </select></label>
          <label>Ordre<select aria-label="Ordre des lots" value={ordre} onChange={e=>setOrdre(e.target.value)}>
            <option value="croissant">Lot croissant</option><option value="decroissant">Lot décroissant</option><option value="conseille">Ordre conseillé</option>
          </select></label>
          <label className="av-recherche">Rechercher<input type="search" aria-label="Rechercher une tâche" placeholder="Numéro, titre, mot-clé…" value={filtre.recherche} onChange={e=>setFiltre({...filtre,recherche:e.target.value})} /></label>
          <button type="button" className="av-action" onClick={()=>setNouvelle(v=>!v)} aria-expanded={nouvelle}>Nouvelle tâche projet</button>
        </div>
      </section>

      {nouvelle && <>
        <p className="av-vide">Une tâche projet lance un pipeline du projet. Décoche « Activer » pour la garder à planifier plus tard.</p>
        <Planifier source={calendrier} aujourdhui={aujourdhui} onFermer={() => setNouvelle(false)} onPlanifie={() => { setNouvelle(false); rafraichir(); }} />
      </>}
      {erreurObjectifs && <p className="av-attribution-erreur" role="alert">Tâches projet indisponibles : {erreurObjectifs}</p>}
      {!visibles.length && <p className="av-vide">Rien à afficher avec ces filtres.</p>}

      {projetsVisibles.map((projet) => (
        <section key={projet} className="av-lot" aria-labelledby={`av-projet-${projet}`}>
          <header>
            <span className="kicker">Tâches projet</span>
            <h3 id={`av-projet-${projet}`}>{nomProjet(projet)}</h3>
          </header>
          <ul>{visibles.filter((t) => t.type === "projet" && t.projet === projet).map((t) => <TacheProjet key={t.cle} tache={t} />)}</ul>
        </section>
      ))}

      {!!fix.length && <details className="av-lot av-section" open={estOuverte("fix")} onToggle={(e) => basculer("fix", e.currentTarget.open)}>
        <summary>
          <Icone nom="suite" taille={16} className="av-chevron" />
          <span className="kicker">Système · du plus grave au moins grave</span>
          <span className="av-section-titre">Fix</span>
          <span className="av-section-compte">{fix.length}{fix.some((t) => t.severite === "critique") ? ` · ${fix.filter((t) => t.severite === "critique").length} critique(s)` : ""}</span>
        </summary>
        <ul className="av-liste">{fix.map((t) => <Fix key={t.cle} tache={t} reservations={reservations(t.ref)} onPlanifier={onPlanifier} />)}</ul>
      </details>}

      {!!lots.length && <>
        <div className="av-lots-barre">
          <span>{lots.length} lot{lots.length > 1 ? "s" : ""} · {etapesVisibles.size} étape{etapesVisibles.size > 1 ? "s" : ""} affichée{etapesVisibles.size > 1 ? "s" : ""}</span>
          <button type="button" className="av-lien-action" onClick={() => basculerTous(!tousOuverts)}>{tousOuverts ? "Tout replier" : "Tout déplier"}</button>
        </div>
        <ol className="av-lots">
          {lots.map((lot) => {
            const cle = `lot:${lot.id}`;
            const faits = lot.etapes.filter((e) => e.statut === "fait").length;
            const enCours = lot.etapes.filter((e) => e.statut === "en-cours").length;
            const aFaire = lot.etapes.length - faits - enCours;
            const etat = [enCours ? `${enCours} en cours` : "", aFaire ? `${aFaire} à faire` : ""].filter(Boolean).join(" · ") || "terminé";
            const masquees = lot.etapes.filter((e) => !etapesVisibles.has(e.id) && horsStatut.has(e.id));
            const autres = autresEtapes.has(cle);
            const montrees = lot.etapes.filter((e) => etapesVisibles.has(e.id) || (autres && horsStatut.has(e.id)));
            return <li key={lot.id} id={`av-lot-${lot.id}`}><details className="av-lot av-section" open={estOuverte(cle)} onToggle={(e) => basculer(cle, e.currentTarget.open)}>
              <summary>
                <Icone nom="suite" taille={16} className="av-chevron" />
                <span className="kicker">Lot {lot.id}{lot.prerequis ? ` · après ${lot.prerequis}` : ""}</span>
                <span className="av-section-titre">{lot.titre}</span>
                <span className="av-section-compte" aria-label={`${faits} étapes faites sur ${lot.etapes.length}`}>{faits}/{lot.etapes.length}</span>
                <span className="av-progression" aria-hidden="true"><span style={{ width: `${Math.round((faits / Math.max(lot.etapes.length, 1)) * 100)}%` }} /></span>
                <span className="av-section-etat">{etat}</span>
                <span className="av-section-but">{lot.but}</span>
              </summary>
              <ul>
                {montrees.map((e) => <EtapeLigne key={e.id} e={e} onPlanifier={onPlanifier} reservations={reservations(e.id)} suivis={(objectifs ?? []).filter(o => o.taskBoard?.id === e.id)} attribution={parObjectif.get(e.id)} onRefresh={rafraichir}
                  projetNom={topo?.projets.find((p) => p.id === parObjectif.get(e.id)?.projetId)?.nom ?? parObjectif.get(e.id)?.projetId ?? ""} />)}
                {!!masquees.length && <li className="av-lot-autres">
                  <button type="button" className="av-lien-action" aria-expanded={autres} onClick={() => setAutresEtapes((s) => avecOuSans(s, cle, !autres))}>
                    {autres ? `Masquer ${masquees.length > 1 ? `les ${masquees.length} étapes ${motAutres[1]}` : `l'étape ${motAutres[0]}`}` : `Voir ${masquees.length > 1 ? `les ${masquees.length} étapes ${motAutres[1]}` : `l'étape ${motAutres[0]}`}`}
                  </button>
                </li>}
              </ul>
            </details></li>;
          })}
        </ol>
      </>}

      <details className="av-lot av-ordre">
        <summary><span className="kicker">Idées</span> Suggestions</summary>
        <ul className="av-suggestions">{SUGGESTIONS.map((s) => <li key={s}>{s}</li>)}</ul>
      </details>
    </div>
  );
}
