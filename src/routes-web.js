// Routes du front, du manifeste et des icônes, déplacées de bin/cockpit.js sans changer leur ordre ni leurs contrôles (18.19).
// `traiter` rend false quand la route n'est pas la sienne ; sinon la réponse est partie.
const pwa = require("./pwa");
const statique = require("./statique");

async function traiter(req, res, chemin, qui, c) {
  const { WEB, DURCISSEMENT, json } = c;
  // Manifeste, service worker et icônes. Placés derrière le contrôle d'identité comme
  // le reste : un appelant que le tailnet n'a pas nommé n'installe pas cette application.
  if (req.method === "GET") {
    const r = pwa.ressource(req.url);
    if (r) {
      res.writeHead(200, {
        "Content-Type": r.type,
        "Content-Length": r.corps.length,
        ...DURCISSEMENT,
      });
      return res.end(r.corps);
    }
  }

  // Le cockpit React est l'entrée principale. Les objets ont une vraie route afin qu'un
  // clic dans le graphe ouvre une page partageable ; l'ancien /app reste un alias.
  // `/decisions` est une page du front depuis la livraison (carte Livraison + lien vers les
  // approbations) ; l'ancienne page d'approbations est servie sous `/decisions/pipelines`.
  const routeWeb = chemin === "/" || chemin === "/graph" || chemin === "/agents" ||
    /^\/pipelines(?:\/[^/]+)?\/?$/.test(chemin) ||
    // La page Run et ses liens directs /run/<runId> sont servis par le front ; /runs/<id> reste ci-dessous.
    /^\/run(?:\/[^/]+)?\/?$/.test(chemin) ||
    chemin === "/finance" || chemin === "/finance/" ||
    chemin === "/analytics" || chemin === "/analytics/" ||
    chemin === "/missions" || chemin.startsWith("/missions/") ||
    chemin === "/marketing" || chemin.startsWith("/marketing/") ||
    chemin === "/systeme" || chemin === "/systeme/" ||
    chemin === "/systeme/fonctionnement" || chemin === "/systeme/fonctionnement/" ||
    // Le Planning et ses onglets : recharger /taskboard/taches doit rester sur l'onglet Tâches.
    /^\/taskboard(?:\/(?:calendrier|taches|activite))?\/?$/.test(chemin) ||
    chemin === "/a-venir" || chemin === "/a-venir/" ||
    chemin === "/calendrier" || chemin === "/calendrier/" ||
    chemin === "/decisions" || chemin === "/decisions/" ||
    chemin === "/decisions/pipelines" || chemin === "/decisions/pipelines/" ||
    chemin === "/demander" || chemin.startsWith("/demander/") ||
    chemin === "/ai-studio" || chemin.startsWith("/ai-studio/") ||
    chemin.startsWith("/projects/") || chemin.startsWith("/runs/") || chemin.startsWith("/machines/") ||
    chemin.startsWith("/assets/");
  if (req.method === "GET" && (chemin === "/app" || chemin.startsWith("/app/"))) {
    // La query suit : `/app/?source=maquette` doit rester la maquette après la redirection.
    const suite = req.url.slice(chemin.length);
    res.writeHead(308, { Location: `/${suite}`, ...DURCISSEMENT });
    return res.end();
  }
  if (req.method === "GET" && routeWeb) {
    if (!statique.present(WEB)) {
      res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8", ...DURCISSEMENT });
      return res.end(`Front non construit. Lancer : npm run web:build\nAttendu dans ${WEB}\n`);
    }
    const r = statique.ressource({ racine: WEB, prefixe: "/", url: req.url });
    if (!r) return json(res, 404, { erreur: "fichier inconnu" });
    res.writeHead(200, {
      "Content-Type": r.type,
      "Content-Length": r.corps.length,
      "Cache-Control": r.cache,
      "X-Content-Type-Options": "nosniff",
    });
    return res.end(r.corps);
  }
  return false;
}

module.exports = { traiter };
