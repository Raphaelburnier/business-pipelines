// Routes historiques du pont vault, conservées pour les PC déjà installés.
// Les discussions et les calculs d'avis du conseiller ne sont plus disponibles.
const conseiller = require("./conseiller");
const reponseChat = require("./reponse-chat");
const taches = require("./taches-vault");

// Le battement annonce les écritures de tâches en attente : l'agent PC ne les demande que s'il
// y en a, sans requête de plus à chaque tour. Une base de tâches illisible ne doit pas couper
// le battement du pont vault.
function ecrituresTaches(base) {
  try {
    return taches.nombreEcritures(base);
  } catch {
    return 0;
  }
}

const AGENT = "/api/conseiller/";

/**
 * @param {{ base: string, jetonSha256: string|null, erreurConfiguration: string|null,
 *   json: Function, corpsAgent: Function, qwenActif?: boolean, outilsQwen?: () => any[] }} opts
 *   `outilsQwen` rend les lectures du chat que Qwen peut demander depuis le PC.
 * @returns {(req: any, res: any, chemin: string, qui: any) => Promise<boolean>} vrai si la
 *   requête était pour le conseiller et qu'une réponse est partie
 */
function creerRouteurConseiller({ base, jetonSha256, erreurConfiguration = null, revueLocaleActive = false, qwenActif = false, outilsQwen = () => [], json, corpsAgent }) {
  const servi = (g) => conseiller.GENRES.includes(g) && (g !== "revue-code" || revueLocaleActive) && (g !== reponseChat.GENRE || qwenActif);
  const refus = (res, err) => {
    if (err instanceof conseiller.RefusConseiller) return json(res, err.code, { erreur: err.message });
    throw err;
  };

  async function agent(req, res, action) {
    if (erreurConfiguration) {
      return json(res, 503, { erreur: `pont vault non configuré : ${erreurConfiguration}` });
    }
    if (!conseiller.jetonValide(req.headers, jetonSha256)) {
      return json(res, 401, { erreur: "jeton du conseiller absent ou faux" });
    }
    if (req.method !== "POST") return json(res, 405, { erreur: "méthode non prise en charge" });
    // Un lot du vault porte des notes entières : plus large que les autres écritures. L'agent
    // n'est pas un navigateur, son bearer remplace donc le contrôle CSRF d'Origin.
    const corps = await corpsAgent(req, res, action === "vault/lot" ? 4_000_000 : 200_000);
    if (corps === null) return undefined;
    try {
      switch (action) {
        case "battement":
          // Le service Qwen s'annonce à part : le battement du pont remplace l'état de la revue.
          if (corps.repondantLocal !== undefined) return json(res, 200, conseiller.annoncerRepondant(base, corps.repondantLocal));
          return json(res, 200, {
            ...conseiller.battement(base, { modele: corps.modele, version: corps.version, revueCode: corps.revueCode }),
            taches: { ecritures: ecrituresTaches(base) },
          });
        case "travail": {
          // Un pont ancien n'envoie pas `genres` : il ne reçoit que des notes.
          // La désactivation arrête aussi la prise des travaux déjà en file, pas seulement
          // les clics du navigateur. Notes et graphiques restent disponibles.
          const genres = Array.isArray(corps.genres) ? corps.genres.filter(servi) : ["note"];
          const travail = conseiller.prendre(base, { genres });
          if (!travail) {
            res.writeHead(204, { "Cache-Control": "no-store" });
            return res.end();
          }
          return json(res, 200, travail);
        }
        case "outil": {
          if (!qwenActif) return json(res, 409, { erreur: "répondant Qwen désactivé" });
          const demande = conseiller.autoriserLecture(base, corps);
          return json(res, 200, await reponseChat.lire(outilsQwen(), demande));
        }
        case "resultat":
          return json(res, 200, conseiller.rendre(base, corps.id, corps));
        case "vault/inventaire":
          return json(res, 200, conseiller.inventaireVault(base));
        case "vault/lot":
          return json(res, 200, conseiller.recevoirVault(base, corps));
        default:
          return json(res, 404, { erreur: "route inconnue" });
      }
    } catch (err) {
      return refus(res, err);
    }
  }

  return async function router(req, res, chemin, qui) {
    if (chemin.startsWith(`${AGENT}dossiers/`)) {
      json(res, 410, { erreur: "Le conseiller des approbations a été retiré." });
      return true;
    }
    if (chemin.startsWith(AGENT)) {
      await agent(req, res, chemin.slice(AGENT.length));
      return true;
    }
    return false;
  };
}

module.exports = { creerRouteurConseiller };
