// Module D de docs/SPEC-planning-vault.md : une note de tâche par étape ouverte de la feuille
// de route. Fonctions pures ; bin/feuille-vers-vault.js lit et écrit les fichiers.
//
// Rien n'est inventé : une étape sans cadrage donne une note sans critère, que le Planning
// affiche et refuse de lancer tant que Raphaël n'a pas écrit les critères.
const DOSSIER = "Tâches";
const PREFIXES = { BP: "business-pipelines", AO: "agent-orchestrator", REG: "agent-registry" };
const PHASES = new Set(["developpement", "fusion-attendue", "recette-attendue", "bloque"]);
// Mêmes bornes que champsDe (src/taches-vault.js), qui couperait le surplus sans le dire.
const CRITERE_MAX = 500;
const CRITERES_MAX = 30;

const idTache = (n) => `T-${String(n).padStart(4, "0")}`;
// Une chaîne JSON est une chaîne YAML valide : ni « : » ni « # » ne change son sens.
const yaml = (v) => JSON.stringify(String(v));

/** Le dépôt cible : celui de tous les fichiers annoncés s'il est unique, sinon le cockpit. */
function projetDe(etape) {
  const prefixes = new Set((etape.fichiers || []).map((f) => f.split(" ")[0]));
  const seul = prefixes.size === 1 ? PREFIXES[[...prefixes][0]] : null;
  return seul || PREFIXES.BP;
}

function nomFichier(etape) {
  const titre = etape.titre.replace(/[\\/:*?"<>|#^[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120).replace(/[. ]+$/, "");
  return `${DOSSIER}/${etape.id} ${titre}.md`;
}

function section(titre, lignes) {
  return lignes.length ? `\n## ${titre}\n\n${lignes.map((l) => `- ${l}`).join("\n")}\n` : "";
}

function contenu({ etape, lot, id, priorite, depend }) {
  const c = etape.cadrage || {};
  const s = etape.suivi || {};
  const criteres = c.criteres || [];
  const fichiers = etape.fichiers || [];
  const liste = (cle, valeurs) => (valeurs.length ? [`${cle}:`, ...valeurs.map((v) => `  - ${yaml(v)}`)] : []);
  const phase = etape.statut === "en-cours" ? (PHASES.has(s.phase) ? s.phase : "developpement") : null;
  return [
    "---",
    "tags: [cockpit/tache]",
    `id: ${id}`,
    `projet: ${projetDe(etape)}`,
    `priorite: ${priorite}`,
    ...(depend.length ? [`depend: [${depend.join(", ")}]`] : []),
    ...liste("fichiers", fichiers),
    ...liste("criteres", criteres),
    `recette: ${(c.cloture || {}).recetteRequise !== false}`,
    `statut: ${etape.statut}`,
    `phase:${phase ? ` ${phase}` : ""}`,
    "run:",
    "pr:",
    "---",
    `# ${etape.id} · ${etape.titre}`,
    "",
    etape.detail || etape.titre,
    "",
    "## Lot",
    "",
    `Lot ${lot.id}, ${lot.titre}. ${lot.but || ""}`.trim(),
    ...(lot.prerequis ? ["", `Prérequis du lot : ${lot.prerequis}`] : []),
    "",
  ].join("\n") + section("Directives", c.directives || []) + section("Exclusions", c.exclusions || [])
    + section("Suivi au moment de la conversion", [
      ...(s.attente ? [s.attente] : []),
      ...(s.preuves || []).map((p) => `Preuve (${p.type}) : ${p.reference}`),
    ]);
}

/**
 * @param {{ feuille: any, archive: any, dejaLa?: { chemin: string, id: string | null }[] }} o
 *   `dejaLa` : notes de tâche déjà présentes dans le vault.
 * @returns {{ notes: { chemin: string, texte: string, ref: string, id: string }[],
 *   existantes: string[], avertissements: string[] }}
 */
function convertir({ feuille, archive, dejaLa = [] }) {
  const ouvertes = feuille.lots.flatMap((lot) => lot.etapes.filter((e) => e.statut !== "fait").map((etape) => ({ lot, etape })));
  const faites = new Set([...feuille.lots, ...(archive.lots || [])].flatMap((l) => l.etapes.filter((e) => e.statut === "fait").map((e) => e.id)));
  const prefixe = (ref) => `${DOSSIER}/${ref} `;
  const presente = (ref) => dejaLa.find((n) => n.chemin.startsWith(prefixe(ref)));
  let suivant = dejaLa.reduce((m, n) => Math.max(m, n.id ? Number(n.id.slice(2)) : 0), 0);
  const ids = new Map();
  for (const { etape } of ouvertes) ids.set(etape.id, presente(etape.id) ? presente(etape.id).id : idTache(++suivant));

  // L'ordre du Planning : ce qui est en cours d'abord, puis l'ordre de la feuille.
  const ordre = [...ouvertes].sort((a, b) => Number(b.etape.statut === "en-cours") - Number(a.etape.statut === "en-cours"));
  const notes = [];
  const existantes = [];
  const avertissements = [];
  ordre.forEach(({ lot, etape }, i) => {
    if (presente(etape.id)) return void existantes.push(etape.id);
    const depend = [];
    for (const ref of (etape.cadrage || {}).dependances || []) {
      if (faites.has(ref)) continue;
      if (ids.get(ref)) depend.push(ids.get(ref));
      else avertissements.push(`${etape.id} : dépendance ${ref} introuvable`);
    }
    const criteres = (etape.cadrage || {}).criteres || [];
    if (criteres.length > CRITERES_MAX || criteres.some((x) => x.length > CRITERE_MAX)) avertissements.push(`${etape.id} : critères trop longs ou trop nombreux, le cockpit les couperait`);
    notes.push({ chemin: nomFichier(etape), ref: etape.id, id: ids.get(etape.id), texte: contenu({ etape, lot, id: ids.get(etape.id), priorite: (i + 1) * 10, depend }) });
  });
  return { notes, existantes, avertissements };
}

module.exports = { DOSSIER, convertir };
