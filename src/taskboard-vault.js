// Les notes de tâche du vault Agentic OS, réunies à l'historique figé pour « Demander »
// (src/taskboard-chat.js). Une étape ou un défaut ouvert se suit dans sa note ; l'historique ne
// garde que ce qui était fait avant la conversion. Fonctions pures, sans base ni fichier.
const NUMERO = /^\d+\.\d+[a-z]?$/;
const DEFAUT = /^[A-Z]\d+$/;
const HORS_LOT = { id: "hors-lot", titre: "Tâches sans lot" };

/** Les puces d'une section « ## … » du corps d'une note. */
function puces(/** @type {string} */ corps, /** @type {RegExp} */ titre) {
  const section = corps.split(/^## /m).slice(1).find((s) => titre.test(s.split("\n", 1)[0]));
  return section ? section.split("\n").filter((l) => l.startsWith("- ")).map((l) => l.slice(2).trim()) : [];
}

/** Une note, à la forme d'une étape de l'historique. */
function etapeDe(/** @type {any} */ t, /** @type {string|null} */ ref) {
  const corps = t.objectif || "";
  const suivi = puces(corps, /^Suivi/);
  const preuve = /^Preuve \(([^)]+)\) : (.+)$/;
  const criteres = t.criteres || [];
  // Sans critère actif, la note dit elle-même ce qui manque avant un lancement.
  const attente = t.statut === "fait" ? [] : [...suivi.filter((l) => !preuve.test(l)), ...(criteres.length ? [] : puces(corps, /^Avant de lancer/))];
  return {
    id: ref || t.id,
    tache: t.id,
    recuLe: t.recuLe,
    titre: ref ? t.titre.slice(ref.length).replace(/^ · /, "") : t.titre,
    detail: corps.split(/^## /m)[0].trim(),
    statut: t.statut ?? "inconnu",
    cadrage: { criteres },
    suivi: {
      phase: t.statut === "fait" ? "clos" : t.phase || (t.statut === "a-faire" ? "a-faire" : null),
      attente: attente.join(" ") || null,
      preuves: suivi.map((l) => preuve.exec(l)).filter(Boolean).map((m) => ({ type: m[1], reference: m[2] })),
    },
  };
}

const parNumero = (/** @type {any} */ a, /** @type {any} */ b) => a.id.localeCompare(b.id, "fr", { numeric: true });

/**
 * L'historique complété par les notes. Une note porte son numéro en tête de titre : « 1.2 · … »
 * pour une étape, « R8 · … » pour un défaut. Elle prime sur l'entrée figée de même numéro.
 * @param {any} historique
 * @param {any[]} taches rendues par taches-vault.lister
 */
function avecNotes(historique, taches) {
  /** @type {Map<string, any>} */
  const parRef = new Map();
  const horsLot = [];
  for (const t of taches) {
    const debut = / · /.test(t.titre) ? t.titre.split(" · ", 1)[0] : null;
    if (debut && (NUMERO.test(debut) || DEFAUT.test(debut)) && !parRef.has(debut)) parRef.set(debut, etapeDe(t, debut));
    else horsLot.push(etapeDe(t, null));
  }
  const reunir = (/** @type {any[]} */ figees, /** @type {any[]} */ notes) => [...figees.filter((e) => !parRef.has(e.id)), ...notes].sort(parNumero);
  const etapes = [...parRef.values()].filter((e) => NUMERO.test(e.id));
  const duLot = (/** @type {string} */ id) => etapes.filter((e) => e.id.split(".")[0] === id);
  const lots = historique.lots.map((/** @type {any} */ lot) => ({ ...lot, etapes: reunir(lot.etapes, duLot(lot.id)) }));
  for (const id of new Set(etapes.map((e) => e.id.split(".")[0]))) {
    if (!lots.some((/** @type {any} */ l) => l.id === id)) lots.push({ id, titre: `Lot ${id}`, etapes: duLot(id).sort(parNumero) });
  }
  if (horsLot.length) lots.push({ ...HORS_LOT, etapes: horsLot });
  return { lots, defauts: reunir(historique.defauts, [...parRef.values()].filter((e) => DEFAUT.test(e.id))) };
}

module.exports = { avecNotes };
