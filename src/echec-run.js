// La raison d'un run en échec telle que le moteur l'a écrite dans `run.finished`, plutôt que
// le code de sortie de orch.js, qui ne dit que « 1 ». Seule la fin écrite depuis ce lancement
// compte : un run repris garde dans son journal l'erreur de ses segments précédents.

/**
 * @param {any} store l'event store du moteur
 * @param {string|null} runId
 * @param {{ code: number|null, erreur?: string, debut?: string }} resultat ce que rend le lancement
 * @returns {string}
 */
function raisonEchec(store, runId, resultat) {
  if (resultat.erreur) return resultat.erreur;
  const fins = runId ? store.evenements({ runId }).filter((e) => e.type === "run.finished" && (!resultat.debut || e.ts >= resultat.debut)) : [];
  const fin = fins.at(-1);
  const erreur = fin && fin.payload && fin.payload.status === "failed" ? fin.payload.error : null;
  return erreur ? String(erreur).split("\n")[0].slice(0, 500) : `processus terminé en code ${resultat.code}`;
}

const MESSAGE_MAX = 2000;
const ACTIFS = ["run.start", "run.resume", "run.reverify", "run.rerun", "approval.decide"];

/** Le moteur sait-il relancer un run depuis son nœud en échec (`run.rerun`) ? */
function relanceDisponible(store) {
  const { KINDS } = require("agent-orchestrator/packages/schemas/commandes");
  return KINDS.includes("run.rerun") && typeof store.demanderRelance === "function";
}

// Moteur d'avant `noeudEnEchec` : la dernière étape échouée, lue dans les étapes.
function noeudEnEchec(store, runId) {
  if (typeof store.noeudEnEchec === "function") return store.noeudEnEchec(runId);
  const e = store.etapes(runId).filter((x) => x.status === "failed").at(-1);
  return e ? { noeud: e.node_id, type: e.type, machine: e.machine_id || null, via: e.llm_via || null, modele: e.llm_model || null, le: e.finished_at || null, etapeId: e.id } : null;
}

/**
 * Où et pourquoi un run en échec s'est arrêté : le nœud, son agent, son runtime et l'erreur,
 * masquée comme les journaux de livraison et bornée. Null si le run n'est pas en échec.
 * `relancable` dit si « Relancer depuis le blocage » peut être demandé maintenant ; sinon
 * `motifNonRelancable` dit pourquoi, pour que l'écran n'offre pas une action qui sera refusée.
 * @param {any} store
 * @param {any} run la ligne `runs` du moteur
 * @param {any[]} evenements les événements du run, dans l'ordre
 */
function detailEchec(store, run, evenements) {
  if (!run || run.status !== "failed") return null;
  const { masquerJournal } = require("./livreur");
  const noeud = noeudEnEchec(store, run.id);
  const etape = noeud ? store.etapes(run.id).find((e) => e.id === noeud.etapeId) : null;
  const erreurNoeud = noeud ? evenements.filter((e) => ["node.failed", "script.failed"].includes(e.type) && e.payload?.node === noeud.noeud && e.payload?.error).at(-1) : null;
  const fin = evenements.filter((e) => e.type === "run.finished" && e.payload?.status === "failed").at(-1);
  const brut = erreurNoeud?.payload.error || fin?.payload?.error || "Le moteur n'a pas écrit de message d'erreur.";
  const message = masquerJournal(String(brut)).slice(0, MESSAGE_MAX);
  let motifNonRelancable = null;
  if (!noeud) motifNonRelancable = "Le blocage n'est pas dans une étape du pipeline : rien à relancer depuis un nœud.";
  else if (!relanceDisponible(store)) motifNonRelancable = "Le moteur installé ne connaît pas encore la relance depuis un nœud.";
  else if (store.db.prepare(`SELECT 1 FROM commands WHERE status IN ('pending','taken') AND kind IN (${ACTIFS.map(() => "?").join(",")})
    AND (run_id = ? OR json_extract(payload_json, '$.runId') = ?) LIMIT 1`).get(...ACTIFS, run.id, run.id)) {
    motifNonRelancable = "Une commande est déjà en cours sur ce run.";
  }
  return {
    noeud: noeud?.noeud ?? null,
    agent: etape?.agent_ref ?? null,
    runtime: noeud?.via ?? null,
    modele: noeud?.modele ?? null,
    machine: noeud?.machine ?? null,
    message,
    le: noeud?.le || fin?.ts || run.finished_at || null,
    relancable: motifNonRelancable === null,
    ...(motifNonRelancable ? { motifNonRelancable } : {}),
  };
}

module.exports = { raisonEchec, detailEchec, relanceDisponible };
