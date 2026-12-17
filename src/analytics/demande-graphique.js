// Question en langage naturel vers graphique (lot 22.3, spécification validée le 2026-12-17).
//
// Le PC génère la configuration avec Ollama ; le NAS ne lui fait pas confiance. Le SQL rendu
// par le modèle passe ces barrières avant de toucher une ligne :
//   1. un contrôle de texte : une seule instruction SELECT ou WITH, sans commentaire, sans mot
//      qui écrit, attache une base ou lit le catalogue, sans préfixe de schéma ni guillemets,
//      sur les trois tables de mesures ;
//   2. un processus fils (execution-graphique.js), tué après 5 s : node:sqlite est synchrone et
//      ne sait pas interrompre une requête, qui bloquerait sinon tout le cockpit ;
//   3. dans ce fils, une connexion en lecture seule sur telemetry.db, une mémoire SQLite bornée,
//      et des vues TEMP qui masquent les tables sans la colonne en USD ;
//   4. un enrobage `SELECT * FROM (…) LIMIT 500`, qui borne le volume rendu à la page.
// Le contrôle de texte est volontairement trop strict : un mot interdit dans une chaîne
// refuse la requête. Un refus affiche la raison et le SQL ; rien ne se rejoue tout seul.
const { spawn } = require("node:child_process");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

class RefusGraphique extends Error {}

const TABLES = ["execution_events", "gate_events", "quota_samples"];
const GRAPHIQUES = ["kpi", "barres", "ligne", "tableau"];
const MAX_LIGNES = 500;
const MAX_SQL = 4000;
const DELAI_MS = 5000;
const MAX_SORTIE = 8 * 1024 * 1024;
const FILS = path.join(__dirname, "execution-graphique.js");
const INTERDITS = /\b(pragma|attach|detach|insert|update|delete|replace|upsert|create|drop|alter|vacuum|reindex|analyze|savepoint|release|begin|commit|rollback|load_extension|readfile|writefile|ingestion|cout_equivalent_usd|sqlite_\w*)\b/i;

const DESCRIPTION = `Base SQLite. Les horodatages sont des textes ISO en UTC, par exemple 2026-12-17T12:00:00.000Z.
Table execution_events : une ligne par étape d'un run du moteur, par tranche horaire de session Claude Code ou Codex, ou par appel Ollama.
  source (moteur, claude_code, codex, ollama, seed), timestamp, run_id, pipeline_name, project_id, machine_id,
  step_type (étape du moteur, session, appel, vram), agent_role, provider (anthropic, openai, ollama, local_lmstudio, local_pytorch),
  model_name, is_local (0 ou 1), tokens_in, tokens_out, tokens_cache_read, ttft_ms, duration_ms, tokens_per_sec, vram_mb,
  attempt, loop_index, status (success, tool_error, timeout, quota, cancelled, echantillon), error_category.
Table gate_events : une ligne par contrôle (script, revue, vérification).
  source, timestamp, run_id, pipeline_name, project_id, tool_or_gate_name, gate_kind, passed (0 ou 1), retry_count, duration_ms.
Table quota_samples : relevés du quota des abonnements.
  source, timestamp, runtime (claude, codex), fenetre, utilisation (pourcentage de 0 à 100).`;

const CONSIGNES = `Règles du SQL :
- une seule instruction SELECT (ou WITH … SELECT), dialecte SQLite, sans point-virgule ni commentaire ;
- uniquement les tables execution_events, gate_events et quota_samples ;
- toujours exclure les données de démo : source <> 'seed' ; n'exclure aucune autre source, sauf si la question en vise une ;
- nommer les colonnes rendues avec des alias exacts : AS x (catégorie ou date), AS y (valeur numérique), et AS serie seulement si la question demande un détail par catégorie ; pour chartType "kpi", une seule ligne avec y ;
- pour grouper par jour : substr(timestamp, 1, 10) ; par heure : substr(timestamp, 1, 13) ;
- pour les 7 derniers jours : timestamp >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-7 days') ;
- les lignes step_type = 'vram' sont des relevés, pas des exécutions : les exclure sauf pour la VRAM ;
- 500 lignes au plus.
chartType : "kpi" (un nombre), "barres" (catégories), "ligne" (évolution dans le temps) ou "tableau".
unit : la chose comptée (tokens, ms, %, exécutions), jamais un multiplicateur comme M ou millions ; la page abrège elle-même.`;

