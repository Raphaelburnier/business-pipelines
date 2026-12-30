// Une PR sensible pourrait-elle être fusionnée sans clic ? docs/SPEC-livraison-automatique.md,
// section 7, phase 1 : la réponse est calculée et affichée, rien n'est fusionné. Ce module ne
// fait que des lectures sur GitHub et n'appelle jamais la fusion.
const { pages } = require("./github-merge-gates");
const { raisonDeNePasFusionner } = require("./pull-requests");
const { departsDuJour, inscrire } = require("./observation");

const REGLES = require("../deploy/fusion-sensible.json");

// Écrit ici et non dans le JSON : la configuration peut durcir la règle, jamais l'assouplir.
const TOUJOURS_HUMAIN = [
  /(^|\/)\.github\//, /(^|\/)deploy(ment)?\//, /(^|\/)(terraform|infra|infrastructure)\//, /\.tf(vars)?$/,
  /(^|\/)[^/]*Dockerfile[^/]*$/, /(^|\/)(docker-)?compose[^/]*\.ya?ml$/, /(^|\/)\.dockerignore$/, /(^|\/)vercel\.json$/,
  /(^|\/)(livrer|livreur|publieur|livraison|livraisons)\b[^/]*$/, /-livraisons?\b[^/]*$/, /(^|\/)[^/]*deplo[iy][^/]*$/,
  /(^|\/)(github-merge-gates|pull-requests|api-pull-requests|fusion-sensible|agent-gated-merge|observation)\b[^/]*$/,
  /(^|\/)(acces|tailnet|routes-approbations|signature-commandes|commandes|commande-runner)\b[^/]*$/,
  // Le serveur du cockpit applique les contrôles d'accès et portera l'arrêt d'urgence (phase 2).
  /(^|\/)bin\/cockpit\.js$/,
  /secret|credential|token/, /(^|\/)[^/]*\.env(\.|$)/, /\.(pem|key|crt|p12|pfx|cer|sql)$/, /(^|\/)(migrations?|specs)\//,
  /(^|\/)(AGENTS|CLAUDE)(\.local)?\.md$/, /(^|\/)(CODEOWNERS|copilot-instructions\.md|\.mcp\.json|\.gitattributes|\.npmrc)$/,
  /(^|\/)(\.claude|agents|skills)\//, /(^|\/)(agent-runner|codex-runner|workers?|maitre)[^/]*\.js$/,
  /\/package\.json$/, /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml)$/,
].map((m) => new RegExp(m.source, "i"));

const SCHEMA = /\b(CREATE|ALTER|DROP)\s+TABLE\b|\buser_version\b/i;
const AFFAIBLI = /\.(skip|only|todo)\b|\bskipIf\b|continue-on-error|\|\|\s*true\b/;
// npm lance ces scripts sans qu'on les appelle (installation, publication, autour d'un autre script).
const SCRIPT_AUTOMATIQUE = /^(pre|post)|^(install|uninstall|prepare|publish|pack|version|dependencies|test|start|stop|restart)$/i;
const TEST = /(^|\/)tests?\/|\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)test_[^/]*\.py$|_test\.py$/;
const BRANCHES = /^(codex|claude|agent|automation)\//;
const FICHIERS_MAX = 10;
const LIGNES_MAX = 400;
const OPPOSITION_MS = 30 * 60_000;
const PAR_JOUR = 2;
const RESERVES = ["revue de sécurité séparée, à créer en phase 3", "verdict lu dans l'artefact du workflow", "PR sensible précédente déjà en production"];

const regleDe = (depot, regles = REGLES) => Object.entries(regles.depots).find(([d]) => d.toLowerCase() === depot.toLowerCase())?.[1] || null;

/** `ordinaire`, `admissible` ou `humain`, avec les fichiers qui décident. */
function classer({ depot, sensibles, regles = REGLES }) {
  if (!sensibles.length) return { classe: "ordinaire", humains: [] };
  const regle = regleDe(depot, regles);
  const admis = (regle?.admissibles || []).map((m) => new RegExp(m));
  const humains = sensibles.filter((f) => TOUJOURS_HUMAIN.some((m) => m.test(f)) || !admis.some((m) => m.test(f)));
  return { classe: humains.length ? "humain" : "admissible", humains };
}

