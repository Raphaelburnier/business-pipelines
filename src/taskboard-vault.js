// Les notes de tâche du vault Agentic OS, mises à la forme de la feuille pour « Demander »
// (src/taskboard-chat.js). Une étape ouverte se suit dans sa note ; la feuille ne garde que les
// défauts et l'historique des étapes faites. Fonctions pures, sans base ni fichier.
const NUMERO = /^\d+\.\d+[a-z]?$/;
const HORS_LOT = { id: "hors-lot", titre: "Tâches sans lot" };

/** Les puces d'une section « ## … » du corps d'une note. */
function puces(/** @type {string} */ corps, /** @type {RegExp} */ titre) {
  const section = corps.split(/^## /m).slice(1).find((s) => titre.test(s.split("\n", 1)[0]));
  return section ? section.split("\n").filter((l) => l.startsWith("- ")).map((l) => l.slice(2).trim()) : [];
}

/** Une note, à la forme d'une étape de la feuille. */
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

/**
 * La feuille où chaque étape suivie dans une note est remplacée par cette note. Une étape
 * ouverte de la feuille sans note n'est pas rendue, son statut n'est plus tenu : elle est
 * seulement nommée dans `sansNote`.
 * @param {any} feuille feuille assemblée avec son archive
 * @param {any[]} taches rendues par taches-vault.lister
 */
function avecNotes(feuille, taches) {
  const refs = new Set(feuille.lots.flatMap((/** @type {any} */ l) => l.etapes.map((/** @type {any} */ e) => e.id)));
  const parRef = new Map();
  /** @type {Map<string, any[]>} */
  const nouvelles = new Map();
  const horsLot = [];
  for (const t of taches) {
    const debut = / · /.test(t.titre) ? t.titre.split(" · ", 1)[0] : null;
    if (debut && refs.has(debut) && !parRef.has(debut)) parRef.set(debut, etapeDe(t, debut));
    // Une étape créée après la conversion n'existe que par sa note : elle garde son numéro.
    else if (debut && NUMERO.test(debut) && !refs.has(debut) && !parRef.has(debut)) {
      const lot = debut.split(".")[0];
      parRef.set(debut, etapeDe(t, debut));
      nouvelles.set(lot, [...(nouvelles.get(lot) ?? []), parRef.get(debut)]);
    }
    else horsLot.push(etapeDe(t, null));
  }
  /** @type {string[]} */
  const sansNote = [];
  const lots = feuille.lots.map((/** @type {any} */ lot) => ({
    ...lot,
    etapes: [...lot.etapes.flatMap((/** @type {any} */ e) => {
      if (parRef.has(e.id)) return [parRef.get(e.id)];
      if (e.statut === "fait") return [e];
      sansNote.push(e.id);
      return [];
    }), ...(nouvelles.get(lot.id) ?? [])],
  }));
  for (const [id, etapes] of nouvelles) if (!lots.some((/** @type {any} */ l) => l.id === id)) lots.push({ id, titre: `Lot ${id}`, etapes });
  if (horsLot.length) lots.push({ ...HORS_LOT, etapes: horsLot });
  return { feuille: { ...feuille, lots }, sansNote };
}

module.exports = { avecNotes };
