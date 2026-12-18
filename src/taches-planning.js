// Planning piloté par le vault (module C, docs/SPEC-planning-vault.md) : lancement fail-closed
// d'une tâche, statuts tenus à jour dans la note, ordre des priorités.
//
// Le run est relié à sa tâche par `spec.contexte._tacheVault`, recopié dans la mission
// (`mission.resolution.spec._tacheVault`) : aucun champ nouveau dans les schémas du moteur.
const crypto = require("crypto");
const taches = require("./taches-vault");

const RUNS_VIVANTS = new Set(["queued", "running", "paused", "waiting_approval", "waiting_quota", "waiting_auth", "waiting_machine", "waiting_freshness"]);
const LIVRAISON_EN_COURS = new Set(["pending", "pr_open", "ci_running", "merge_blocked"]);
const OBJECTIF_MAX = 4000;
const CRITERES_MAX = 30;
const CONTROLE_MS = 10_000;

class RefusLancement extends Error {
  constructor(message, code = 409) {
    super(message);
    this.code = code;
  }
}

const CHEMIN_TACHE = "$.mission.resolution.spec._tacheVault.id";

// Le filtre texte écarte sans analyse JSON les commandes qui ne viennent pas du Planning :
// leur payload porte la mission et le plan entiers.
const SELECTION_SUIVI = `
    SELECT json_extract(c.payload_json, '${CHEMIN_TACHE}') AS tache,
      c.id AS commande_id, c.status AS commande_statut, c.run_id AS run_id, r.status AS run_statut,
      d.status AS livraison_statut, d.pr_number AS pr
    FROM commands c
    LEFT JOIN runs r ON r.id = c.run_id
    LEFT JOIN deliveries d ON d.run_id = c.run_id
    WHERE c.kind = 'run.start' AND instr(c.payload_json, '_tacheVault') > 0`;

function versSuivi(l) {
  return { commandeId: l.commande_id, commandeStatut: l.commande_statut, runId: l.run_id || null, runStatut: l.run_statut || null,
    livraison: l.livraison_statut ? { statut: l.livraison_statut, pr: l.pr === null ? null : Number(l.pr) } : null };
}

/**
 * La dernière commande de lancement d'une tâche, avec son run et sa livraison. null si la tâche
 * n'a jamais été lancée depuis le cockpit.
 */
function suivi(store, id) {
  const l = store.db.prepare(`${SELECTION_SUIVI} AND json_extract(c.payload_json, '${CHEMIN_TACHE}') = ?
    ORDER BY c.created_at DESC, c.rowid DESC LIMIT 1`).get(id);
  return l ? versSuivi(l) : null;
}

/**
 * Le suivi de toutes les tâches en une seule lecture des commandes : la liste et la
 * réconciliation ne relisent pas les commandes une fois par tâche.
 * @returns {Map<string, NonNullable<ReturnType<typeof suivi>>>}
 */
function suivis(store) {
  const parTache = new Map();
  for (const l of store.db.prepare(`${SELECTION_SUIVI} ORDER BY c.created_at DESC, c.rowid DESC`).all()) {
    if (typeof l.tache === "string" && !parTache.has(l.tache)) parTache.set(l.tache, versSuivi(l));
  }
  return parTache;
}

const actif = (s) => Boolean(s && (s.runId ? RUNS_VIVANTS.has(s.runStatut) : ["pending", "taken"].includes(s.commandeStatut)));

/**
 * Les champs que la note devrait porter d'après le run de la tâche. null : rien à dire.
 * @param {{ recette?: boolean }} t
 * @param {ReturnType<typeof suivi>} s
 */
function transition(t, s) {
  if (!s) return null;
  const run = s.runId;
  const bloque = { statut: "en-cours", phase: "bloque", run, pr: s.livraison?.pr ?? null };
  const recetteOuFait = (pr) => (t.recette === false ? { statut: "fait", phase: null, run, pr } : { statut: "en-cours", phase: "recette-attendue", run, pr });
  if (actif(s)) return { statut: "en-cours", phase: "developpement", run, pr: null };
  if (!run) return bloque;
  if (s.runStatut !== "succeeded") return bloque;
  // Le moteur ouvre la livraison avant de passer le run à succeeded : sans livraison, ce run ne
  // publie rien (pipeline documentaire), même si son projet publie. Attendre une fusion le bloquerait.
  if (!s.livraison) return recetteOuFait(null);
  if (s.livraison.statut === "merged") return recetteOuFait(s.livraison.pr);
  if (s.livraison.statut === "failed") return bloque;
  if (LIVRAISON_EN_COURS.has(s.livraison.statut)) return { statut: "en-cours", phase: "fusion-attendue", run, pr: s.livraison.pr };
  return null;
}

const CHAMPS = ["statut", "phase", "run", "pr"];
const egaux = (a, b) => CHAMPS.every((c) => (a[c] ?? null) === (b[c] ?? null));

