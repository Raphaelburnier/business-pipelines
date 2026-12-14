const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { EventStore } = require('agent-orchestrator');
const rag = require('../src/rag');
const api = require('../src/api-chat');
const { creerRouteurRag } = require('../src/api-rag');
const signature = require('../src/signature-commandes');
const { DatabaseSync } = require('node:sqlite');

function bac(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rag-cockpit-'));
  const store = new EventStore(path.join(dir, 'events.sqlite'));
  const runId = store.creerRun({ pipelineRef: 'test@1' });
  const f = store.creerFilChat({ title: 'Test documentaire', par: 'test' });
  store.ajouterMessageChat({ threadId: f.id, role: 'user', content: 'Comment reprendre ?' });
  const m = store.ajouterMessageChat({ threadId: f.id, role: 'assistant', status: 'queued' });
  rag.initialiser(store, m.id, runId);
  t.after(() => { store.fermer(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { store, m, runId, f };
}
function battre(store, now) { rag.battement(store, { version: 1, generation: 'g1', indexe_le: new Date(now).toISOString() }, now); }
const passage = { id_note: 'agentic-os:architecture.md', vault: 'agentic-os', chemin: 'architecture.md', titre: 'Architecture', theme: '11-agentic-os', section: 'Reprise', ligne_debut: 2, ligne_fin: 4, ouvrir: 'https://exemple.invalid/', origine: 'recherche', extrait: 'Une décision humaine est nécessaire.' };
function retour(travail, now, p = passage) { return { version: 1, id: travail.id, bail: travail.bail, resultat: { question: travail.demande.question, mode: 'graph', generation: 'g1', indexe_le: new Date(now).toISOString(), resultats: [p] } }; }

test('PC absent, requête invalide et limite de deux recherches', (t) => {
  const { store, m } = bac(t), now = Date.now();
  assert.equal(rag.creer(store, m.id, 'quota', now).erreur, 'PC_INDISPONIBLE');
  battre(store, now);
  assert.throws(() => rag.creer(store, m.id, 'x'.repeat(501), now));
  assert.ok(rag.creer(store, m.id, 'quota', now).id);
  assert.ok(rag.creer(store, m.id, 'reprise', now).id);
  assert.equal(rag.creer(store, m.id, 'encore', now).erreur, 'RECHERCHE_ECHOUEE');
  assert.equal(rag.creer(store, m.id, 'quota', now + 45001).erreur, 'PC_INDISPONIBLE');
});
test('bail, question, volume et chemins sont contrôlés avant acceptation', (t) => {
  const { store, m } = bac(t), now = Date.now(); battre(store, now);
  rag.creer(store, m.id, 'quota', now); const travail = rag.prendre(store, now);
  assert.equal(rag.prendre(store, now), null);
  assert.deepEqual(rag.rendre(store, { ...retour(travail, now), bail: crypto.randomUUID() }, now), { ignore: true });
  const autre = retour(travail, now); autre.resultat.question = 'autre';
  assert.throws(() => rag.rendre(store, autre, now));
  assert.throws(() => rag.rendre(store, retour(travail, now, { ...passage, chemin: '../prive.md' }), now));
  assert.throws(() => rag.rendre(store, retour(travail, now, { ...passage, extrait: 'x'.repeat(300000) }), now));
  assert.deepEqual(rag.rendre(store, retour(travail, now), now), { accepte: true });
  assert.deepEqual(rag.rendre(store, retour(travail, now), now), { ignore: true });
  assert.equal(rag.consulter(store, travail.id, now).generation, 'g1');
});
test('résultats tardifs, réponse terminée et reprise de stockage', (t) => {
  const { store, m } = bac(t), now = Date.now(); battre(store, now);
  const r = rag.creer(store, m.id, 'quota', now), travail = rag.prendre(store, now);
  assert.deepEqual(rag.rendre(store, retour(travail, now), now + 30001), { ignore: true });
  assert.equal(rag.consulter(store, r.id, now + 30001).erreur, 'DELAI_DEPASSE');
  const r2 = rag.creer(store, m.id, 'reprise', now); const t2 = rag.prendre(store, now);
  store.majMessageChat(m.id, { content: 'terminé', status: 'complete' });
  assert.deepEqual(rag.rendre(store, retour(t2, now), now), { ignore: true });
  assert.ok(rag.consulter(store, r2.id, now).erreur);
});
test('citations persistées, lien reconstruit et références inconnues signalées', async (t) => {
  const { store, m } = bac(t), now = Date.now(); battre(store, now);
  const adapter = rag.adaptateur(store, m.id, { horloge: () => now, attendre: async () => {
    const travail = rag.prendre(store, now); rag.rendre(store, retour(travail, now), now);
  } });
  const vue = await adapter.chercher({ requete: 'quota' });
  assert.equal(vue.etat, 'disponible'); assert.equal(vue.sources[0].repere, 'R1');
  assert.match(vue.sources[0].ouvrir, /^obsidian:\/\/open\?/);
  assert.equal(adapter.lire({ chemin: '../prive.md' }).sources.length, 0);
  const relu = rag.vue(store, m.id, 'D’après [R1] et [R99]');
  assert.match(relu.avertissements.join(' '), /R99 inconnue/);
  assert.ok(rag.vue(store, m.id, `[R${'9'.repeat(600)}]`).avertissements.every((a) => a.length <= 300));
  assert.equal(fs.statSync(rag.base(store)).mode & 0o777, 0o600);
});
test('le mode est signé, valide son run et refuse les autres répondants', (t) => {
  const { store, runId, f } = bac(t);
  assert.equal(api.ragDisponible(store), false);
  rag.battreRunner(store);
  assert.equal(api.ragDisponible(store), true);
  assert.equal(rag.runnerCompatible(store, Date.now() + 45001), false);
  assert.equal(api.poser(store, { contenu: 'Q', par: 'test', plafondUsd: 10, mode: 'rag', agent: 'codex', runId }).code, 400);
  assert.equal(api.poser(store, { contenu: 'Q', par: 'test', plafondUsd: 10, mode: 'rag', runId: crypto.randomUUID() }).code, 404);
  const cle = Buffer.alloc(32, 2); // identité synthétique propre à ce test
  const result = api.poser(store, { contenu: 'Q', par: 'test', plafondUsd: 10, mode: 'rag', runId, cleSignature: cle });
  assert.equal(result.code, 202);
  const command = store.prendreCommande({ kinds: ['chat.respond'] });
  assert.equal(command.payload.mode, 'rag'); assert.equal(command.payload.runId, runId);
  assert.equal(command.sig, signature.signer(cle)(command));
  assert.notEqual(command.sig, signature.signer(cle)({ ...command, payload: { ...command.payload, runId: crypto.randomUUID() } }));
  assert.ok(result.corps.messages.at(-1).rag);
  assert.ok(f.id);
});
test('routes agent authentifiées, version inconnue refusée et secrets absents des erreurs', async (t) => {
  const { store } = bac(t);
  const hash = crypto.createHash('sha256').update('jeton-synthetique').digest('hex');
  let code, corps;
  const route = creerRouteurRag({ store: () => store, jetonSha256: hash, json: (_res, c, b) => { code = c; corps = b; }, corpsAgent: async (req) => req.body });
  const res = { writeHead: (c) => { code = c; }, end: () => {} };
  const req = { method: 'POST', headers: {}, body: { version: 1 } };
  await route(req, res, '/api/rag/agent/travail'); assert.equal(code, 401);
  req.headers.authorization = 'Bearer jeton-synthetique'; req.body.version = 2;
  await route(req, res, '/api/rag/agent/travail'); assert.equal(code, 400);
  assert.equal(JSON.stringify(corps).includes('jeton-synthetique'), false);
  req.body.version = 1; await route(req, res, '/api/rag/agent/travail'); assert.equal(code, 204);
});
test('une base RAG corrompue ne bloque ni lecture ni envoi du chat ordinaire', (t) => {
  const { store, f } = bac(t);
  fs.writeFileSync(rag.base(store), 'base illisible');
  assert.ok(api.filDetaille(store, f.id));
  assert.equal(api.ragDisponible(store), false);
  assert.equal(api.poser(store, { contenu: 'Question ordinaire', par: 'test', plafondUsd: 10, cleSignature: null }).code, 202);
});
test('les lectures du fil et de la présence ne modifient pas les droits de la base', (t) => {
  const { store, f } = bac(t);
  rag.battreRunner(store);
  fs.chmodSync(rag.base(store), 0o400);
  assert.ok(api.filDetaille(store, f.id).messages.at(-1).rag);
  assert.equal(api.ragDisponible(store), true);
  assert.equal(fs.statSync(rag.base(store)).mode & 0o777, 0o400);
});
test('une métadonnée invalide reste isolée, seuls les messages assistant sont enrichis', (t) => {
  const { store, f, m, runId } = bac(t);
  const second = store.ajouterMessageChat({ threadId: f.id, role: 'assistant', status: 'queued' });
  rag.initialiser(store, second.id, runId);
  const user = store.filChat(f.id).messages.find((x) => x.role === 'user');
  rag.initialiser(store, user.id, runId);
  const db = new DatabaseSync(rag.base(store));
  db.prepare('UPDATE rag_messages SET sources=? WHERE id=?').run('json invalide', m.id);
  db.close();
  const fil = api.filDetaille(store, f.id);
  assert.equal(fil.messages.find((x) => x.id === m.id).rag, undefined);
  assert.equal(fil.messages.find((x) => x.id === user.id).rag, undefined);
  assert.ok(fil.messages.find((x) => x.id === second.id).rag);
});
