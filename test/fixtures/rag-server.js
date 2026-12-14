// Serveur local de recette Python–Node. Seulement des identités synthétiques.
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { EventStore } = require('agent-orchestrator');
const rag = require('../../src/rag');
const { creerRouteurRag } = require('../../src/api-rag');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rag-pont-recette-'));
const store = new EventStore(path.join(dir, 'events.sqlite'));
const f = store.creerFilChat({ title: 'Recette', par: 'test' });
const m = store.ajouterMessageChat({ threadId: f.id, role: 'assistant', status: 'queued' });
const runId = store.creerRun({ pipelineRef: 'test@1' });
rag.initialiser(store, m.id, runId);
const json = (res, code, corps) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(corps)); };
const corpsAgent = async (req) => { let texte = ''; for await (const bloc of req) { texte += bloc; if (texte.length > 262144) throw new Error('volume'); } return JSON.parse(texte || '{}'); };
const router = creerRouteurRag({ store: () => store, jetonSha256: crypto.createHash('sha256').update('jeton-test-non-secret').digest('hex'), json, corpsAgent });
const server = http.createServer(async (req, res) => {
  try {
    if (await router(req, res, req.url)) return;
    if (req.url === '/fixture/question') return json(res, 200, await rag.adaptateur(store, m.id).chercher({ requete: 'Comment reprendre un run après un quota ?' }));
    json(res, 404, {});
  } catch { json(res, 500, { erreur: 'recette impossible' }); }
});
server.listen(0, 'localhost', () => console.log(JSON.stringify({ port: server.address().port })));
process.on('SIGTERM', () => server.close(() => { store.fermer(); fs.rmSync(dir, { recursive: true, force: true }); process.exit(0); }));