/**
 * Écrit dans les notes les transitions survenues depuis la dernière écriture du cockpit. Une
 * valeur posée à la main reste tant que le run ne change pas d'état : on compare à ce que le
 * cockpit a écrit, pas à la note.
 */
function reconcilier({ base, store }) {
  const ecrites = [];
  const parTache = suivis(store);
  for (const t of taches.lister(base)) {
    const souhait = transition(t, parTache.get(t.id) ?? null);
    if (!souhait) continue;
    const dejaEcrit = t.cockpitEcrit || {};
    // « Recette validée » a clos ce run : il ne rouvre pas la tâche.
    if (dejaEcrit.statut === "fait" && (dejaEcrit.run ?? null) === (souhait.run ?? null)) continue;
    if (egaux(souhait, dejaEcrit) || egaux(souhait, t)) continue;
    taches.demanderEcriture(base, t.id, souhait);
    ecrites.push(t.id);
  }
  return ecrites;
}

/** Réécrit `priorite` par pas de 10 dans l'ordre donné ; seules les notes déplacées changent. */
function ordonner(base, ordre) {
  if (!Array.isArray(ordre) || !ordre.length || ordre.length > 2000 || new Set(ordre).size !== ordre.length) {
    throw new RefusLancement("ordre attendu : liste d'ids sans doublon", 400);
  }
  const parId = new Map(taches.lister(base).map((t) => [t.id, t]));
  const absentes = ordre.filter((id) => !parId.has(id));
  if (absentes.length) throw new RefusLancement(`tâches absentes du vault : ${absentes.slice(0, 5).join(", ")}`);
  const demandes = ordre.map((id, i) => ({ id, champs: { priorite: (i + 1) * 10 } })).filter(({ id, champs }) => parId.get(id).priorite !== champs.priorite);
  return { ecrites: demandes.length ? taches.demanderEcritures(base, demandes).length : 0 };
}

/** La spec de mission d'une tâche : l'objectif est le corps de la note, mot pour mot. */
function specDe(t) {
  return {
    projectId: t.projet,
    objectif: t.objectif,
    criteres: t.criteres,
    document: [`Tâche ${t.id} du vault Agentic OS : ${t.titre}.`, t.fichiers.length ? `Fichiers annoncés : ${t.fichiers.join(", ")}.` : ""].filter(Boolean).join("\n"),
    contexte: { _tacheVault: { id: t.id, chemin: t.chemin, empreinte: t.empreinte, empreinteMission: t.empreinteMission } },
  };
}

/** Les refus qui ne demandent ni le PC ni le planificateur. Lève RefusLancement. */
function verifierNote(base, store, id, empreinte) {
  const t = taches.tache(base, id);
  if (!t) throw new RefusLancement(`La note ${id} n'est plus dans le vault (supprimée ou sans le tag cockpit/tache).`);
  if (t.empreinte !== empreinte) throw new RefusLancement("La note a changé depuis son affichage : recharge le Planning et relis-la.");
  // Mêmes règles que l'écran (raisonNonLancable) : un appel direct ou un onglet périmé ne relance pas un travail livré.
  if (t.statut === "fait") throw new RefusLancement(`La tâche ${id} est terminée.`);
  if (t.statut === "en-cours" && t.phase === "bloque" && t.run) throw new RefusLancement(`Le run de ${id} est en échec : relance-le depuis la page Run.`);
  if (t.statut === "en-cours" && t.phase !== "bloque") throw new RefusLancement(`La tâche ${id} est déjà en cours.`);
  if (!t.idDansNote) throw new RefusLancement("L'id de la tâche n'est pas encore écrit dans la note : réessaie dans une minute.");
  if (t.anomalies?.length) throw new RefusLancement(`Le frontmatter de la note est hors contrat : ${t.anomalies.join(" ; ")}.`);
  if (!t.objectif.trim()) throw new RefusLancement("La note n'a pas de corps : l'objectif du run est vide.");
  if (t.objectif.length > OBJECTIF_MAX) throw new RefusLancement(`L'objectif dépasse ${OBJECTIF_MAX} caractères : raccourcis le corps de la note.`);
  if (!t.projet) throw new RefusLancement("La note n'indique pas son projet (champ projet).");
  if (!t.criteres.length) throw new RefusLancement("La note n'a aucun critère d'acceptation (champ criteres) : le moteur en exige au moins un.");
  if (t.criteres.length > CRITERES_MAX) throw new RefusLancement(`La note a plus de ${CRITERES_MAX} critères.`);
  const nonFaites = t.depend.filter((d) => taches.tache(base, d)?.statut !== "fait");
  if (nonFaites.length) throw new RefusLancement(`Dépendances pas encore terminées : ${nonFaites.join(", ")}.`);
  if (actif(suivi(store, id))) throw new RefusLancement(`Un run est déjà actif pour ${id}.`);
  return t;
}

/**
 * Attend la réponse de l'agent PC à un contrôle, 10 s au plus. Rend « ok », « differente »,
 * « absente » ou « silence ».
 * @param {{ base: string, chemin: string, empreinte: string, signal: import("events").EventEmitter, delaiMs?: number }} o
 */