/** Le texte remis au modèle : le schéma, les valeurs connues et les règles. Jamais de ligne brute. */
function contexte(fichier) {
  const db = new DatabaseSync(fichier, { readOnly: true, timeout: 5000 });
  try {
    const valeurs = (table, colonne) => db.prepare(`SELECT DISTINCT ${colonne} AS v FROM ${table} WHERE ${colonne} IS NOT NULL AND source <> 'seed' ORDER BY 1 LIMIT 30`).all().map((r) => String(r.v));
    const connues = [
      ["execution_events.source", valeurs("execution_events", "source")],
      ["execution_events.provider", valeurs("execution_events", "provider")],
      ["execution_events.model_name", valeurs("execution_events", "model_name")],
      ["execution_events.project_id", valeurs("execution_events", "project_id")],
      ["execution_events.pipeline_name", valeurs("execution_events", "pipeline_name")],
      ["gate_events.tool_or_gate_name", valeurs("gate_events", "tool_or_gate_name")],
      ["quota_samples.fenetre", valeurs("quota_samples", "fenetre")],
    ].filter(([, v]) => v.length).map(([c, v]) => `  ${c} : ${v.join(", ")}`).join("\n");
    return `${DESCRIPTION}\nValeurs présentes :\n${connues || "  (aucune mesure pour l'instant)"}\n${CONSIGNES}`;
  } finally {
    db.close();
  }
}

const texte = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Vrai si une virgule se trouve au niveau racine d'une clause FROM (jointure implicite). */
function virguleDansFrom(sql) {
  const re = /\bfrom\b/gi;
  let m;
  while ((m = re.exec(sql))) {
    let profondeur = 0;
    const reste = sql.slice(m.index + 4);
    for (let i = 0; i < reste.length; i++) {
      const c = reste[i];
      if (c === "(") profondeur++;
      else if (c === ")") { if (profondeur === 0) break; profondeur--; }
      else if (profondeur === 0 && c === ",") return true;
      else if (profondeur === 0 && /\W/.test(reste[i - 1] ?? " ") && /^(?:where|group|order|limit|having|union|except|intersect)\b/i.test(reste.slice(i))) break;
    }
  }
  return false;
}

