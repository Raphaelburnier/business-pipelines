// Les programmes du NAS tournent ici tels quels ; seuls leurs chemins fixes sont remplacés
// dans une copie. Ils ne lisent aucun chemin dans l'environnement, que le client influence.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { demandeNas, configuration } = require('../bin/sauvegarder-etat');
const SOURCE = path.resolve(__dirname, '../deploy/acces-ssh');
const EXPORT = 'exec business_cockpit node --no-warnings /app/deploy/backup/exporter-etat.js';

function dossier(t) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'acces-ssh-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
}
function programme(d, nom, remplacements) {
  let texte = fs.readFileSync(path.join(SOURCE, nom), 'utf8');
  for (const [avant, apres] of remplacements) {
    assert.ok(texte.includes(avant), `${avant} attendu dans ${nom}`);
    texte = texte.replace(avant, apres);
  }
  const cible = path.join(d, nom);
  fs.writeFileSync(cible, texte, { mode: 0o755 });
  return cible;
}
function script(fichier, corps) { fs.writeFileSync(fichier, `#!/bin/sh\n${corps}\n`, { mode: 0o755 }); return fichier; }
function lancer(prog, demande, input = '') {
  const env = { PATH: process.env.PATH };
  if (demande !== undefined) env.SSH_ORIGINAL_COMMAND = demande;
  return spawnSync('sh', [prog], { env, input, encoding: 'utf8' });
}

test('clé Git : lecture et envoi permis sur les seuls dépôts de travail', (t) => {
  const d = dossier(t);
  const git = script(path.join(d, 'git'), 'printf "%s|" "$@"');
  const prog = programme(d, 'acces-git.sh', [['GIT=/usr/bin/git', `GIT=${git}`]]);
  const racine = '/volume1/docker/git';
  for (const depot of ['agent-orchestrator', 'agent-registry', 'agent-secrets', 'business-pipelines', 'marketing']) {
    assert.equal(lancer(prog, `git-upload-pack '${racine}/${depot}.git'`).stdout, `upload-pack|${racine}/${depot}.git|`);
    assert.equal(lancer(prog, `git-receive-pack '${racine}/${depot}.git'`).stdout, `receive-pack|${racine}/${depot}.git|`);
  }
  const bon = `git-receive-pack '${racine}/marketing.git'`;
  for (const demande of [undefined, '', 'sh', 'docker ps', 'sudo -n /usr/local/bin/docker ps', 'internal-sftp', 'scp -t /tmp',
    `git-receive-pack '${racine}/systeme/business-pipelines.git'`, `git-receive-pack '${racine}/marketing.git/../systeme/business-pipelines.git'`,
    `git-upload-pack '${racine}/steam-tierlist.git'`, `git-upload-archive '${racine}/marketing.git'`, `git-receive-pack ${racine}/marketing.git`,
    `${bon}; id`, `${bon}\nid`, ` ${bon}`, `git-upload-pack --timeout=1 '${racine}/marketing.git'`, `git-receive-pack '${racine}/*.git'`]) {
    const r = lancer(prog, demande);
    assert.equal(r.status, 126, `devait être refusé : ${demande}`);
    assert.equal(r.stdout, '');
  }
});

test('clé Services : la sauvegarde lance une commande fixe et ignore ce que le PC envoie', (t) => {
  const d = dossier(t);
  script(path.join(d, 'sudo'), 'printf "%s\\n" "$*"; cat');
  const prog = programme(d, 'acces-services.sh', [['PATH=/usr/bin', `PATH=${d}:/usr/bin`]]);
  const r = lancer(prog, 'sauvegarde', 'require("node:child_process")');
  assert.equal(r.status, 0);
  assert.equal(r.stdout, `-n /usr/local/bin/docker ${EXPORT}\n`);
  for (const demande of [undefined, '', 'sauvegarde ', 'sauvegarde; id', 'sauvegarde --aide', 'docker ps', 'sh', 'internal-sftp', 'modeles /etc/passwd']) {
    const refus = lancer(prog, demande);
    assert.equal(refus.status, 126, `devait être refusé : ${demande}`);
    assert.equal(refus.stdout, '');
  }
});

test('clé Services : le catalogue est remplacé en entier, ou laissé intact', (t) => {
  const d = dossier(t);
  const etat = path.join(d, 'etat'); fs.mkdirSync(etat);
  const catalogue = path.join(etat, 'modeles.json');
  const prog = programme(d, 'acces-services.sh', [['CATALOGUE=/volume1/docker/business-pipelines/etat/modeles.json', `CATALOGUE=${catalogue}`]]);
  assert.equal(lancer(prog, 'modeles', '{"v":1}').status, 0);
  assert.equal(fs.readFileSync(catalogue, 'utf8'), '{"v":1}');
  assert.equal(fs.statSync(catalogue).mode & 0o777, 0o644);
  assert.equal(lancer(prog, 'modeles', '').status, 126);
  assert.equal(lancer(prog, 'modeles', 'x'.repeat(1048577)).status, 126);
  assert.equal(fs.readFileSync(catalogue, 'utf8'), '{"v":1}');
  assert.deepEqual(fs.readdirSync(etat), ['modeles.json'], 'aucun temporaire oublié');
});

