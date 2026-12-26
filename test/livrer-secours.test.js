// bin/livrer.sh tourne ici tel quel, contre un faux NAS : un `ssh` de remplacement exécute la
// commande distante dans un dossier temporaire et note ses arguments. Rien ne sort du poste.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const SCRIPT = path.resolve(__dirname, '../bin/livrer.sh');
const EXIGEES = ['IdentitiesOnly=yes', 'IdentityAgent=none', 'AddKeysToAgent=no', 'PreferredAuthentications=publickey',
  'ControlMaster=no', 'ControlPath=none'];

// Comme le vrai : la dernière valeur est la commande, et sans `-n` l'entrée standard est avalée.
const FAUX_SSH = `#!/usr/bin/env bash
printf '%s\\n' "$(printf '%s\\x1f' "$@")" >> "$FAUX/ssh.log"
[ -n "\${SSH_REFUSE:-}" ] && exit 255
commande="\${!#}"
commande="\${commande//\\/volume1\\/docker/$FAUX/docker}"
commande="\${commande//\\/proc\\/mounts/$FAUX/mounts}"
commande="\${commande//\\/usr\\/local\\/bin\\/docker/$FAUX/bin/docker}"
abimer='&& echo abime >> deploy.sh && sha256sum'
[ -n "\${DEPOT_ABIME:-}" ] && commande="\${commande//&& sha256sum/"$abimer"}"
for a in "$@"; do [ "$a" = -n ] && exec sh -c "$commande" </dev/null; done
sh -c "$commande"; code=$?
cat >/dev/null
exit $code
`;

function depot(dossier, branche, fichiers) {
  const git = (...args) => execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@localhost', ...args], { cwd: dossier, stdio: 'pipe', encoding: 'utf8' }).trim();
  fs.mkdirSync(dossier, { recursive: true });
  git('init', '-q', '-b', branche);
  for (const [nom, texte] of Object.entries(fichiers)) {
    fs.mkdirSync(path.dirname(path.join(dossier, nom)), { recursive: true });
    fs.writeFileSync(path.join(dossier, nom), texte, { mode: 0o755 });
  }
  git('add', '.');
  git('commit', '-qm', 'depart');
  git('remote', 'add', 'origin', dossier);
  return git('rev-parse', 'HEAD');
}

function fauxNas(t, { montage = 'rw' } = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'livrer-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  const sha = {
    cockpit: depot(path.join(d, 'depots/business-pipelines'), 'main', {
      'bin/livrer.sh': fs.readFileSync(SCRIPT, 'utf8'),
      'deploy/nas/deploy.sh.modele': 'echo "deploye @RELEASE@ @ARCHIVE@ @SHA256@ @VERSION@" >> "$FAUX/deploiements"\n',
    }),
    moteur: depot(path.join(d, 'depots/agent-orchestrator'), 'master', { 'moteur.txt': 'moteur' }),
    registre: depot(path.join(d, 'depots/agent-registry'), 'main', { 'registre.txt': 'registre' }),
  };
  for (const dossier of ['bin', 'docker/business-pipelines', 'docker/releases', 'home']) fs.mkdirSync(path.join(d, dossier), { recursive: true });
  const programme = (nom, corps) => fs.writeFileSync(path.join(d, 'bin', nom), corps, { mode: 0o755 });
  programme('ssh', FAUX_SSH);
  programme('sudo', '#!/bin/sh\necho "$*" >> "$FAUX/sudo.log"\nexec "$@"\n');
  programme('docker', '#!/bin/sh\necho "$PWD $*" >> "$FAUX/docker.log"\n');
  programme('sleep', '#!/bin/sh\n');
  fs.writeFileSync(path.join(d, 'mounts'), `/dev/md2 /volume1 btrfs ${montage},relatime 0 0\n`);
  fs.writeFileSync(path.join(d, 'cle'), 'fausse cle');
  const lignes = (nom) => (fs.existsSync(path.join(d, nom)) ? fs.readFileSync(path.join(d, nom), 'utf8').trim().split('\n') : []);
  return {
    d, sha, lignes,
    connexions: () => lignes('ssh.log').map((l) => l.split('\x1f')),
    releases: () => fs.readdirSync(path.join(d, 'docker/releases')),
    lancer: (args, { input = '', env = {} } = {}) => spawnSync('bash', [path.join(d, 'depots/business-pipelines/bin/livrer.sh'), ...args], {
      input, encoding: 'utf8', env: { PATH: `${d}/bin:${process.env.PATH}`, HOME: path.join(d, 'home'), FAUX: d, NAS: 'compte@nas', CLE: path.join(d, 'cle'), ...env },
    }),
  };
}

