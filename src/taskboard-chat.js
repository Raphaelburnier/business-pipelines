// Le TaskBoard vu par « Demander ». Les étapes et les défauts ouverts viennent des notes de tâche
// du vault Agentic OS, telles que le Planning les affiche ; ce qui était fait avant la
// conversion viennent de l'historique figé livré avec cette version. Lecture seule, sans réseau
// ni PC.
const fs = require("fs");
const path = require("path");
const { avecNotes } = require("./taskboard-vault");

const LIBELLES_PHASE = { "a-faire": "À faire", developpement: "Développement", "fusion-attendue": "Fusion attendue", "recette-attendue": "Recette attendue", bloque: "Bloqué", clos: "Clos" };
const STATUTS = { "a-faire": "pas commencé", "en-cours": "en cours", fait: "terminé" };
const DETAIL_MAX = 900;
const PREUVES_MAX = 6;
const CRITERES_MAX = 8;
const LISTE_MAX = 80;
// Mots qui n'aident pas à distinguer une étape d'une autre.
const VIDES = new Set("a au aux avec ce ces cette comment dans de des du elle en encore est et etat etre fait il la le les leur ma mes mon ou par pas pour que quel quelle qui quoi sa se ses son sont sur ta tes ton un une vos votre avancement etape etapes lot lots defaut".split(" "));

