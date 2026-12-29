// La base analytique du cockpit (lot 22) : `telemetry.db`, à côté de l'event store.
//
// Pourquoi une base à part plutôt que des vues sur l'event store. L'event store porte aussi
// les commandes signées, les conversations et les approbations ; la page d'analyse, et plus
// tard la question en langage naturel, ne doivent lire que des mesures. On recopie donc ce
// qui se mesure, ligne par ligne, avec un identifiant stable (`event_uid`) : une ingestion
// rejouée réécrit les mêmes lignes au lieu d'en ajouter.
//
// Les agrégations se font en JS sur des colonnes tirées d'une liste blanche : le client ne
// choisit que des clés connues, jamais un fragment SQL. SQLite n'a pas de percentile, et le
// volume (quelques milliers d'étapes) ne justifie pas mieux.
const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS execution_events (
  id                  INTEGER PRIMARY KEY,
  event_uid           TEXT NOT NULL UNIQUE,
  source              TEXT NOT NULL,
  timestamp           TEXT NOT NULL,
  run_id              TEXT,
  pipeline_name       TEXT,
  project_id          TEXT,
  machine_id          TEXT,
  step_type           TEXT,
  agent_role          TEXT,
  provider            TEXT,
  model_name          TEXT,
  is_local            INTEGER NOT NULL DEFAULT 0,
  tokens_in           INTEGER NOT NULL DEFAULT 0,
  tokens_out          INTEGER NOT NULL DEFAULT 0,
  tokens_cache_read   INTEGER NOT NULL DEFAULT 0,
  cout_equivalent_usd REAL,
  ttft_ms             REAL,
  duration_ms         REAL,
  tokens_per_sec      REAL,
  vram_mb             REAL,
  attempt             INTEGER NOT NULL DEFAULT 1,
  loop_index          INTEGER NOT NULL DEFAULT 0,
  status              TEXT NOT NULL,
  error_category      TEXT
);
CREATE INDEX IF NOT EXISTS execution_temps ON execution_events(timestamp);
CREATE TABLE IF NOT EXISTS gate_events (
  id                INTEGER PRIMARY KEY,
  event_uid         TEXT NOT NULL UNIQUE,
  source            TEXT NOT NULL,
  timestamp         TEXT NOT NULL,
  run_id            TEXT,
  pipeline_name     TEXT,
  project_id        TEXT,
  tool_or_gate_name TEXT NOT NULL,
  gate_kind         TEXT,
  passed            INTEGER NOT NULL,
  retry_count       INTEGER NOT NULL DEFAULT 0,
  duration_ms       REAL,
  details           TEXT
);
CREATE INDEX IF NOT EXISTS gate_temps ON gate_events(timestamp);
CREATE TABLE IF NOT EXISTS quota_samples (
  id          INTEGER PRIMARY KEY,
  event_uid   TEXT NOT NULL UNIQUE,
  source      TEXT NOT NULL,
  timestamp   TEXT NOT NULL,
  runtime     TEXT NOT NULL,
  fenetre     TEXT NOT NULL,
  utilisation REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS quota_temps ON quota_samples(timestamp);
CREATE TABLE IF NOT EXISTS ingestion (
  source     TEXT PRIMARY KEY,
  filigrane  INTEGER NOT NULL DEFAULT 0,
  synchro_le TEXT,
  lignes     INTEGER NOT NULL DEFAULT 0,
  erreur     TEXT
);
`;

const COLONNES_EXECUTION = [
  "event_uid", "source", "timestamp", "run_id", "pipeline_name", "project_id", "machine_id", "step_type", "agent_role",
  "provider", "model_name", "is_local", "tokens_in", "tokens_out", "tokens_cache_read", "cout_equivalent_usd", "ttft_ms",
  "duration_ms", "tokens_per_sec", "vram_mb", "attempt", "loop_index", "status", "error_category",
];
const COLONNES_GATE = [
  "event_uid", "source", "timestamp", "run_id", "pipeline_name", "project_id", "tool_or_gate_name", "gate_kind", "passed",
  "retry_count", "duration_ms", "details",
];
const COLONNES_QUOTA = ["event_uid", "source", "timestamp", "runtime", "fenetre", "utilisation"];

function upsert(table, colonnes) {
  const maj = colonnes.filter((c) => c !== "event_uid").map((c) => `${c}=excluded.${c}`).join(", ");
  return `INSERT INTO ${table} (${colonnes.join(", ")}) VALUES (${colonnes.map(() => "?").join(", ")})
    ON CONFLICT(event_uid) DO UPDATE SET ${maj}`;
}

// Le moteur nomme le même fournisseur de plusieurs façons selon l'époque du runner.
const PROVIDERS = { anthropic: "anthropic", claude: "anthropic", codex: "openai", openai: "openai", ollama: "ollama", lmstudio: "local_lmstudio", local: "local_pytorch" };
// OmniRoute est désactivé depuis le 2026-11-29 : ses anciennes étapes ne décrivent plus aucun
// fournisseur en service. L'event store du moteur les garde, la page Analyse ne les montre pas.
const FOURNISSEUR_RETIRE = "omniroute";
const LOCAUX = new Set(["ollama", "local_lmstudio", "local_pytorch"]);
// Une étape de contrôle : son outcome tranche, pas seulement son statut d'exécution.
const TYPES_CONTROLE = new Set(["script", "review", "verify", "verification"]);
const ERREURS_ETAPE = ["step.failed", "script.failed", "node.failed", "quota.hit", "review.invalid", "budget.exceeded"];

const passe = (outcome) => !outcome || /^(pass|ok|approved|succe)/i.test(String(outcome));
const pipelineNom = (ref) => (ref ? String(ref).replace(/@[^@]*$/, "") : null);
const dureeMs = (debut, fin) => {
  const a = Date.parse(debut), b = Date.parse(fin);
  return Number.isFinite(a) && Number.isFinite(b) && b >= a ? b - a : null;
};
function lireJson(texte) {
  try { return JSON.parse(texte); } catch { return {}; }
}

function categorieErreur(evenement) {
  if (!evenement) return null;
  if (evenement.type === "quota.hit") return evenement.payload.erreur || "quota";
  const brut = evenement.payload.erreur || evenement.payload.error || evenement.payload.message || evenement.type;
  const texte = String(brut).split("\n")[0];
  if (/timeout|délai|inactivit|timed out/i.test(texte)) return "timeout";
  return texte.slice(0, 80);
}

function statutExecution(etape, erreur) {
  if (etape.status === "waiting_quota" || erreur?.type === "quota.hit") return "quota";
  if (etape.status === "cancelled") return "cancelled";
  if (TYPES_CONTROLE.has(etape.type) && !passe(etape.outcome)) return "gate_rejected";
  if (etape.status === "failed") return categorieErreur(erreur) === "timeout" ? "timeout" : "tool_error";
  if (etape.status === "succeeded") return "success";
  return etape.status;
}

class Telemetrie {
  constructor({ fichier, eventStore = null }) {
    this.fichier = fichier;
    this.eventStore = eventStore;
    fs.mkdirSync(path.dirname(fichier), { recursive: true });
    this.db = new DatabaseSync(fichier, { timeout: 5000 });
    this.db.exec("PRAGMA journal_mode=WAL;");
    this.db.exec(SCHEMA);
    this.derniereSynchro = 0;
  }

  fermer() { this.db.close(); }

  ecrire(table, colonnes, lignes) {
    const requete = this.db.prepare(upsert(table, colonnes));
    this.db.exec("BEGIN");
    try {
      for (const ligne of lignes) requete.run(...colonnes.map((c) => (ligne[c] === undefined ? null : ligne[c])));
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
    return lignes.length;
  }

  etatIngestion(source) {
    return this.db.prepare("SELECT source, filigrane, synchro_le, lignes, erreur FROM ingestion WHERE source = ?").get(source) || null;
  }

  noterIngestion(source, { filigrane, lignes, erreur = null }) {
    this.db.prepare(`INSERT INTO ingestion (source, filigrane, synchro_le, lignes, erreur) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(source) DO UPDATE SET filigrane=excluded.filigrane, synchro_le=excluded.synchro_le,
      lignes=ingestion.lignes + excluded.lignes, erreur=excluded.erreur`).run(source, filigrane, new Date().toISOString(), lignes, erreur);
  }

  /** Synchronise si la dernière date de plus de `ageMaxMs` ; rend le compte rendu ou null. */
  synchroniserSiAncien(ageMaxMs = 60_000) {
    if (Date.now() - this.derniereSynchro < ageMaxMs) return null;
    return this.synchroniser();
  }

  synchroniser() {
    this.derniereSynchro = Date.now();
    try {
      return { moteur: this.ingererMoteur() };
    } catch (err) {
      const avant = this.etatIngestion("moteur");
      this.noterIngestion("moteur", { filigrane: avant?.filigrane || 0, lignes: 0, erreur: String(err.message).slice(0, 300) });
      return { moteur: { erreur: err.message } };
    }
  }

  // Les étapes sont relues en entier à chaque passage : une étape en cours change encore de
  // statut, et l'upsert par `event_uid` rend la relecture sans effet sur ce qui n'a pas bougé.
  // Les événements, eux, ne changent plus une fois écrits : un filigrane sur `events.id` suffit.
  ingererMoteur() {
    if (!this.eventStore || !fs.existsSync(this.eventStore)) return { ignore: "event store absent" };
    const source = new DatabaseSync(this.eventStore, { readOnly: true, timeout: 5000 });
    try {
      const erreurs = new Map();
      const placeholders = ERREURS_ETAPE.map(() => "?").join(", ");
      for (const e of source.prepare(`SELECT step_id, type, payload_json FROM events WHERE step_id IS NOT NULL AND type IN (${placeholders}) ORDER BY id`).all(...ERREURS_ETAPE)) {
        erreurs.set(e.step_id, { type: e.type, payload: lireJson(e.payload_json) });
      }
      const etapes = source.prepare(`SELECT s.*, r.project_id, r.pipeline_ref FROM steps s LEFT JOIN runs r ON r.id = s.run_id
        WHERE s.finished_at IS NOT NULL`).all();
      const executions = [];
      const gates = [];
      for (const s of etapes) {
        if (s.llm_via === FOURNISSEUR_RETIRE) continue;
        const erreur = erreurs.get(s.id) || null;
        const provider = s.llm_via ? PROVIDERS[s.llm_via] || s.llm_via : null;
        const duree = dureeMs(s.started_at, s.finished_at);
        const commun = { source: "moteur", timestamp: s.finished_at, run_id: s.run_id, pipeline_name: pipelineNom(s.pipeline_ref), project_id: s.project_id };
        executions.push({
          ...commun,
          event_uid: `moteur:step:${s.id}`,
          machine_id: s.machine_id, step_type: s.type, agent_role: s.agent_ref || s.node_id,
          provider, model_name: s.llm_model, is_local: provider && LOCAUX.has(provider) ? 1 : 0,
          tokens_in: s.tokens_in || 0, tokens_out: s.tokens_out || 0, tokens_cache_read: 0,
          cout_equivalent_usd: s.est_cost_usd || null, duration_ms: duree,
          tokens_per_sec: duree && s.tokens_out ? (s.tokens_out * 1000) / duree : null,
          attempt: s.attempt || 1, loop_index: s.loop_index || 0,
          status: statutExecution(s, erreur), error_category: s.status === "succeeded" && passe(s.outcome) ? null : categorieErreur(erreur),
        });
        if (TYPES_CONTROLE.has(s.type) || s.outcome) {
          gates.push({
            ...commun,
            event_uid: `moteur:gate:${s.id}`,
            tool_or_gate_name: s.node_id, gate_kind: s.type,
            passed: s.status === "succeeded" && passe(s.outcome) ? 1 : 0,
            retry_count: Math.max(0, (s.attempt || 1) - 1) + (s.loop_index || 0),
            duration_ms: duree, details: s.outcome ? String(s.outcome).slice(0, 200) : null,
          });
        }
      }

      const filigrane = this.etatIngestion("moteur")?.filigrane || 0;
      const evenements = source.prepare(`SELECT e.id, e.ts, e.run_id, e.type, e.payload_json, r.project_id, r.pipeline_ref
        FROM events e LEFT JOIN runs r ON r.id = e.run_id
        WHERE e.id > ? AND e.type IN ('verification.command.finished', 'gate.pass', 'gate.fail', 'runtime.quota_snapshot')
        ORDER BY e.id`).all(filigrane);
      const quotas = [];
      let max = filigrane;
      for (const e of evenements) {
        max = Math.max(max, e.id);
        const p = lireJson(e.payload_json);
        const commun = { source: "moteur", timestamp: e.ts, run_id: e.run_id, pipeline_name: pipelineNom(e.pipeline_ref), project_id: e.project_id };
        if (e.type === "verification.command.finished") {
          gates.push({ ...commun, event_uid: `moteur:ev:${e.id}`, tool_or_gate_name: `${p.node || "verify"}:${p.kind || "commande"}`, gate_kind: "commande",
            passed: p.exitCode === 0 && !p.timedOut ? 1 : 0, retry_count: 0, duration_ms: Number.isFinite(p.durationMs) ? p.durationMs : null,
            details: p.timedOut ? "délai dépassé" : p.exitCode === 0 ? null : `code ${p.exitCode}` });
        } else if (e.type === "gate.pass" || e.type === "gate.fail") {
          gates.push({ ...commun, event_uid: `moteur:ev:${e.id}`, tool_or_gate_name: p.stage || "gate", gate_kind: "gate",
            passed: e.type === "gate.pass" ? 1 : 0, retry_count: Math.max(0, (p.cycle || 1) - 1), duration_ms: null,
            details: p.items !== undefined ? `${p.items} point(s)` : null });
        } else if (Array.isArray(p.fenetres)) {
          for (const f of p.fenetres) {
            if (typeof f?.utilisation !== "number" || !f.id) continue;
            quotas.push({ event_uid: `moteur:ev:${e.id}:${f.id}`, source: p.source || "moteur", timestamp: p.observeLe || e.ts, runtime: p.runtime || "claude", fenetre: f.id, utilisation: f.utilisation });
          }
        }
      }
      // Les lignes copiées avant ce retrait ; leur contrôle éventuel part avec elles.
      this.db.prepare("DELETE FROM gate_events WHERE event_uid IN (SELECT replace(event_uid, 'moteur:step:', 'moteur:gate:') FROM execution_events WHERE source = 'moteur' AND provider = ?)").run(FOURNISSEUR_RETIRE);
      this.db.prepare("DELETE FROM execution_events WHERE source = 'moteur' AND provider = ?").run(FOURNISSEUR_RETIRE);
      const lignes = this.ecrire("execution_events", COLONNES_EXECUTION, executions)
        + this.ecrire("gate_events", COLONNES_GATE, gates)
        + this.ecrire("quota_samples", COLONNES_QUOTA, quotas);
      this.noterIngestion("moteur", { filigrane: max, lignes: evenements.length });
      return { etapes: executions.length, controles: gates.length, quotas: quotas.length, lignes };
    } finally {
      source.close();
    }
  }

  /**
   * Un lot du collecteur PC (22.2), déjà validé par `lot-pc.validerLot`. Les lignes portent des
   * `event_uid` stables : un lot renvoyé après une coupure réécrit les mêmes lignes.
   */
  ingererLot({ machine, envoyeLe, lignes }) {
    const ecrites = this.ecrire("execution_events", COLONNES_EXECUTION, lignes);
    this.noterIngestion(`pc:${machine}`, { filigrane: Date.parse(envoyeLe), lignes: ecrites });
    return ecrites;
  }

  /** Données de démonstration (`source = 'seed'`), exclues par défaut de toutes les requêtes. */
  chargerDemo(genere) {
    return {
      executions: this.ecrire("execution_events", COLONNES_EXECUTION, genere.executions),
      controles: this.ecrire("gate_events", COLONNES_GATE, genere.gates),
      quotas: this.ecrire("quota_samples", COLONNES_QUOTA, genere.quotas),
    };
  }

  purgerDemo() {
    let n = 0;
    for (const t of ["execution_events", "gate_events", "quota_samples"]) n += Number(this.db.prepare(`DELETE FROM ${t} WHERE source = 'seed'`).run().changes);
    return n;
  }

  // --- Lecture -----------------------------------------------------------------------------

  schema() {
    const valeurs = (table, col, demo) => this.db.prepare(`SELECT DISTINCT ${col} AS v FROM ${table} WHERE ${col} IS NOT NULL AND source ${demo ? "=" : "<>"} 'seed' ORDER BY 1`).all().map((r) => String(r.v));
    const compte = (table, demo) => Number(this.db.prepare(`SELECT COUNT(*) AS n FROM ${table} ${demo ? "" : "WHERE source <> 'seed'"}`).get().n);
    const decrire = (defs) => Object.entries(defs).map(([cle, d]) => ({ cle, libelle: d.libelle, unite: d.unite || null, ...(d.masquee ? { masquee: true } : {}) }));
    const filtres = (demo) => ({
      pipeline: [...new Set([...valeurs("execution_events", "pipeline_name", demo), ...valeurs("gate_events", "pipeline_name", demo)])].sort(),
      provider: valeurs("execution_events", "provider", demo),
      modele: valeurs("execution_events", "model_name", demo),
      source: valeurs("execution_events", "source", demo),
    });
    return {
      tables: Object.fromEntries(Object.entries(TABLES).map(([cle, t]) => [cle, { libelle: t.libelle, dimensions: decrire(t.dimensions), metriques: decrire(t.metriques) }])),
      periodes: Object.keys(PERIODES),
      valeurs: filtres(false),
      valeursDemo: filtres(true),
      volumes: { execution: compte("execution_events", false), gate: compte("gate_events", false), quota: compte("quota_samples", false),
        demo: Number(this.db.prepare("SELECT COUNT(*) AS n FROM execution_events WHERE source = 'seed'").get().n) },
      ingestion: this.db.prepare("SELECT source, synchro_le AS synchroLe, lignes, erreur FROM ingestion").all(),
    };
  }

  /** Une agrégation. `demande` est validée ici : toute clé inconnue est refusée. */
  requete(demande) {
    const d = validerDemande(demande);
    const t = TABLES[d.table];
    const metrique = t.metriques[d.metrique];
    const colonnes = new Set(["timestamp", ...(metrique.colonnes || [])]);
    for (const cle of [d.x, d.serie]) if (cle && t.dimensions[cle]?.colonne) colonnes.add(t.dimensions[cle].colonne);
    const conditions = [];
    const parametres = [];
    const depuis = PERIODES[d.periode] ? new Date(Date.now() - PERIODES[d.periode]).toISOString() : null;
    if (depuis) { conditions.push("timestamp >= ?"); parametres.push(depuis); }
    if (!d.demo) conditions.push("source <> 'seed'");
    else conditions.push("source = 'seed'");
    // Une ligne Claude Code ou Codex totalise une heure de session : elle compte pour les tokens,
    // pas comme une étape réussie, sinon elle gonflerait les taux et les décomptes.
    if (metrique.etapes) conditions.push("source NOT IN ('claude_code', 'codex')");
    // Un relevé de VRAM du PC n'est pas une exécution : seules les métriques qui le demandent le lisent.
    if (t.nom === "execution_events" && !metrique.echantillons) conditions.push("(step_type IS NULL OR step_type <> 'vram')");
    const filtresIgnores = [];
    for (const [cle, liste] of Object.entries(d.filtres)) {
      const colonne = t.filtres[cle];
      if (!liste.length) continue;
      if (!colonne) { filtresIgnores.push(cle); continue; }
      conditions.push(`${colonne} IN (${liste.map(() => "?").join(", ")})`);
      parametres.push(...liste);
    }
    const sql = `SELECT ${[...colonnes].join(", ")} FROM ${t.nom}${conditions.length ? ` WHERE ${conditions.join(" AND ")}` : ""}`;
    const lignes = this.db.prepare(sql).all(...parametres);

    const pas = d.x === "temps" ? pasTemps(d.periode, lignes) : null;
    const cleDe = (dim, ligne) => {
      if (!dim) return "Total";
      if (dim === "temps") return tranche(ligne.timestamp, pas);
      const def = t.dimensions[dim];
      const v = ligne[def.colonne];
      return def.libelleValeur ? def.libelleValeur(v) : v === null || v === undefined || v === "" ? "(aucun)" : String(v);
    };
    const groupes = new Map();
    for (const ligne of lignes) {
      const x = cleDe(d.x, ligne);
      const s = cleDe(d.serie, ligne);
      const cle = `${x}\u0000${s}`;
      if (!groupes.has(cle)) groupes.set(cle, { x, serie: s, lignes: [] });
      groupes.get(cle).lignes.push(ligne);
    }
    const points = [...groupes.values()]
      .map((g) => ({ x: g.x, serie: g.serie, ...agreger(metrique, g.lignes) }))
      // Les étapes sans modèle (scripts) forment un groupe « (aucun) » à zéro : du bruit.
      .filter((p) => p.valeur !== null && !(p.valeur === 0 && (p.x === "(aucun)" || p.serie === "(aucun)")));
    points.sort((a, b) => (d.x === "temps" ? a.x.localeCompare(b.x) : b.valeur - a.valeur));
    return {
      table: d.table,
      metrique: { cle: d.metrique, libelle: metrique.libelle, unite: metrique.unite || null },
      x: d.x ? { cle: d.x, libelle: d.x === "temps" ? "Temps" : t.dimensions[d.x].libelle, pas } : null,
      serie: d.serie ? { cle: d.serie, libelle: t.dimensions[d.serie].libelle } : null,
      periode: { cle: d.periode, depuis },
      filtresIgnores,
      points: points.slice(0, 2000),
      total: agreger(metrique, lignes),
    };
  }

  /** Les lignes brutes d'une table pour l'export CSV : sans démo ni montant en dollars. */
  exporter(cleTable, periode, source = null) {
    if (!Object.hasOwn(EXPORTS, cleTable)) throw new RefusRequete("table attendue : execution, gate ou quota");
    const colonnes = EXPORTS[cleTable];
    if (!Object.hasOwn(PERIODES, periode)) throw new RefusRequete(`période attendue : ${Object.keys(PERIODES).join(", ")}`);
    if (source !== null && (typeof source !== "string" || !/^[a-z_]{1,40}$/.test(source) || source === "seed")) throw new RefusRequete("source attendue : moteur, claude_code, codex, ollama…");
    const depuis = PERIODES[periode] ? new Date(Date.now() - PERIODES[periode]).toISOString() : null;
    const conditions = ["source <> 'seed'"];
    const parametres = [];
    if (depuis) { conditions.push("timestamp >= ?"); parametres.push(depuis); }
    if (source) { conditions.push("source = ?"); parametres.push(source); }
    const sql = `SELECT ${colonnes.join(", ")} FROM ${TABLES[cleTable].nom} WHERE ${conditions.join(" AND ")} ORDER BY timestamp`;
    return { colonnes, lignes: this.db.prepare(sql).all(...parametres) };
  }
}

const EXPORTS = {
  execution: COLONNES_EXECUTION.filter((c) => c !== "cout_equivalent_usd"),
  gate: COLONNES_GATE,
  quota: COLONNES_QUOTA,
};

// --- Catalogue des dimensions et métriques --------------------------------------------------

const HEURE = 3_600_000;
const JOUR = 24 * HEURE;
const PERIODES = { "24h": JOUR, "7j": 7 * JOUR, "30j": 30 * JOUR, tout: null };

const ouiNon = (oui, non) => (v) => (Number(v) === 1 ? oui : non);
const percentile = (valeurs, p) => {
  if (!valeurs.length) return null;
  const tri = [...valeurs].sort((a, b) => a - b);
  const rang = (tri.length - 1) * p;
  const bas = Math.floor(rang);
  return tri[bas] + (tri[Math.min(bas + 1, tri.length - 1)] - tri[bas]) * (rang - bas);
};
const nombres = (lignes, col) => lignes.map((l) => l[col]).filter((v) => typeof v === "number" && Number.isFinite(v));

function agreger(m, lignes) {
  const n = lignes.length;
  switch (m.agg) {
    case "count":
      return { valeur: n, n };
    case "count_if": {
      const k = lignes.filter(m.condition).length;
      return { valeur: k, n };
    }
    case "sum": {
      const v = nombres(lignes, m.colonnes[0]);
      return { valeur: v.length ? v.reduce((a, b) => a + b, 0) : n ? 0 : null, n };
    }
    case "sum_expr": {
      return { valeur: n ? lignes.reduce((a, l) => a + m.expression(l), 0) : null, n };
    }
    case "avg": {
      const v = nombres(lignes, m.colonnes[0]);
      return { valeur: v.length ? v.reduce((a, b) => a + b, 0) / v.length : null, n: v.length };
    }
    case "max": {
      const v = nombres(lignes, m.colonnes[0]);
      return { valeur: v.length ? Math.max(...v) : null, n: v.length };
    }
    case "p50":
    case "p95": {
      const v = nombres(lignes, m.colonnes[0]);
      return { valeur: percentile(v, m.agg === "p50" ? 0.5 : 0.95), n: v.length };
    }
    case "rate": {
      const base = m.base ? lignes.filter(m.base) : lignes;
      return { valeur: base.length ? (base.filter(m.condition).length / base.length) * 100 : null, n: base.length };
    }
    default:
      return { valeur: null, n };
  }
}

const estLLM = (l) => !!l.provider;
const TABLES = {
  execution: {
    nom: "execution_events",
    libelle: "Exécutions (étapes, appels de modèle)",
    filtres: { pipeline: "pipeline_name", provider: "provider", modele: "model_name", projet: "project_id" },
    dimensions: {
      temps: { libelle: "Temps" },
      pipeline: { libelle: "Pipeline", colonne: "pipeline_name" },
      projet: { libelle: "Projet", colonne: "project_id" },
      provider: { libelle: "Fournisseur", colonne: "provider" },
      modele: { libelle: "Modèle", colonne: "model_name" },
      role: { libelle: "Rôle d'agent", colonne: "agent_role" },
      type: { libelle: "Type d'étape", colonne: "step_type" },
      statut: { libelle: "Statut", colonne: "status" },
      local: { libelle: "Local ou cloud", colonne: "is_local", libelleValeur: ouiNon("local", "cloud") },
      machine: { libelle: "Machine", colonne: "machine_id" },
      erreur: { libelle: "Catégorie d'erreur", colonne: "error_category" },
      source: { libelle: "Source", colonne: "source" },
    },
    metriques: {
      executions: { libelle: "Exécutions", unite: "exécutions", agg: "count", etapes: true },
      tokens_total: { libelle: "Tokens (entrée + sortie)", unite: "tokens", agg: "sum_expr", colonnes: ["tokens_in", "tokens_out"], expression: (l) => (l.tokens_in || 0) + (l.tokens_out || 0) },
      tokens_in: { libelle: "Tokens d'entrée", unite: "tokens", agg: "sum", colonnes: ["tokens_in"] },
      tokens_out: { libelle: "Tokens de sortie", unite: "tokens", agg: "sum", colonnes: ["tokens_out"] },
      tokens_cache_read: { libelle: "Tokens lus en cache", unite: "tokens", agg: "sum", colonnes: ["tokens_cache_read"] },
      taux_succes: { libelle: "Taux de succès", unite: "%", agg: "rate", colonnes: ["status"], condition: (l) => l.status === "success", etapes: true },
      succes_premier_coup: { libelle: "Succès au premier coup", unite: "%", agg: "rate", colonnes: ["status", "attempt", "loop_index"], condition: (l) => l.status === "success" && l.attempt === 1 && l.loop_index === 0, etapes: true },
      erreurs: { libelle: "Erreurs d'exécution", unite: "étapes", agg: "count_if", colonnes: ["status"], condition: (l) => l.status === "tool_error" || l.status === "timeout", etapes: true },
      quota_atteint: { libelle: "Arrêts sur quota", unite: "étapes", agg: "count_if", colonnes: ["status"], condition: (l) => l.status === "quota", etapes: true },
      part_locale: { libelle: "Part des appels en local", unite: "%", agg: "rate", colonnes: ["provider", "is_local"], base: estLLM, condition: (l) => l.is_local === 1, etapes: true },
      duree_p50: { libelle: "Durée P50", unite: "ms", agg: "p50", colonnes: ["duration_ms"], etapes: true },
      duree_p95: { libelle: "Durée P95", unite: "ms", agg: "p95", colonnes: ["duration_ms"], etapes: true },
      tok_s_p50: { libelle: "Vitesse P50", unite: "tok/s", agg: "p50", colonnes: ["tokens_per_sec"] },
      ttft_p50: { libelle: "TTFT P50", unite: "ms", agg: "p50", colonnes: ["ttft_ms"] },
      ttft_p95: { libelle: "TTFT P95", unite: "ms", agg: "p95", colonnes: ["ttft_ms"] },
      vram_max: { libelle: "VRAM maximale", unite: "Mo", agg: "max", colonnes: ["vram_mb"], echantillons: true },
      // Calculé par le moteur, sans dépense réelle : tout tourne sur les abonnements. Aucun
      // preset ne l'affiche ; il reste interrogeable.
      cout_equivalent: { libelle: "Coût équivalent API", unite: "USD éq.", agg: "sum", colonnes: ["cout_equivalent_usd"], masquee: true },
    },
  },
  gate: {
    nom: "gate_events",
    libelle: "Contrôles (gates, scripts, revues, commandes)",
    filtres: { pipeline: "pipeline_name", projet: "project_id" },
    dimensions: {
      temps: { libelle: "Temps" },
      gate: { libelle: "Contrôle", colonne: "tool_or_gate_name" },
      type: { libelle: "Type de contrôle", colonne: "gate_kind" },
      pipeline: { libelle: "Pipeline", colonne: "pipeline_name" },
      projet: { libelle: "Projet", colonne: "project_id" },
      resultat: { libelle: "Résultat", colonne: "passed", libelleValeur: ouiNon("passé", "rejeté") },
      source: { libelle: "Source", colonne: "source" },
    },
    metriques: {
      controles: { libelle: "Contrôles", unite: "contrôles", agg: "count" },
      taux_passage: { libelle: "Taux de passage", unite: "%", agg: "rate", colonnes: ["passed"], condition: (l) => l.passed === 1 },
      taux_rejet: { libelle: "Taux de rejet", unite: "%", agg: "rate", colonnes: ["passed"], condition: (l) => l.passed !== 1 },
      rejets: { libelle: "Rejets", unite: "contrôles", agg: "count_if", colonnes: ["passed"], condition: (l) => l.passed !== 1 },
      retries_moy: { libelle: "Reprises moyennes", unite: "reprises", agg: "avg", colonnes: ["retry_count"] },
      duree_p95: { libelle: "Durée P95", unite: "ms", agg: "p95", colonnes: ["duration_ms"] },
    },
  },
  quota: {
    nom: "quota_samples",
    libelle: "Quota (fenêtres d'abonnement)",
    filtres: {},
    dimensions: {
      temps: { libelle: "Temps" },
      runtime: { libelle: "Runtime", colonne: "runtime" },
      fenetre: { libelle: "Fenêtre", colonne: "fenetre" },
    },
    metriques: {
      utilisation_max: { libelle: "Utilisation maximale", unite: "%", agg: "max", colonnes: ["utilisation"] },
      utilisation_moy: { libelle: "Utilisation moyenne", unite: "%", agg: "avg", colonnes: ["utilisation"] },
    },
  },
};

class RefusRequete extends Error {}

function liste(v, champ) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > 50 || v.some((x) => typeof x !== "string" || x.length > 200)) throw new RefusRequete(`filtre ${champ} invalide`);
  return v;
}

function validerDemande(brut) {
  if (!brut || typeof brut !== "object") throw new RefusRequete("demande absente");
  const propre = (obj, cle) => typeof cle === "string" && Object.hasOwn(obj, cle);
  const table = brut.table || "execution";
  if (!propre(TABLES, table)) throw new RefusRequete(`table inconnue : ${String(table).slice(0, 40)}`);
  const t = TABLES[table];
  if (!propre(t.metriques, brut.metrique)) throw new RefusRequete(`métrique inconnue pour ${table} : ${String(brut.metrique).slice(0, 40)}`);
  for (const champ of ["x", "serie"]) {
    if (brut[champ] !== undefined && brut[champ] !== null && !propre(t.dimensions, brut[champ])) throw new RefusRequete(`dimension inconnue : ${String(brut[champ]).slice(0, 40)}`);
  }
  if (brut.serie === "temps") throw new RefusRequete("le temps ne peut servir que d'axe X");
  const periode = brut.periode || "7j";
  if (!propre(PERIODES, periode)) throw new RefusRequete(`période inconnue : ${String(periode).slice(0, 10)}`);
  const f = brut.filtres || {};
  const filtres = {};
  for (const cle of Object.keys(f)) {
    if (!["pipeline", "provider", "modele", "projet"].includes(cle)) throw new RefusRequete(`filtre inconnu : ${cle.slice(0, 20)}`);
    filtres[cle] = liste(f[cle], cle);
  }
  return { table, metrique: brut.metrique, x: brut.x || null, serie: brut.serie || null, periode, filtres, demo: brut.demo === true };
}

function pasTemps(periode, lignes) {
  if (periode === "24h") return "heure";
  if (periode !== "tout") return "jour";
  const t = lignes.map((l) => Date.parse(l.timestamp)).filter(Number.isFinite);
  return t.length && Math.max(...t) - Math.min(...t) > 120 * JOUR ? "semaine" : "jour";
}

function tranche(iso, pas) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "(date invalide)";
  if (pas === "heure") return `${d.toISOString().slice(0, 13)}:00Z`;
  if (pas === "semaine") {
    const lundi = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7)));
    return lundi.toISOString().slice(0, 10);
  }
  return d.toISOString().slice(0, 10);
}

module.exports = { Telemetrie, RefusRequete, TABLES, PERIODES, statutExecution, validerDemande };
