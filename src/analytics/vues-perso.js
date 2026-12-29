// Vues personnelles de la page Analyse (lot 22.4, spécification validée le 2026-12-17).
//
// Une vue est { id, libelle, widgets }. Deux sortes de widget :
// - le format des vues préconfigurées (web/src/analytics/presets.ts) : { id, titre, table,
//   metrique, x, serie, graphique, taille, filtres, note }, contrôlé comme une requête de la page
//   (validerDemande) ;
// - le widget « question » (22.5, spécification validée le 2026-12-18) : { id, type: "question",
//   titre, question, config, taille }, où config est la configuration rendue par le modèle du PC,
//   revalidée par le contrôle SQL de 22.3 (demande-graphique.js).
// Les deux portent en option une description et jusqu'à 5 tags. Le navigateur propose, le serveur
// valide : un refus donne sa raison.
const crypto = require("crypto");
const { RefusRequete, TABLES, validerDemande } = require("./telemetrie");
const graphique = require("./demande-graphique");

const MAX_VUES = 12;
const MAX_WIDGETS = 24;
const MAX_TITRE = 80;
const MAX_LIBELLE = 40;
const MAX_NOTE = 300;
const MAX_TAGS = 5;
const MAX_TAG = 24;
const MAX_QUESTION = 500;
const GRAPHIQUES = ["ligne", "barres", "tableau", "kpi"];
const TAILLES = ["S", "M", "L"];
const ID = /^[A-Za-z0-9_-]{1,64}$/;

function texte(v, max, quoi) {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s) throw new RefusRequete(`${quoi} vide`);
  if (s.length > max) throw new RefusRequete(`${quoi} de plus de ${max} caractères`);
  return s;
}

function tags(brut, titre) {
  if (brut === undefined || brut === null) return [];
  if (!Array.isArray(brut)) throw new RefusRequete(`« ${titre} » : liste de tags attendue`);
  const propres = [];
  for (const t of brut) {
    const s = typeof t === "string" ? t.trim() : "";
    if (!s) continue;
    if (s.length > MAX_TAG) throw new RefusRequete(`« ${titre} » : tag de plus de ${MAX_TAG} caractères`);
    if (!propres.some((p) => p.toLowerCase() === s.toLowerCase())) propres.push(s);
  }
  if (propres.length > MAX_TAGS) throw new RefusRequete(`« ${titre} » : ${MAX_TAGS} tags au plus`);
  return propres;
}

/** Description et tags, communs aux deux sortes de widget. */
function extras(brut, titre, widget) {
  if (typeof brut.description === "string" && brut.description.trim()) {
    const d = brut.description.trim();
    if (d.length > MAX_NOTE) throw new RefusRequete(`« ${titre} » : description de plus de ${MAX_NOTE} caractères`);
    widget.description = d;
  }
  const t = tags(brut.tags, titre);
  if (t.length) widget.tags = t;
  return widget;
}

function idWidget(brut) {
  return typeof brut.id === "string" && ID.test(brut.id) ? brut.id : crypto.randomUUID();
}

function validerQuestion(brut, titre) {
  const question = typeof brut.question === "string" ? brut.question.trim() : "";
  if (question.length < 3 || question.length > MAX_QUESTION) throw new RefusRequete(`« ${titre} » : question de 3 à ${MAX_QUESTION} caractères attendue`);
  let config;
  try {
    config = graphique.validerConfig(brut.config);
  } catch (err) {
    if (err instanceof graphique.RefusGraphique) throw new RefusRequete(`« ${titre} » : ${err.message}`);
    throw err;
  }
  return extras(brut, titre, { id: idWidget(brut), type: "question", titre, question, config, taille: brut.taille });
}

function validerWidget(brut, rang) {
  if (!brut || typeof brut !== "object" || Array.isArray(brut)) throw new RefusRequete(`widget ${rang} illisible`);
  const titre = texte(brut.titre, MAX_TITRE, `titre du widget ${rang}`);
  if (!TAILLES.includes(brut.taille)) throw new RefusRequete(`« ${titre} » : taille attendue S, M ou L`);
  if (brut.type === "question") return validerQuestion(brut, titre);
  if (brut.type !== undefined) throw new RefusRequete(`« ${titre} » : sorte de widget inconnue`);
  if (!GRAPHIQUES.includes(brut.graphique)) throw new RefusRequete(`« ${titre} » : type de graphique attendu ${GRAPHIQUES.join(", ")}`);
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
    id: idWidget(brut),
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
  return extras(brut, titre, widget);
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

module.exports = { validerVue, enregistrer, MAX_VUES, MAX_WIDGETS, MAX_TAGS };