/** Vrai si le package.json n'a fait que gagner des entrées de `scripts` que npm ne lance pas seul. */
function scriptsAjoutesSeulement(avant, apres) {
  const { scripts: a = {}, ...resteA } = avant;
  const { scripts: b = {}, ...resteB } = apres;
  return JSON.stringify(resteA) === JSON.stringify(resteB) && Object.entries(a).every(([nom, valeur]) => b[nom] === valeur)
    && Object.keys(b).every((nom) => Object.hasOwn(a, nom) || !SCRIPT_AUTOMATIQUE.test(nom));
}

/** Les manques que montrent les fichiers de la PR. Un patch absent vaut manque. */
function motifsFichiers(fichiers) {
  const motifs = [];
  const chemins = fichiers.flatMap((f) => [f.filename, f.previous_filename].filter(Boolean));
  const interdits = chemins.filter((c) => TOUJOURS_HUMAIN.some((m) => m.test(c)));
  if (interdits.length) motifs.push(`réservé à Raphaël : ${interdits.slice(0, 5).join(", ")}`);
  if (fichiers.some((f) => typeof f.patch !== "string" && f.changes !== 0)) motifs.push("diff incomplet sur GitHub");
  const retires = fichiers.filter((f) => ["removed", "renamed"].includes(f.status) && TEST.test(f.previous_filename || f.filename));
  if (retires.length) motifs.push(`test supprimé ou renommé : ${retires[0].previous_filename || retires[0].filename}`);
  const lignes = fichiers.flatMap((f) => String(f.patch || "").split("\n").filter((l) => /^[+-]/.test(l)));
  if (lignes.some((l) => SCHEMA.test(l))) motifs.push("schéma de base modifié");
  if (lignes.some((l) => l.startsWith("+") && AFFAIBLI.test(l))) motifs.push("test ou contrôle affaibli");
  const total = fichiers.reduce((n, f) => n + (f.changes || 0), 0);
  if (fichiers.length > FICHIERS_MAX || total > LIGNES_MAX) motifs.push(`trop grande : ${fichiers.length} fichiers, ${total} lignes`);
  return motifs;
}

/** Le verdict publié pour la tête exacte. Bon pour observer ; agir demandera l'artefact. */
async function verdictPublie({ api, depot, numero, sha }) {
  const marque = new RegExp(`^<!-- github-review:v1:${sha}:[0-9a-f]{40}:(\\d+):(\\d+) -->`);
  const publies = [
    ...(await pages({ api, chemin: `/repos/${depot}/issues/${numero}/comments` })),
    ...(await pages({ api, chemin: `/repos/${depot}/pulls/${numero}/reviews` })),
  ].flatMap((c) => {
    const m = c.user?.login === "github-actions[bot]" && marque.exec(c.body || "");
    return m ? [{ rang: [Number(m[1]), Number(m[2])], verdict: /\*\*Verdict : ([^*]+)\*\*/.exec(c.body)?.[1].trim() || null }] : [];
  });
  return publies.sort((a, b) => b.rang[0] - a.rang[0] || b.rang[1] - a.rang[1])[0]?.verdict || null;
}

async function lirePackage({ api, depot, sha }) {
  const lu = await api("GET", `/repos/${depot}/contents/package.json?ref=${sha}`);
  return JSON.parse(Buffer.from(String(lu.content), "base64").toString("utf-8"));
}