function nas(t) {
  const d = dossier(t);
  for (const s of ['etc/sudoers.d', 'home/pc/.ssh']) fs.mkdirSync(path.join(d, s), { recursive: true });
  fs.writeFileSync(path.join(d, 'etc/passwd'), 'root:x:0:0::/root:/bin/sh\npc:x:1026:100::/home/pc:/bin/sh\n');
  const cles = path.join(d, 'home/pc/.ssh/authorized_keys');
  fs.writeFileSync(cles, 'ssh-ed25519 ANCIENNE ancienne', { mode: 0o600 }); // sans retour à la ligne final
  fs.writeFileSync(path.join(d, 'git.pub'), 'ssh-ed25519 AAAAgit pc\n');
  fs.writeFileSync(path.join(d, 'services.pub'), 'ssh-ed25519 AAAAservices pc\n');
  const installer = (compte = 'pc', a = 'git.pub', b = 'services.pub') => spawnSync('sh', [path.join(SOURCE, 'installer.sh'), compte, path.join(d, a), path.join(d, b)],
    { env: { PATH: process.env.PATH, RACINE_ESSAI: d }, encoding: 'utf8' });
  return { d, cles, installer };
}

test('installation : clés limitées ajoutées une fois, ancienne clé conservée, règle sudo exacte', (t) => {
  const { d, cles, installer } = nas(t);
  for (let i = 0; i < 2; i++) { const r = installer(); assert.equal(r.status, 0, r.stderr); }
  assert.deepEqual(fs.readFileSync(cles, 'utf8').trimEnd().split('\n'), ['ssh-ed25519 ANCIENNE ancienne',
    'restrict,command="/usr/local/sbin/agenticos-acces-git" ssh-ed25519 AAAAgit agenticos-git',
    'restrict,command="/usr/local/sbin/agenticos-acces-services" ssh-ed25519 AAAAservices agenticos-services']);
  assert.equal(fs.readFileSync(path.join(d, 'etc/sudoers.d/agenticos-sauvegarde'), 'utf8'), `pc ALL=(root) NOPASSWD: /usr/local/bin/docker ${EXPORT}\n`);
  assert.equal(fs.statSync(path.join(d, 'usr/local/sbin/agenticos-acces-git')).mode & 0o777, 0o755);
});

test('installation : clé déjà libre, option glissée, compte invalide refusés sans rien écrire', (t) => {
  const { d, cles, installer } = nas(t);
  const avant = fs.readFileSync(cles, 'utf8');
  fs.writeFileSync(path.join(d, 'libre.pub'), 'ssh-ed25519 ANCIENNE pc\n');
  fs.writeFileSync(path.join(d, 'option.pub'), 'no-pty ssh-ed25519 AAAAx pc\n');
  fs.writeFileSync(path.join(d, 'double.pub'), 'ssh-ed25519 AAAAx pc\nssh-ed25519 AAAAy pc\n');
  for (const args of [['pc', 'libre.pub'], ['pc', 'option.pub'], ['pc', 'double.pub'], ['pc', 'git.pub', 'git.pub'], ['inconnu'], ['pc ALL'], ['']]) {
    assert.equal(installer(...args).status, 1, `devait être refusé : ${args}`);
  }
  assert.equal(fs.readFileSync(cles, 'utf8'), avant);
  assert.deepEqual(fs.readdirSync(path.join(d, 'etc/sudoers.d')), []);
  assert.equal(fs.existsSync(path.join(d, 'usr')), false);
});