/** Contrôle du SQL. Rend la requête nettoyée ou lève RefusGraphique avec la raison. */
function validerSql(brut) {
  if (typeof brut !== "string" || !brut.trim()) throw new RefusGraphique("le modèle n'a pas rendu de SQL");
  const sql = brut.trim().replace(/;+\s*$/, "");
  if (sql.length > MAX_SQL) throw new RefusGraphique(`SQL de plus de ${MAX_SQL} caractères`);
  if (sql.includes(";")) throw new RefusGraphique("une seule instruction est acceptée");
  if (/--|\/\*/.test(sql)) throw new RefusGraphique("les commentaires SQL sont refusés");
  if (!/^(select|with)\b/i.test(sql)) throw new RefusGraphique("seules les requêtes SELECT ou WITH sont acceptées");
  const interdit = sql.match(INTERDITS);
  if (interdit) throw new RefusGraphique(`mot refusé : ${interdit[1]}`);
  // Un préfixe de schéma (`main.`) ou un identifiant entre guillemets contournerait les vues TEMP
  // qui masquent la colonne en USD ; une jointure par virgule échapperait à la liste des tables.
  if (/\b(?:main|temp|temporary)\s*\./i.test(sql)) throw new RefusGraphique("les préfixes de schéma sont refusés");
  if (/["`\[]/.test(sql)) throw new RefusGraphique("les identifiants entre guillemets sont refusés");
  if (virguleDansFrom(sql)) throw new RefusGraphique("les jointures par virgule sont refusées");
  // Aucun graphique n'en a besoin, et une récursion n'aboutirait qu'à l'arrêt après 5 s.
  if (/\brecursive\b/i.test(sql)) throw new RefusGraphique("WITH RECURSIVE est refusé");
  const ctes = new Set([...sql.matchAll(/(?:\bwith\s+(?:recursive\s+)?|,\s*)([A-Za-z_]\w*)\s*(?:\([^)]*\)\s*)?as\s*\(/gi)].map((m) => m[1].toLowerCase()));
  for (const m of sql.matchAll(/\b(?:from|join)\s+([A-Za-z_][\w.]*)/gi)) {
    const nom = m[1].toLowerCase();
    if (!TABLES.includes(nom) && !ctes.has(nom)) throw new RefusGraphique(`table non autorisée : ${m[1]}`);
  }
  return sql;
}

/** Contrôle de la configuration rendue par le PC. */
function validerConfig(brut) {
  if (!brut || typeof brut !== "object" || Array.isArray(brut)) throw new RefusGraphique("configuration absente ou illisible");
  const chartType = GRAPHIQUES.includes(brut.chartType) ? brut.chartType : "tableau";
  return {
    sql: validerSql(brut.sql),
    chartType,
    title: texte(brut.title, 120) || "Graphique",
    xLabel: texte(brut.xLabel, 60),
    yLabel: texte(brut.yLabel, 60),
    unit: texte(brut.unit, 20) || null,
  };
}

/** Exécute une configuration validée dans un processus fils tué après 5 s ; 500 lignes au plus. */
function executer(fichier, config, { delaiMs = DELAI_MS } = {}) {
  const sql = validerSql(config.sql);
  return new Promise((resolve, reject) => {
    const fils = spawn(process.execPath, ["--no-warnings", FILS], { stdio: ["pipe", "pipe", "ignore"] });
    const morceaux = [];
    let taille = 0;
    let arret = null;
    const tuer = (raison) => {
      if (arret) return;
      arret = raison;
      fils.kill("SIGKILL");
    };
    const minuteur = setTimeout(() => tuer(`requête arrêtée après ${delaiMs / 1000} s : trop longue`), delaiMs);
    fils.stdout.on("data", (b) => {
      taille += b.length;
      if (taille > MAX_SORTIE) tuer("résultat trop volumineux");
      else morceaux.push(b);
    });
    fils.stdin.on("error", () => {});
    fils.on("error", (err) => { clearTimeout(minuteur); reject(err); });
    fils.on("close", (code) => {
      clearTimeout(minuteur);
      if (arret) return reject(new RefusGraphique(arret));
      let sortie;
      try {
        sortie = JSON.parse(Buffer.concat(morceaux).toString("utf8"));
      } catch {
        return reject(new Error(`exécution du graphique : processus terminé en code ${code}`));
      }
      if (sortie.erreur) return reject(new RefusGraphique(`SQLite a refusé la requête : ${String(sortie.erreur).slice(0, 200)}`));
      const lignes = Array.isArray(sortie.lignes) ? sortie.lignes : [];
      // Les colonnes sans alias x et y se lisent par position dans la page.
      resolve({ colonnes: lignes.length ? Object.keys(lignes[0]) : [], lignes, tronque: lignes.length === MAX_LIGNES });
    });
    fils.stdin.end(JSON.stringify({ fichier, sql, max: MAX_LIGNES }));
  });
}

module.exports = { RefusGraphique, contexte, validerSql, validerConfig, executer, TABLES, MAX_LIGNES };