/** Les conditions de la section 7.2 lisibles aujourd'hui, chaque manque nommé. */
async function motifsPR({ api, depot, parDefaut, pr, regles = REGLES }) {
  const motifs = [];
  const raison = raisonDeNePasFusionner(pr);
  if (raison) motifs.push(raison);
  if (!BRANCHES.test(pr.branche)) motifs.push("branche hors des préfixes d'agents");
  // Un brouillon ou une CI rouge ne vaut pas les lectures suivantes à chaque passage.
  if (motifs.length) return motifs;
  const branche = await api("GET", `/repos/${depot}/branches/${encodeURIComponent(parDefaut)}`);
  if (branche?.protected !== true) motifs.push("branche principale non protégée");
  const { runId, tentative } = pr.ci.preuve;
  const jobs = await pages({ api, chemin: `/repos/${depot}/actions/runs/${runId}/attempts/${tentative}/jobs`, cle: "jobs", limite: 1000 });
  const manquants = regleDe(depot, regles).jobs.filter((nom) => !jobs.some((j) => j.name === nom && j.head_sha === pr.sha && j.conclusion === "success"));
  if (manquants.length) motifs.push(`job de CI absent ou non réussi : ${manquants.join(", ")}`);
  const fichiers = await pages({ api, chemin: `/repos/${depot}/pulls/${pr.numero}/files` });
  if (fichiers.length !== pr.fichiers) motifs.push("liste des fichiers modifiés incomplète");
  motifs.push(...motifsFichiers(fichiers));
  if (fichiers.some((f) => f.filename === "package.json")) {
    const [avant, apres] = await Promise.all([pr.baseSha, pr.sha].map((sha) => lirePackage({ api, depot, sha })));
    if (!scriptsAjoutesSeulement(avant, apres)) motifs.push("package.json : autre chose que des scripts ajoutés, ou script lancé seul par npm");
  }
  const verdict = await verdictPublie({ api, depot, numero: pr.numero, sha: pr.sha });
  if (verdict !== "APPROUVÉ") motifs.push(`revue ${verdict ? verdict.toLowerCase() : "absente"} sur cette tête`);
  const detail = await api("GET", `/repos/${depot}/pulls/${pr.numero}`);
  if (detail.head?.sha !== pr.sha) motifs.push("la PR a bougé pendant la lecture");
  if (!Array.isArray(detail.labels) || detail.labels.some((l) => String(l.name).toLowerCase() === "bloquer")) motifs.push("opposition : étiquette bloquer");
  return motifs;
}

/**
 * Un passage d'observation sur les PR sensibles ouvertes. Une lecture en échec vaut refus.
 * @param {{ api: Function, instantane: any, precedent: any, maintenant?: Date, regles?: any }} entree
 */
async function observer({ api, instantane, precedent, maintenant = new Date(), regles = REGLES }) {
  let journal = precedent?.journal || [];
  const decisions = [];
  for (const d of instantane.depots || []) {
    for (const pr of d.ouvertes || []) {
      if (!pr.sensibles?.length) continue;
      const cle = `${d.depot}#${pr.numero}@${pr.sha}`;
      const { classe, humains } = classer({ depot: d.depot, sensibles: pr.sensibles, regles });
      let motifs;
      if (classe === "humain") motifs = [`clic exigé : ${humains.slice(0, 5).join(", ")}${humains.length > 5 ? ` et ${humains.length - 5} autre(s)` : ""}`];
      else {
        try {
          motifs = await motifsPR({ api, depot: d.depot, parDefaut: d.parDefaut, pr, regles });
        } catch (err) {
          motifs = [`preuves illisibles : ${String(err.message).split("\n")[0]}`];
        }
      }
      const vue = journal.find((e) => e.cle === cle);
      const preteLe = motifs.length ? null : vue?.preteLe || maintenant.toISOString();
      if (preteLe && maintenant - Date.parse(preteLe) < OPPOSITION_MS) motifs.push("30 minutes d'opposition en cours");
      if (departsDuJour(journal, maintenant, cle) >= PAR_JOUR) motifs.push("deux fusions sensibles déjà comptées aujourd'hui");
      const entree = { cle, titre: `${d.depot.split("/")[1]}#${pr.numero} ${pr.titre}`, url: pr.url, classe, part: !motifs.length, motifs, preteLe, reserves: classe === "admissible" ? RESERVES : [] };
      journal = inscrire(journal, entree, maintenant);
      decisions.push(entree);
    }
  }
  return { version: 1, calculeeLe: maintenant.toISOString(), decisions, journal };
}

module.exports = { TOUJOURS_HUMAIN, classer, scriptsAjoutesSeulement, motifsFichiers, verdictPublie, motifsPR, observer };
