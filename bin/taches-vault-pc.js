#!/usr/bin/env node
// Agent PC des tâches du vault Agentic OS (module B) : reçoit les événements du plugin
// Obsidian `cockpit-taches` sur 127.0.0.1, les vérifie sur le disque et les relaie au NAS.
// Aucune lecture périodique : sans changement dans Obsidian, l'agent n'envoie rien.
// Les écritures du cockpit dans les notes sont appliquées par la boucle de bin/conseiller-pc.js.
const fs = require("fs");
const http = require("http");
const path = require("path");
const { lireEnv } = require("./conseiller-pc");
const { creerGestionnaire, clientNas, suivreControles } = require("../src/taches-vault-pc");

const RACINE = path.resolve(__dirname, "..");
const ENV = { ...lireEnv(path.join(RACINE, ".env")), ...process.env };
const COCKPIT = (ENV.CONSEILLER_COCKPIT_URL || "").replace(/\/$/, "");
const JETON = (ENV.CONSEILLER_JETON || "").trim();
const VAULT = ENV.TACHES_VAULT || "";
const PORT = Number(ENV.TACHES_PC_PORT || 47811);

const journal = (...m) => console.log(new Date().toISOString(), ...m);

function verifierConfiguration() {
  if (!JETON) return "CONSEILLER_JETON manquant dans .env";
  if (!COCKPIT || !/^https:\/\//.test(COCKPIT)) return "CONSEILLER_COCKPIT_URL HTTPS manquant ou invalide dans .env";
  if (!VAULT || !fs.existsSync(VAULT)) return "TACHES_VAULT manquant ou introuvable dans .env";
  if (!Number.isInteger(PORT) || PORT < 1024 || PORT > 65535) return "TACHES_PC_PORT invalide";
  return null;
}

function main() {
  const erreur = verifierConfiguration();
  if (erreur) {
    console.error(`agent des tâches arrêté : ${erreur}`);
    process.exit(1);
  }
  const nas = clientNas({ cockpit: COCKPIT, jeton: JETON });
  const gestionnaire = creerGestionnaire({ vault: VAULT, nas, journal });
  // Contrôle au lancement d'une tâche (module C) : le NAS demande de relire une note.
  void suivreControles({ vault: VAULT, nas, journal });
  const serveur = http.createServer((req, res) =>
    gestionnaire(req, res).catch((err) => {
      journal(`requête en échec : ${err.message}`);
      if (!res.headersSent) res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ erreur: err.message }));
    })
  );
  // La boucle locale seulement : le relais localhost de WSL la rend joignable depuis Obsidian
  // sous Windows, et rien d'autre sur le réseau ne la voit.
  serveur.listen(PORT, "127.0.0.1", () => journal(`agent des tâches : 127.0.0.1:${PORT}, vault ${VAULT}`));
}

if (require.main === module) main();

module.exports = { verifierConfiguration };
