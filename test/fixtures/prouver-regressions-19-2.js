// Preuve manuelle de 19.2 : mutations dans une copie temporaire, jamais dans le dépôt.
// Les journaux restent dans le dossier demandé pour survivre à une interruption.
// Préparer les dépendances et le build, puis depuis un checkout propre :
// node test/fixtures/prouver-regressions-19-2.js <dossier-de-preuves-vide>
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { execFileSync, spawnSync } = require('node:child_process');

const racine = path.resolve(__dirname, '../..');
assert.equal(process.argv.length, 3, 'Usage : node test/fixtures/prouver-regressions-19-2.js <dossier-de-preuves-vide>');
const sortie = path.resolve(process.argv[2]);
fs.mkdirSync(sortie, { recursive: true });
assert.equal(fs.readdirSync(sortie).length, 0, 'Conserver les preuves précédentes ; choisir un nouveau dossier vide.');
const git = (...args) => execFileSync('git', args, { cwd: racine, encoding: 'utf8' }).trim();
assert.equal(git('status', '--porcelain', '--untracked-files=no'), '', 'Commiter les changements suivis avant la preuve.');
assert.ok(fs.existsSync(path.join(racine, 'web/dist/index.html')), 'Construire le front avant la preuve.');
const copie = fs.mkdtempSync(path.join(os.tmpdir(), 'regressions-19-2-'));
const front = ['npm', '--prefix', 'web', 'test', '--', 'src/avenir/AVenir.test.ts'];
const routes = ['node', 'test/cockpit-routes.test.js', '--front-construit'];
const revue = ['node', '--test', 'test/github-review.test.js'];
const preuve = { commit: git('rev-parse', 'HEAD'), empreintes: {}, validations: [], mutations: [] };
const empreinte = fichier => createHash('sha256').update(fs.readFileSync(fichier)).digest('hex');
const fichiers = ['web/src/avenir/AVenir.test.ts', 'test/cockpit-routes.test.js', 'test/github-review.test.js',
  'web/src/avenir/AVenir.tsx', 'web/src/avenir/feuille.ts', 'bin/cockpit.js', '.github/scripts/review-verdict.cjs'];
const enregistrer = () => fs.writeFileSync(path.join(sortie, 'preuves.json'), JSON.stringify(preuve, null, 2) + '\n');