const normaliser = (/** @type {unknown} */ t) => String(t ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const mots = (/** @type {unknown} */ t) => normaliser(t).match(/[a-z0-9]+/g) || [];
const couper = (/** @type {string} */ t, max = DETAIL_MAX) => (t.length > max ? `${t.slice(0, max)}…` : t);
// « proxys » trouve « proxy », sans qu'un mot court comme « ci » ne trouve « circuit ».
const racine = (/** @type {string} */ m) => (m.length > 3 ? m.replace(/[sx]$/, "") : m);

function chargerHistorique() {
  return { ...require("./historique/etapes.json"), ...require("./historique/defauts.json") };
}

/** Le commit et la date de construction de la version servie ; nuls hors d'une livraison. */
function versionLivree(fichier = path.join(__dirname, "..", ".release")) {
  try {
    const lu = Object.fromEntries(fs.readFileSync(fichier, "utf8").trim().split("\n").map((l) => l.split(/=(.*)/s).slice(0, 2)));
    return { commit: lu.cockpit || null, construiteLe: lu.construite || null };
  } catch {
    return { commit: null, construiteLe: null };
  }
}

/** Une étape ou un défaut, réduit à ce qui répond à « où en est… ». */
function fiche({ type, lot, x }) {
  const phase = x.suivi?.phase;
  return {
    type,
    id: x.id,
    ...(x.tache ? { tache: x.tache, noteRecueLe: x.recuLe } : {}),
    ...(lot ? { lot: `${lot.id} · ${lot.titre}` } : { severite: x.severite }),
    titre: x.titre,
    statut: STATUTS[x.statut] || x.statut,
    phase: phase ? LIBELLES_PHASE[phase] || phase : null,
    resteAFaire: x.suivi?.attente || null,
    detail: couper(String(x.detail || x.correctif || "")),
    criteres: (x.cadrage?.criteres || []).slice(0, CRITERES_MAX),
    preuves: (x.suivi?.preuves || []).slice(-PREUVES_MAX).map((/** @type {any} */ p) => ({ type: p.type, reference: p.reference })),
  };
}

// Dit au modèle quand il ne voit qu'une partie : il en concluait « un seul point ».
const compte = (/** @type {number} */ total, /** @type {number} */ max) => ({ total, ...(total > max ? { tronque: `seuls les ${max} premiers résultats sur ${total} sont rendus` } : {}) });

/** Une ligne de liste : assez pour répondre « lesquels », l'id sert à demander le détail. */
const ligne = (/** @type {any} */ x) => ({ id: x.id, ...(x.tache ? { tache: x.tache } : {}), titre: x.titre, statut: STATUTS[x.statut] || x.statut, phase: LIBELLES_PHASE[x.suivi?.phase] || null, resteAFaire: x.suivi?.attente ? couper(x.suivi.attente, 200) : null });

function bilanLot(/** @type {any} */ lot) {
  const compte = (/** @type {string} */ s) => lot.etapes.filter((/** @type {any} */ e) => e.statut === s).length;
  return { id: lot.id, titre: lot.titre, etapes: lot.etapes.length, terminees: compte("fait"), enCours: compte("en-cours"), pasCommencees: compte("a-faire") };
}

/**
 * L'historique complété par les notes. Sans note lisible, l'historique seul, avec un
 * avertissement : il ne contient que du travail fait et ne doit pas passer pour un état complet.
 * @param {any} historique
 * @param {(() => any[])|null} lireTaches
 */
function aJour(historique, lireTaches) {
  let taches = [];
  let motif = "aucune note de tâche reçue du vault";
  try {
    taches = lireTaches ? lireTaches() : [];
  } catch (err) {
    motif = `notes de tâche illisibles : ${err instanceof Error ? err.message : String(err)}`;
  }
  if (!taches.length) {
    return { feuille: historique, source: { source: "Historique livré avec le cockpit", avertissement: `${motif} ; seul le travail terminé avant le suivi par notes est rendu, les étapes et défauts ouverts manquent` } };
  }
  return {
    feuille: avecNotes(historique, taches),
    source: {
      source: "Entrées portant un champ « tache » : notes du vault, comme dans le Planning. Les autres : historique terminé, livré avec le cockpit.",
      derniereNoteRecueLe: taches.reduce((m, t) => (t.recuLe > m ? t.recuLe : m), ""),
    },
  };
}

/**
 * Quatre lectures : un numéro (étape, défaut ou lot entier), des mots, un filtre seul (la
 * liste entière, sans détail), ou rien (le bilan de chaque lot). `version` est ce qui est
 * livré : elle date l'historique, pas ce qui est suivi dans une note.
 * @param {{ id?: string|null, recherche?: string|null, statut?: "a-faire"|"en-cours"|"fait"|null, phase?: string|null, limite?: number }} demande
 * @param {{ feuille?: any, taches?: (() => any[])|null, version?: { commit: string|null, construiteLe: string|null } }} [options]
 */
function lireTaskboard({ id = null, recherche = null, statut = null, phase = null, limite = 5 }, { feuille: historique = chargerHistorique(), taches = null, version = versionLivree() } = {}) {
  const { feuille, source: origine } = aJour(historique, taches);
  const source = { ...origine, ...version };
  const garde = (/** @type {any} */ x) => (!statut || x.statut === statut) && (!phase || x.suivi?.phase === phase);
  const entrees = [
    ...feuille.lots.flatMap((/** @type {any} */ lot) => lot.etapes.map((/** @type {any} */ x) => ({ type: "étape", lot, x }))),
    ...feuille.defauts.map((/** @type {any} */ x) => ({ type: "défaut", lot: null, x })),
  ];
  if (id) {
    const voulu = normaliser(id).replace(/^(lot|etape|defaut|tache)\s+/, "").trim();
    const exacte = entrees.find((e) => normaliser(e.x.id) === voulu || normaliser(e.x.tache) === voulu);
    if (exacte) return { ...source, resultats: [fiche(exacte)] };
    const lot = feuille.lots.find((/** @type {any} */ l) => l.id === voulu);
    if (!lot) return { ...source, resultats: [], message: `aucun lot, étape ni défaut « ${id} » dans cette version` };
    const etapes = lot.etapes.filter(garde);
    return { ...source, lot: { ...bilanLot(lot), but: lot.but ?? null },
      resultats: etapes.map(ligne) };
  }
  const retenues = entrees.filter((e) => garde(e.x));
  const cherches = [...new Set(mots(recherche).filter((m) => m.length > 1 && !VIDES.has(m)).map(racine))];
  if (!cherches.length) {
    if (!statut && !phase) return { ...source, lots: feuille.lots.map(bilanLot) };
    return { ...source, ...compte(retenues.length, LISTE_MAX), resultats: retenues.slice(0, LISTE_MAX).map((e) => ligne(e.x)) };
  }
  const indexees = retenues.map((e) => ({ e, titre: new Set(mots(e.x.titre).map(racine)), corps: new Set(mots(`${e.lot?.titre ?? ""} ${e.x.detail ?? ""} ${e.x.correctif ?? ""} ${e.x.suivi?.attente ?? ""} ${(e.x.cadrage?.criteres || []).join(" ")}`).map(racine)) }));
  // Un mot rare distingue mieux une étape qu'un mot présent partout ; le titre compte triple.
  const poids = new Map(cherches.map((m) => {
    const n = indexees.filter((i) => i.titre.has(m) || i.corps.has(m)).length;
    return [m, n ? Math.log(1 + indexees.length / n) : 0];
  }));
  const classees = indexees
    .map((i) => ({ e: i.e, score: cherches.reduce((s, m) => s + (poids.get(m) || 0) * (i.titre.has(m) ? 3 : i.corps.has(m) ? 1 : 0), 0) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score);
  if (!classees.length) return { ...source, total: 0, resultats: [], message: "aucune étape ni défaut ne contient ces mots" };
  return { ...source, ...compte(classees.length, limite), resultats: classees.slice(0, limite).map((r) => fiche(r.e)) };
}

module.exports = { lireTaskboard, versionLivree };