function verifierConnexions(nas, nombre) {
  const connexions = nas.connexions();
  assert.equal(connexions.length, nombre);
  for (const args of connexions) {
    assert.deepEqual(args.slice(0, 2), ['-i', path.join(nas.d, 'cle')]);
    for (const option of EXIGEES) assert.ok(args.includes(option), `${option} absente`);
    assert.ok(!args.some((a) => /BatchMode/.test(a)), 'BatchMode empêche de demander la phrase secrète');
  }
}

test('livraison : trois connexions avec la clé d\'administration, dépôt vérifié, un seul sudo', (t) => {
  const nas = fauxNas(t);
  // La réponse « o » doit survivre à la première connexion.
  const r = nas.lancer([], { input: 'o\n' });
  assert.equal(r.status, 0, r.stderr);
  verifierConnexions(nas, 3);
  const [release] = nas.releases();
  const dossier = path.join(nas.d, 'docker/releases', release);
  assert.equal(fs.statSync(dossier).mode & 0o777, 0o700);
  assert.equal(fs.statSync(path.join(dossier, 'deploy.sh')).mode & 0o777, 0o700);
  const archive = fs.readdirSync(dossier).find((f) => f.endsWith('.tar.gz'));
  const contenu = execFileSync('tar', ['-xzOf', path.join(dossier, archive), './.release'], { encoding: 'utf8' });
  assert.match(contenu, new RegExp(`cockpit=${nas.sha.cockpit}\nmoteur=${nas.sha.moteur}\nregistre=${nas.sha.registre}\n`));
  assert.equal(nas.lignes('deploiements').length, 1);
  assert.deepEqual(nas.lignes('sudo.log'), [`sh ${dossier}/deploy.sh`]);
});

test('--preparer dépose sans déployer et donne une commande qui utilise la clé', (t) => {
  const nas = fauxNas(t);
  const r = nas.lancer(['--preparer', '--oui']);
  assert.equal(r.status, 0, r.stderr);
  verifierConnexions(nas, 2);
  assert.equal(nas.releases().length, 1);
  assert.deepEqual(nas.lignes('sudo.log'), []);
  assert.ok(r.stdout.includes(`ssh -t -i ${path.join(nas.d, 'cle')} `));
});

test('--livreur : une connexion, un sudo, trois commandes docker dans le dossier du cockpit', (t) => {
  const nas = fauxNas(t);
  const r = nas.lancer(['--livreur']);
  assert.equal(r.status, 0, r.stderr);
  verifierConnexions(nas, 1);
  assert.equal(nas.lignes('sudo.log').filter((l) => l.startsWith('sh -c')).length, 1);
  const ou = path.join(nas.d, 'docker/business-pipelines');
  assert.deepEqual(nas.lignes('docker.log'), [`${ou} compose build livreur`, `${ou} compose up -d livreur`, `${ou} logs --tail 20 business_livreur`]);
});

test('rien n\'est déployé si la clé manque, si le NAS refuse, si le volume est figé ou si le dépôt est abîmé', (t) => {
  const absente = fauxNas(t);
  let r = absente.lancer(['--oui'], { env: { CLE: path.join(absente.d, 'absente') } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /clé d'administration absente/);
  assert.equal(absente.connexions().length, 0);

  const refus = fauxNas(t);
  r = refus.lancer(['--oui'], { env: { SSH_REFUSE: '1' } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /connexion au NAS impossible/);
  assert.equal(refus.connexions().length, 1);

  const fige = fauxNas(t, { montage: 'ro' });
  r = fige.lancer(['--oui']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /lecture seule/);

  const abime = fauxNas(t);
  r = abime.lancer(['--oui'], { env: { DEPOT_ABIME: '1' } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /empreintes différentes/);
  for (const nas of [absente, refus, fige, abime]) assert.deepEqual(nas.lignes('deploiements'), []);
});

test('production à jour : rien n\'est construit ni déposé', (t) => {
  const nas = fauxNas(t);
  fs.writeFileSync(path.join(nas.d, 'docker/business-pipelines/.release'), Object.entries(nas.sha).map(([k, v]) => `${k}=${v}\n`).join(''));
  const r = nas.lancer(['--oui']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /déjà à jour/);
  assert.equal(nas.connexions().length, 1);
  assert.deepEqual(nas.releases(), []);
});
