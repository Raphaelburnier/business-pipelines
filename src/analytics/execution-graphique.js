// Processus fils de demande-graphique.js : il exécute une requête déjà validée. Le cockpit peut le
// tuer sans être bloqué, parce que node:sqlite (Node 22) n'offre ni interruption, ni autoriseur,
// ni gestionnaire de progression. Entrée JSON sur stdin { fichier, sql, max }, sortie JSON sur
// stdout { lignes } ou { erreur }.
const { DatabaseSync } = require("node:sqlite");

const TABLES = ["execution_events", "gate_events", "quota_samples"];
// Colonnes que la page ne montre jamais : les vues TEMP ci-dessous les omettent, donc ni `*` ni un
// alias ne peuvent les atteindre. Les lignes de démonstration (`source = 'seed'`) en sont exclues
// aussi : le prompt le demande au modèle, mais le 14B l'oublie parfois.
const MASQUEES = new Set(["cout_equivalent_usd"]);

function executer({ fichier, sql, max }) {
  const db = new DatabaseSync(fichier, { readOnly: true, timeout: 5000 });
  try {
    db.exec("PRAGMA hard_heap_limit = 134217728");
    for (const table of TABLES) {
      const colonnes = db.prepare("SELECT name FROM pragma_table_info(?, 'main')").all(table).map((r) => r.name).filter((n) => !MASQUEES.has(n));
      if (!colonnes.length) continue;
      // Une vue TEMP du même nom masque la table de `main` pour tout nom non qualifié ; le
      // contrôle de texte refuse `main.` et les identifiants entre guillemets.
      const sansDemo = colonnes.includes("source") ? " WHERE source <> 'seed'" : "";
      db.exec(`CREATE TEMP VIEW ${table} AS SELECT ${colonnes.join(", ")} FROM main.${table}${sansDemo}`);
    }
    return { lignes: db.prepare(`SELECT * FROM (${sql}) LIMIT ${Number(max)}`).all().map((l) => ({ ...l })) };
  } finally {
    db.close();
  }
}

let entree = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (morceau) => { entree += morceau; });
process.stdin.on("end", () => {
  let sortie;
  try {
    sortie = executer(JSON.parse(entree));
  } catch (err) {
    sortie = { erreur: String(err?.message ?? err) };
  }
  process.stdout.write(JSON.stringify(sortie));
});
