// Routes de la page d'analyse (lot 22.1). `traiter` rend false quand la route n'est pas la
// sienne ; sinon la réponse est partie.
//
// Écriture du PC (22.2) : /ingest reçoit les lots du collecteur, avec le jeton qui pousse déjà
// le quota (/api/quota/claude). Le jeton est contrôlé avant toute lecture du corps.
//
// Question vers graphique (22.3) : /demander crée un travail « graphique » dans la file du pont
// du PC, /demande le relit ; le SQL rendu par le PC est validé et exécuté ici, en lecture seule
// (src/analytics/demande-graphique.js). /epingles garde les graphiques retenus dans
// analytics-layouts.json, à côté de telemetry.db. /export rend une table en CSV pour Jupyter,
// filtrable par source.
//
// Vues personnelles (22.4) : /vues lit et écrit la clé `vues` du même fichier ; chaque widget est
// validé contre le catalogue des métriques (src/analytics/vues-perso.js). Un widget « question »
// (22.5) garde la configuration du modèle ; /vues/donnees la revalide et l'exécute, comme une épingle.
//
// Lecture : /schema et /query synchronisent d'abord l'event store si la dernière ingestion
// date de plus d'une minute, pour qu'un rechargement montre le dernier run sans bouton.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const apiPullRequests = require("./api-pull-requests");
const { Telemetrie, RefusRequete } = require("./analytics/telemetrie");
const demo = require("./analytics/demo");
const lotPc = require("./analytics/lot-pc");
const conseiller = require("./conseiller");
const graphique = require("./analytics/demande-graphique");
const vuesPerso = require("./analytics/vues-perso");

const MAX_EPINGLES = 30;
const fichierVues = (t) => path.join(path.dirname(t.fichier), "analytics-layouts.json");

function lireVues(t) {
  try {
    const v = JSON.parse(fs.readFileSync(fichierVues(t), "utf8"));
    if (v && Array.isArray(v.epingles)) return { ...v, vues: Array.isArray(v.vues) ? v.vues : [] };
  } catch {}
  return { version: 1, epingles: [], vues: [] };
}

function ecrireVues(t, vues) {
  const cible = fichierVues(t);
  const tmp = `${cible}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(vues, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, cible);
}

// Une configuration est revalidée et réexécutée à chaque lecture : rien de ce que le PC a
// rendu, ni de ce qui a été épinglé, n'est cru sur parole.
async function avecDonnees(t, config) {
  try {
    const propre = graphique.validerConfig(config);
    return { config: propre, donnees: await graphique.executer(t.fichier, propre) };
  } catch (err) {
    if (err instanceof graphique.RefusGraphique) return { config: config ?? null, refus: err.message };
    throw err;
  }
}

// Chaque graphique tourne dans son propre processus : trois à la fois au plus sur le NAS.
async function parLots(elements, fn, largeur = 3) {
  const resultats = new Array(elements.length);
  let suivant = 0;
  const ouvrier = async () => {
    while (suivant < elements.length) {
      const i = suivant++;
      resultats[i] = await fn(elements[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(largeur, elements.length) }, ouvrier));
  return resultats;
}

function enCsv(colonnes, lignes) {
  const champ = (v) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `${[colonnes.join(","), ...lignes.map((l) => colonnes.map((c) => champ(l[c])).join(","))].join("\n")}\n`;
}

let telemetrie = null;
let erreurOuverture = null;

function ouvrir(c) {
  if (telemetrie || erreurOuverture) return telemetrie;
  // Le fichier que le cockpit a réellement ouvert, même quand le chemin vient du défaut du moteur.
  const eventStore = c.ENV.ORCH_EVENT_STORE || c.store()?.chemin || null;
  const dossier = eventStore ? path.dirname(eventStore) : path.join(c.RACINE, "etat");
  try {
    telemetrie = new Telemetrie({ fichier: c.ENV.COCKPIT_TELEMETRIE || path.join(dossier, "telemetry.db"), eventStore });
  } catch (err) {
    erreurOuverture = err.message;
    console.error(`base d'analyse indisponible : ${err.message}`);
  }
  return telemetrie;
}