function executer(nom, commande, succes, motif) {
  const r = spawnSync(commande[0], commande.slice(1), { cwd: copie, encoding: 'utf8', timeout: 180000, maxBuffer: 10_000_000 });
  const journal = (r.stdout || '') + (r.stderr || '');
  fs.writeFileSync(path.join(sortie, `${nom}.log`), journal);
  assert.ifError(r.error);
  assert.equal(r.status === 0, succes, `${nom} : code ${r.status}, voir son journal`);
  assert.ok(journal.includes(motif), `${nom} : assertion attendue absente (${motif})`);
  if (!succes) {
    const texte = journal.replace(/\x1b\[[0-9;]*m/g, '');
    const echappe = motif.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const echec = commande === revue ? new RegExp(`^not ok \\d+ - .*${echappe}`, 'm')
      : commande === front ? new RegExp(`^\\s*FAIL .*${echappe}`, 'm')
      : motif === 'Front construit requis' ? /AssertionError/
      : new RegExp(`^\\s*✘ les routes de lecture .*\\n\\s*${echappe}`, 'm');
    assert.match(texte, echec, `${nom} : le test attendu doit être rouge, pas seulement présent dans le journal`);
    for (const erreur of ['Cannot find module', 'ERR_MODULE_NOT_FOUND', 'Transform failed', 'SyntaxError:']) {
      assert.ok(!journal.includes(erreur), `${nom} : échec technique (${erreur}), pas une preuve métier`);
    }
  }
  return { commande, code: r.status, motif };
}

function muter(nom, fichier, changements, commande, motif) {
  const cible = path.join(copie, fichier);
  assert.ok(!fs.lstatSync(cible).isSymbolicLink(), `${fichier} doit être une copie indépendante`);
  const original = fs.readFileSync(cible, 'utf8');
  let modifie = original;
  for (const [avant, apres] of changements) {
    assert.equal(modifie.split(avant).length - 1, 1, `${nom} : ancrage absent ou ambigu`);
    modifie = modifie.replace(avant, apres);
  }
  let rouge;
  try {
    fs.writeFileSync(cible, modifie);
    rouge = executer(`${nom}-rouge`, commande, false, motif);
  } finally { fs.writeFileSync(cible, original); }
  const vert = executer(`${nom}-vert`, commande, true, commande === revue ? '# fail 0' : commande === routes ? '6/6 tests' : 'Tests');
  preuve.mutations.push({ nom, fichier, changements, rouge, vert });
  enregistrer();
  console.log(`${nom} : ROUGE puis VERT`);
}

try {
  for (const fichier of git('ls-files', '-z').split('\0').filter(Boolean)) {
    const source = path.join(racine, fichier), cible = path.join(copie, fichier);
    fs.mkdirSync(path.dirname(cible), { recursive: true });
    if (fs.lstatSync(source).isSymbolicLink()) fs.symlinkSync(fs.readlinkSync(source), cible);
    else fs.copyFileSync(source, cible);
  }
  fs.symlinkSync(path.join(racine, 'node_modules'), path.join(copie, 'node_modules'), 'dir');
  fs.symlinkSync(path.join(racine, 'web/node_modules'), path.join(copie, 'web/node_modules'), 'dir');
  fs.cpSync(path.join(racine, 'web/dist'), path.join(copie, 'web/dist'), { recursive: true });
  for (const fichier of fichiers) preuve.empreintes[fichier] = empreinte(path.join(racine, fichier));
  enregistrer();
  for (const [nom, commande, motif] of [['front-sain', front, 'Tests'], ['routes-saines', routes, '6/6 tests'], ['revue-saine', revue, '# fail 0']]) {
    preuve.validations.push({ nom, ...executer(nom, commande, true, motif) });
    enregistrer();
    console.log(`${nom} : OK`);
  }
  muter('attribution-critere-omis', 'web/src/avenir/AVenir.tsx', [
    ['return cadrerEtape(etape, {', 'const spec = cadrerEtape(etape, {'],
    ['  }) as SpecMission;\n}', '  }) as SpecMission;\n  return { ...spec, criteres: spec.criteres.slice(1) };\n}'],
  ], front, 'Attribuer conserve les critères canoniques');
  muter('detail-tronque', 'web/src/avenir/feuille.ts', [
    ['  return construireCadrage(etape, donnees.lots.find(l => l.etapes.some(e => e.id === etape.id)), spec);',
      '  const mission = construireCadrage(etape, donnees.lots.find(l => l.etapes.some(e => e.id === etape.id)), spec);\n  return { ...mission, document: mission.document.slice(0, 950) };'],
  ], front, 'Calendrier conserve les critères canoniques');
  muter('route-taches-retiree', 'bin/cockpit.js', [['calendrier|taches|activite', 'calendrier|activite']], routes,
    '/taskboard/taches doit servir le Planning');
  muter('patch-incomplet-accepte', '.github/scripts/review-verdict.cjs', [
    ['entree.changed_lines.RIGHT.length === f.additions && entree.changed_lines.LEFT.length === f.deletions', 'true'],
  ], revue, 'diff incomplet, binaire');
  muter('source-trop-grosse-acceptee', '.github/scripts/review-verdict.cjs', [['donnees.size <= LIMITES.fichier', 'true']], revue,
    '100 001 sont refusés');
  muter('budget-cumule-depasse-accepte', '.github/scripts/review-verdict.cjs', [['total <= LIMITES.total', 'true']], revue,
    '500 001 refusé');

  // Vérifier aussi que le mode strict ne peut pas réussir en ne testant que le 503.
  const index = path.join(copie, 'web/dist/index.html'), absent = `${index}.absent`;
  fs.renameSync(index, absent);
  try { preuve.frontAbsent = executer('front-absent-rouge', routes, false, 'Front construit requis'); }
  finally { fs.renameSync(absent, index); }
  preuve.frontRestaure = executer('front-restaure-vert', routes, true, '6/6 tests');
  for (const fichier of fichiers) {
    assert.equal(empreinte(path.join(copie, fichier)), preuve.empreintes[fichier], `copie non restaurée : ${fichier}`);
    assert.equal(empreinte(path.join(racine, fichier)), preuve.empreintes[fichier], `source modifiée : ${fichier}`);
  }
  preuve.terminee = true;
  enregistrer();
  console.log('Toutes les mutations sont détectées ; copie restaurée et sources intactes.');
} finally {
  fs.rmSync(copie, { recursive: true, force: true });
}
