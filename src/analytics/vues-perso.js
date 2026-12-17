// Vues personnelles de la page Analyse (lot 22.4, spécification validée le 2026-12-17).
//
// Une vue est { id, libelle, widgets } ; un widget a le format des vues préconfigurées
// (web/src/analytics/presets.ts) : { id, titre, table, metrique, x, serie, graphique, taille,
// filtres, note }. Le navigateur propose, le serveur valide : chaque widget passe par le même contrôle
// qu'une requête de la page (validerDemande), donc une métrique ou une dimension inconnue est
// refusée à l'enregistrement, avec sa raison.
const crypto = require("crypto");
const { RefusRequete, TABLES, validerDemande } = require("./telemetrie");

const MAX_VUES = 12;
const MAX_WIDGETS = 24;
const MAX_TITRE = 80;
const MAX_LIBELLE = 40;
const MAX_NOTE = 300;
const GRAPHIQUES = ["ligne", "barres", "tableau", "kpi"];
const TAILLES = ["S", "M", "L"];
const ID = /^[A-Za-z0-9_-]{1,64}$/;

function texte(v, max, quoi) {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s) throw new RefusRequete(`${quoi} vide`);
  if (s.length > max) throw new RefusRequete(`${quoi} de plus de ${max} caractères`);
  return s;
}

function validerWidget(brut, rang) {
  if (!brut || typeof brut !== "object" || Array.isArray(brut)) throw new RefusRequete(`widget ${rang} illisible`);
  const titre = texte(brut.titre, MAX_TITRE, `titre du widget ${rang}`);
  if (!GRAPHIQUES.includes(brut.graphique)) throw new RefusRequete(`« ${titre} » : type de graphique attendu ${GRAPHIQUES.join(", ")}`);
  if (!TAILLES.includes(brut.taille)) throw new RefusRequete(`« ${titre} » : taille attendue S, M ou L`);
  let d;
  try {
    d = validerDemande({ table: brut.table, metrique: brut.metrique, x: brut.x ?? null, serie: brut.serie ?? null, filtres: brut.filtres ?? {}, periode: "7j" });
  } catch (err) {
    if (err instanceof RefusRequete) throw new RefusRequete(`« ${titre} » : ${err.message}`);
    throw err;
  }
  // Une métrique masquée (le coût équivalent en dollars) n'apparaît jamais dans la page.
  if (TABLES[d.table].metriques[d.metrique].masquee) throw new RefusRequete(`« ${titre} » : métrique non affichable`);
  // Un KPI est un seul nombre : ni axe ni détail.
  const kpi = brut.graphique === "kpi";
  const widget = {
    id: typeof brut.id === "string" && ID.test(brut.id) ? brut.id : crypto.randomUUID(),
    titre,
    table: d.table,
    metrique: d.metrique,
    x: kpi ? null : d.x,
    graphique: brut.graphique,
    taille: brut.taille,
  };
  if (!kpi && d.serie) widget.serie = d.serie;
  // La note d'une vue préconfigurée (source manquante, approximation) suit sa copie.
  if (typeof brut.note === "string" && brut.note.trim()) widget.note = brut.note.trim().slice(0, MAX_NOTE);
  if (Object.keys(d.filtres).length) widget.filtres = d.filtres;
  return widget;
}

/** Valide une vue envoyée par la page. Rend la vue nettoyée ou lève RefusRequete. */
function validerVue(brut) {
  if (!brut || typeof brut !== "object" || Array.isArray(brut)) throw new RefusRequete("vue absente");
  const libelle = texte(brut.libelle, MAX_LIBELLE, "nom de la vue");
  if (!Array.isArray(brut.widgets)) throw new RefusRequete("liste de widgets attendue");
  if (brut.widgets.length > MAX_WIDGETS) throw new RefusRequete(`${MAX_WIDGETS} widgets au plus par vue`);
  const widgets = brut.widgets.map((w, i) => validerWidget(w, i + 1));
  // Deux widgets du même identifiant se confondraient dans la grille.
  const vus = new Set();
  for (const w of widgets) {
    if (vus.has(w.id)) w.id = crypto.randomUUID();
    vus.add(w.id);
  }
  return { id: typeof brut.id === "string" && ID.test(brut.id) ? brut.id : crypto.randomUUID(), libelle, widgets };
}

/** Remplace la vue de même identifiant ou l'ajoute. Rend la liste à écrire. */
function enregistrer(vues, vue) {
  const i = vues.findIndex((v) => v.id === vue.id);
  if (i >= 0) return vues.map((v, j) => (j === i ? vue : v));
  if (vues.length >= MAX_VUES) throw new RefusRequete(`${MAX_VUES} vues au plus`);
  return [...vues, vue];
}

module.exports = { validerVue, enregistrer, MAX_VUES, MAX_WIDGETS };