async function traiter(req, res, chemin, qui, c) {
  if (!chemin.startsWith("/api/analytics/")) return false;
  const { json, corpsJson } = c;
  if (chemin === "/api/analytics/ingest") {
    if (!conseiller.jetonValide(req.headers, c.QUOTA_JETON_SHA256)) return json(res, 401, { erreur: "jeton du PC absent ou faux" });
    if (req.method !== "POST") return json(res, 405, { erreur: "méthode non prise en charge" });
  }
  const t = ouvrir(c);
  if (!t) return json(res, 503, { erreur: `base d'analyse indisponible : ${erreurOuverture}` });

  if (chemin === "/api/analytics/ingest") {
    // 500 lignes d'environ 600 octets : 1 Mo laisse de la marge sans ouvrir la porte à un envoi massif.
    const corps = await c.corpsAgent(req, res, 1_000_000);
    if (corps === null) return undefined;
    try {
      const lot = lotPc.validerLot(corps);
      return json(res, 202, { recues: lot.lignes.length, ecrites: t.ingererLot(lot) });
    } catch (err) {
      if (err instanceof lotPc.RefusLot) return json(res, 400, { erreur: err.message });
      throw err;
    }
  }

  if (chemin === "/api/analytics/schema" && req.method === "GET") {
    t.synchroniserSiAncien();
    return json(res, 200, { ...t.schema(), operateur: apiPullRequests.peutFusionner(qui, c.LIVRAISON_AUTORISES) });
  }
  if (chemin === "/api/analytics/query" && req.method === "POST") {
    const demande = await corpsJson(req, res, 16_000);
    if (demande === null) return undefined;
    t.synchroniserSiAncien();
    try {
      return json(res, 200, t.requete(demande));
    } catch (err) {
      if (err instanceof RefusRequete) return json(res, 400, { erreur: err.message });
      throw err;
    }
  }
  const parametres = new URL(req.url, "http://cockpit").searchParams;
  const operateur = apiPullRequests.peutFusionner(qui, c.LIVRAISON_AUTORISES);

  if (chemin === "/api/analytics/export" && req.method === "GET") {
    const table = parametres.get("table") || "execution";
    const periode = parametres.get("periode") || "tout";
    let export_;
    try {
      export_ = t.exporter(table, periode, parametres.get("source") || null);
    } catch (err) {
      if (err instanceof RefusRequete) return json(res, 400, { erreur: err.message });
      throw err;
    }
    const jour = new Date().toISOString().slice(0, 10);
    res.writeHead(200, {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="telemetrie-${table}${parametres.get("source") ? `-${parametres.get("source")}` : ""}-${periode}-${jour}.csv"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    return res.end(enCsv(export_.colonnes, export_.lignes));
  }

  if (chemin === "/api/analytics/demander" && req.method === "POST") {
    if (!operateur) return json(res, 403, { erreur: "Question réservée à l'opérateur" });
    if (c.ERREUR_CONFIGURATION_CONSEILLER) return json(res, 503, { erreur: `pont du PC non configuré : ${c.ERREUR_CONFIGURATION_CONSEILLER}` });
    const demande = await corpsJson(req, res, 4_000);
    if (demande === null) return undefined;
    const question = typeof demande.question === "string" ? demande.question.trim() : "";
    if (question.length < 3 || question.length > 500) return json(res, 400, { erreur: "question de 3 à 500 caractères attendue" });
    const id = conseiller.demanderGraphique(c.CONSEILLER_BASE, { question, contexte: graphique.contexte(t.fichier) });
    return json(res, 202, { id });
  }
  if (chemin === "/api/analytics/demande" && req.method === "GET") {
    const d = conseiller.lireGraphique(c.CONSEILLER_BASE, parametres.get("id"));
    if (!d) return json(res, 404, { erreur: "question inconnue" });
    const { resultat, ...etat } = d;
    if (d.statut !== "fait") return json(res, 200, etat);
    return json(res, 200, { ...etat, modele: typeof resultat?.modele === "string" ? resultat.modele : null, ...(await avecDonnees(t, resultat?.config)) });
  }
  if (chemin === "/api/analytics/epingles" && req.method === "GET") {
    const vues = lireVues(t);
    const epingles = await parLots(vues.epingles, async (e) => ({ id: e.id, question: e.question, epingleLe: e.epingleLe, ...(await avecDonnees(t, e.config)) }));
    return json(res, 200, { epingles });
  }
  if (chemin === "/api/analytics/epingles" && req.method === "POST") {
    if (!operateur) return json(res, 403, { erreur: "Épingles réservées à l'opérateur" });
    const demande = await corpsJson(req, res, 1_000);
    if (demande === null) return undefined;
    const vues = lireVues(t);
    if (demande.action === "retirer") {
      vues.epingles = vues.epingles.filter((e) => e.id !== demande.id);
      ecrireVues(t, vues);
      return json(res, 200, { epingles: vues.epingles.length });
    }
    if (demande.action !== "ajouter") return json(res, 400, { erreur: "action attendue : ajouter ou retirer" });
    if (vues.epingles.length >= MAX_EPINGLES) return json(res, 400, { erreur: `${MAX_EPINGLES} graphiques épinglés au plus` });
    const d = conseiller.lireGraphique(c.CONSEILLER_BASE, demande.demande);
    if (!d || d.statut !== "fait") return json(res, 400, { erreur: "seule une question aboutie s'épingle" });
    let config;
    try {
      config = graphique.validerConfig(d.resultat?.config);
    } catch (err) {
      if (err instanceof graphique.RefusGraphique) return json(res, 400, { erreur: err.message });
      throw err;
    }
    // La configuration vient de la base du pont, jamais du navigateur.
    vues.epingles.push({ id: crypto.randomUUID(), question: d.question, config, epingleLe: new Date().toISOString() });
    ecrireVues(t, vues);
    return json(res, 201, { epingles: vues.epingles.length });
  }

  if (chemin === "/api/analytics/vues" && req.method === "GET") {
    return json(res, 200, { vues: lireVues(t).vues });
  }
  if (chemin === "/api/analytics/vues/donnees" && req.method === "GET") {
    const vue = lireVues(t).vues.find((v) => v.id === parametres.get("vue"));
    const widget = vue?.widgets.find((w) => w.id === parametres.get("widget"));
    if (!widget || widget.type !== "question") return json(res, 404, { erreur: "widget inconnu" });
    return json(res, 200, await avecDonnees(t, widget.config));
  }
  if (chemin === "/api/analytics/vues" && req.method === "POST") {
    if (!operateur) return json(res, 403, { erreur: "Vues personnelles réservées à l'opérateur" });
    // 24 widgets « question » de 4 000 caractères de SQL au plus, plus leurs textes.
    const demande = await corpsJson(req, res, 160_000);
    if (demande === null) return undefined;
    const fichier = lireVues(t);
    if (demande.action === "supprimer") {
      fichier.vues = fichier.vues.filter((v) => v.id !== demande.id);
      ecrireVues(t, fichier);
      return json(res, 200, { vues: fichier.vues });
    }
    if (demande.action !== "enregistrer") return json(res, 400, { erreur: "action attendue : enregistrer ou supprimer" });
    try {
      const vue = vuesPerso.validerVue(demande.vue);
      fichier.vues = vuesPerso.enregistrer(fichier.vues, vue);
      ecrireVues(t, fichier);
      return json(res, 200, { vue, vues: fichier.vues });
    } catch (err) {
      if (err instanceof RefusRequete) return json(res, 400, { erreur: err.message });
      throw err;
    }
  }

  if (chemin === "/api/analytics/sync" && req.method === "POST") {
    const demande = await corpsJson(req, res, 1_000);
    if (demande === null) return undefined;
    return json(res, 200, { synchronisation: t.synchroniser(), ingestion: t.schema().ingestion });
  }
  if (chemin === "/api/analytics/demo" && req.method === "POST") {
    if (!apiPullRequests.peutFusionner(qui, c.LIVRAISON_AUTORISES)) return json(res, 403, { erreur: "Données de démo réservées à l'opérateur" });
    const demande = await corpsJson(req, res, 1_000);
    if (demande === null) return undefined;
    if (demande.action === "purger") return json(res, 200, { retirees: t.purgerDemo() });
    if (demande.action === "charger") {
      t.purgerDemo();
      return json(res, 200, { chargees: t.chargerDemo(demo.generer()) });
    }
    return json(res, 400, { erreur: "action attendue : charger ou purger" });
  }
  return json(res, 405, { erreur: "méthode ou route d'analyse non prise en charge" });
}

module.exports = { traiter };