function controler({ base, chemin, empreinte, signal, delaiMs = CONTROLE_MS }) {
  const seq = taches.demanderControle(base, { chemin, empreinte });
  signal.emit("controle", seq);
  return new Promise((resolve) => {
    const fin = (etat) => {
      clearTimeout(minuterie);
      signal.off(`controle:${seq}`, ecouter);
      resolve(etat);
    };
    const ecouter = () => {
      const etat = taches.etatControle(base, seq);
      if (etat && etat !== "attente") fin(etat);
    };
    const minuterie = setTimeout(() => {
      taches.abandonnerControle(base, seq);
      fin("silence");
    }, delaiMs);
    signal.on(`controle:${seq}`, ecouter);
  });
}

const MOTIFS_CONTROLE = {
  differente: "Le fichier de la note sur le PC ne correspond plus à ce que le cockpit affiche : elle a été modifiée hors d'Obsidian.",
  absente: "Le fichier de la note est introuvable sur le PC.",
  silence: "L'agent PC n'a pas confirmé la note en 10 s : vérifie que taches-vault-pc tourne.",
  expire: "L'agent PC n'a pas confirmé la note à temps.",
};

/**
 * Lance une tâche, ou lève RefusLancement avec un motif lisible. Ordre : note, plan, PC.
 * @param {{ base: string, store: any, id: string, empreinte: string, qui: { par: string, canal: string },
 *   planificateur: any, planification: { params: any, etat: any, verifierBackend: Function },
 *   signal: import("events").EventEmitter, delaiControleMs?: number }} o
 */
async function lancer({ base, store, id, empreinte, qui, planificateur, planification, signal, delaiControleMs }) {
  const t = verifierNote(base, store, id, empreinte);
  const spec = specDe(t);
  const { proposition } = planificateur.planifier({ spec, params: planification.params, etat: planification.etat });
  if (proposition.statut !== "lancable") {
    const raisons = proposition.statut === "bloque" ? proposition.blocages.map((b) => b.message) : (proposition.plan?.avertissements || []);
    throw new RefusLancement(`Pas de pipeline unique et sain pour ${t.projet} (plan ${proposition.statut}) : ${raisons.join(" ") || "sans détail"}`.slice(0, 1200));
  }
  const controle = await controler({ base, chemin: t.chemin, empreinte: t.empreinte, signal, delaiMs: delaiControleMs });
  if (controle !== "ok") throw new RefusLancement(MOTIFS_CONTROLE[controle] || `Contrôle de la note : ${controle}.`);
  // Le contrôle a pris du temps : la note ou un run concurrent a pu changer entre-temps.
  verifierNote(base, store, id, empreinte);
  let commande;
  try {
    commande = planificateur.lancer({ store, qui, params: planification.params, etat: planification.etat, verifierBackend: planification.verifierBackend,
      corps: { spec, empreinte: proposition.empreinte, requestId: crypto.randomUUID(), accepterDegrade: false, scheduling: { priority: "normale", source: "manual" } } });
  } catch (err) {
    if (err instanceof planificateur.RefusPlan) throw new RefusLancement(err.message);
    throw err;
  }
  taches.demanderEcriture(base, id, { statut: "en-cours", phase: "developpement" });
  return { commande: { id: commande.id, statut: commande.status }, pipeline: proposition.plan.pipeline.titre };
}

/** « Recette validée » : seulement pour une tâche qui attend sa recette. */
function validerRecette(base, id, empreinte) {
  const t = taches.tache(base, id);
  if (!t) throw new RefusLancement(`La note ${id} n'est plus dans le vault.`);
  if (t.empreinte !== empreinte) throw new RefusLancement("La note a changé depuis son affichage : recharge le Planning.");
  if (t.statut !== "en-cours" || t.phase !== "recette-attendue") throw new RefusLancement("Cette tâche n'attend pas de recette.");
  return taches.demanderEcriture(base, id, { statut: "fait", phase: null });
}

/**
 * Au départ de la commande, dans le runner : la tâche existe toujours et son contenu de mission
 * n'a pas changé depuis le lancement. Un état inconnu refuse le départ.
 */
function verifierDepart(mission, base) {
  const v = mission?.resolution?.spec?._tacheVault;
  if (!v) return;
  let t;
  try {
    t = taches.tache(base, v.id);
  } catch (err) {
    throw new Error(`Instantané des tâches illisible, départ refusé : ${err.message}`);
  }
  if (!t) throw new Error(`La note de la tâche ${v.id} n'est plus dans le vault : départ refusé.`);
  if (t.empreinteMission !== v.empreinteMission) throw new Error(`La note de la tâche ${v.id} a changé depuis son lancement : relance-la depuis le Planning.`);
}

module.exports = { RefusLancement, suivi, suivis, actif, transition, reconcilier, ordonner, specDe, verifierNote, controler, lancer, validerRecette, verifierDepart };
