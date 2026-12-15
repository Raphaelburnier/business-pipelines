const conseiller = require('./conseiller');
const rag = require('./rag');

function creerRouteurRag({ store, jetonSha256, erreurConfiguration, json, corpsAgent }) {
  return async (req, res, chemin) => {
    if (!chemin.startsWith('/api/rag/agent/')) return false;
    if (require('agent-orchestrator').chat.RAG_VERSION !== 1) { json(res, 503, { erreur: 'version documentaire du moteur indisponible' }); return true; }
    if (erreurConfiguration) { json(res, 503, { erreur: 'pont documentaire non configuré' }); return true; }
    if (!conseiller.jetonValide(req.headers, jetonSha256)) { json(res, 401, { erreur: 'authentification du pont documentaire refusée' }); return true; }
    if (req.method !== 'POST') { json(res, 405, { erreur: 'méthode non prise en charge' }); return true; }
    const s = store();
    if (!s) { json(res, 503, { erreur: 'stockage documentaire indisponible' }); return true; }
    const corps = await corpsAgent(req, res, 256 * 1024);
    if (corps === null) return true;
    try {
      switch (chemin.slice('/api/rag/agent/'.length)) {
        case 'battement': json(res, 200, rag.battement(s, corps)); break;
        case 'travail': {
          // Une version inconnue n'obtient jamais de travail.
          if (!corps || corps.version !== 1 || Object.keys(corps).length !== 1) throw new Error('version inconnue');
          const travail = rag.prendre(s);
          if (travail) json(res, 200, travail);
          else { res.writeHead(204, { 'Cache-Control': 'no-store' }); res.end(); }
          break;
        }
        case 'resultat': json(res, 200, rag.rendre(s, corps)); break;
        default: json(res, 404, { erreur: 'route documentaire inconnue' });
      }
    } catch { json(res, 400, { erreur: 'contrat documentaire invalide' }); }
    return true;
  };
}
module.exports = { creerRouteurRag };
