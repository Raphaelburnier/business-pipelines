// Routes de « Demander au cockpit », déplacées de bin/cockpit.js sans changer leur ordre ni leurs contrôles (18.19).
// `traiter` rend false quand la route n'est pas la sienne ; sinon la réponse est partie.
const apiChat = require("./api-chat");
const fluxChat = require("./flux-chat");

async function traiter(req, res, chemin, qui, c) {
  const { CHAT_PLAFOND_USD, CHAT_MODELE, CHAT_AGENTS, json, corpsJson, store } = c;
  // Les réponses déjà données par Qwen restent lisibles quand il est désactivé.
  const qwen = { base: c.CONSEILLER_BASE, actif: c.QWEN_ACTIF === true };
  // ---- Demander au cockpit (§11.7) ----
  //
  // Lecture et questions derrière le même contrôle d'identité que les runs. Aucune route
  // ici ne déclenche autre chose qu'une réponse écrite : le chat n'agit pas. Les actions que
  // proposent les conseillers passent, au clic, par les routes des runs, missions, livraisons
  // et PR, avec leurs propres contrôles.
  const cheminChat = req.url.split("?")[0];
  if (cheminChat === "/api/chat" || cheminChat.startsWith("/api/chat/")) {
    const magasinOuvert = store();
    if (!magasinOuvert) return json(res, 503, { erreur: `event store indisponible : ${c.magasinErreur}` });
    const morceaux = cheminChat.split("/").filter(Boolean).slice(2).map(decodeURIComponent);

    if (req.method === "GET" && morceaux.length === 0) {
      return json(res, 200, { ...apiChat.listeFils(magasinOuvert, { plafondUsd: CHAT_PLAFOND_USD, modele: CHAT_MODELE, agents: CHAT_AGENTS }, qwen), ragDisponible: apiChat.ragDisponible(magasinOuvert) });
    }
    // Tenu ouvert pendant la réponse ; `ouvrirFil` le referme quand elle est finie.
    if (req.method === "GET" && morceaux.length === 2 && morceaux[1] === "flux") {
      fluxChat.ouvrirFil({ req, res, store: magasinOuvert, threadId: morceaux[0], qwen });
      return undefined;
    }
    if (req.method === "GET" && morceaux.length === 1) {
      const fil = apiChat.filDetaille(magasinOuvert, morceaux[0], qwen);
      return fil ? json(res, 200, fil) : json(res, 404, { erreur: "conversation inconnue" });
    }
    const nouveauFil = req.method === "POST" && morceaux.length === 0;
    const suite = req.method === "POST" && morceaux.length === 2 && morceaux[1] === "messages";
    if (nouveauFil || suite) {
      const demande = await corpsJson(req, res);
      if (!demande) return undefined;
      const { code, corps } = apiChat.poser(magasinOuvert, {
        threadId: suite ? morceaux[0] : null,
        contenu: demande.contenu,
        projet: typeof demande.projet === "string" ? demande.projet : null,
        agent: demande.agent ?? "cockpit",
        mode: demande.mode,
        runId: demande.runId,
        qwen,
        par: qui.par,
        canal: qui.canal,
        plafondUsd: CHAT_PLAFOND_USD,
      });
      return json(res, code, corps);
    }
    return json(res, 405, { erreur: "méthode non prise en charge" });
  }
  return false;
}

module.exports = { traiter };