const DOCKER = 'pc ALL=(ALL) NOPASSWD: /usr/local/bin/docker';
// Faux sudo : annonce les droits d'après les fichiers réellement écrits par le programme.
function retrait(t, { regle = DOCKER, sudo = '' } = {}) {
  const n = nas(t);
  fs.writeFileSync(n.cles, 'ssh-ed25519 ANCIENNE\n\nssh-ed25519 ANCIENNE\n', { mode: 0o600 });
  assert.equal(n.installer().status, 0);
  fs.appendFileSync(n.cles, 'ssh-ed25519 AAAAadmin agenticos-admin\n');
  fs.writeFileSync(path.join(n.d, 'ancienne.pub'), 'ssh-ed25519 ANCIENNE moi@pc\n');
  fs.writeFileSync(path.join(n.d, 'admin.pub'), 'ssh-ed25519 AAAAadmin agenticos-admin\n');
  const sudoers = path.join(n.d, 'etc/sudoers');
  fs.writeFileSync(sudoers, `root ALL=(ALL) ALL\n%administrators ALL=(ALL) ALL\n${regle}\n`, { mode: 0o600 });
  const bin = path.join(n.d, 'bin'); fs.mkdirSync(bin);
  script(path.join(bin, 'sudo'), `${sudo}\necho '    (ALL) ALL'\ncat '${n.d}/etc/sudoers' '${n.d}'/etc/sudoers.d/* | grep '^pc ' | sed 's/^pc ALL=/    /'`);
  const retirer = (a = 'ancienne.pub', b = 'admin.pub') => spawnSync('sh', [path.join(SOURCE, 'retirer-ancien-acces.sh'), 'pc', path.join(n.d, a), path.join(n.d, b)],
    { env: { PATH: `${bin}:${process.env.PATH}`, RACINE_ESSAI: n.d }, encoding: 'utf8' });
  const etat = () => [fs.readFileSync(n.cles, 'utf8'), fs.readFileSync(sudoers, 'utf8')];
  return { ...n, sudoers, retirer, etat };
}

test('retrait : ancienne clé et règle docker enlevées, accès limités et administration gardés', (t) => {
  const { d, retirer, etat } = retrait(t);
  const avant = etat();
  const r = retirer();
  assert.equal(r.status, 0, r.stderr);
  const [cles, sudoers] = etat();
  assert.doesNotMatch(cles, /ANCIENNE/);
  assert.deepEqual(cles.split('\n').filter(Boolean).map((l) => l.split(' ').pop()), ['agenticos-git', 'agenticos-services', 'agenticos-admin']);
  assert.equal(sudoers, avant[1].replace(DOCKER, `# retiré par agenticos : ${DOCKER}`));
  const [copie] = fs.readdirSync(path.join(d, 'root'));
  assert.deepEqual(['authorized_keys', 'sudoers'].map((f) => fs.readFileSync(path.join(d, 'root', copie, f), 'utf8')), avant);
  assert.equal(retirer().status, 1, 'un second passage ne trouve plus la règle');
  assert.deepEqual(etat(), [cles, sudoers]);
});

test('retrait : refusé sans rien changer si un nouvel accès manque ou si la règle est inconnue', (t) => {
  for (const manque of ['agenticos-admin', 'agenticos-acces-git', 'agenticos-acces-services']) {
    const { cles, retirer, etat } = retrait(t);
    fs.writeFileSync(cles, fs.readFileSync(cles, 'utf8').split('\n').filter((l) => !l.includes(manque)).join('\n'));
    const avant = etat();
    assert.equal(retirer().status, 1, `devait être refusé sans ${manque}`);
    assert.deepEqual(etat(), avant);
  }
  for (const regle of ['%administrators ALL=(ALL) NOPASSWD: /usr/local/bin/docker', `${DOCKER}, /bin/sh`]) {
    const { retirer, etat } = retrait(t, { regle });
    const avant = etat();
    const r = retirer();
    assert.equal(r.status, 1);
    assert.match(r.stderr, /non reconnue/);
    assert.deepEqual(etat(), avant);
  }
  const { retirer, etat } = retrait(t);
  const avant = etat();
  assert.equal(retirer('admin.pub').status, 1);
  assert.deepEqual(etat(), avant);
});

test('retrait : annulé si sudo échoue ou annonce encore une règle libre', (t) => {
  for (const sudo of ['exit 1', "echo '    (ALL) NOPASSWD: /bin/sh'"]) {
    const { retirer, etat } = retrait(t, { sudo });
    const avant = etat();
    const r = retirer();
    assert.equal(r.status, 1);
    assert.match(r.stderr, /remis en place/);
    assert.deepEqual(etat(), avant);
  }
});

test('sauvegarde du PC : accès limité seulement si la configuration le demande', (t) => {
  assert.deepEqual(demandeNas({ acces: 'services' }), { distante: 'sauvegarde', entree: '' });
  assert.match(demandeNas({}).distante, /docker exec -i business_cockpit/);
  assert.ok(demandeNas({}).entree.length > 1000);
  const config = path.join(dossier(t), 'config.json');
  const ecrire = (acces) => fs.writeFileSync(config, JSON.stringify({ ssh: 'pc@nas', archives: '/a', cle: '/b/cle', acces }), { mode: 0o600 });
  ecrire('services'); assert.equal(configuration(config).acces, 'services');
  ecrire('Service'); assert.throws(() => configuration(config), /accès inconnu/);
});
