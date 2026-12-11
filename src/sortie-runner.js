"use strict";
// Proxy de sortie du runner (18.12, docs/SPEC-sorties-reseau-runner.md). Le runner est sur
// un réseau Docker interne : ce proxy est sa seule route vers l'extérieur. Il n'ouvre que des
// tunnels CONNECT, vers un domaine de la liste versionnée sur le port 443, ou vers le maître.
// Tout autre demande est refusée et journalisée.
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");

const DOMAINE = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const HOTE = /^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/;
const PORT_TLS = 443;
const CONNEXIONS_MAX = 256;

/** Lit et valide la liste blanche ; une entrée sans raison ou en double fait échouer. */
function lireListe(fichier) {
  const brut = JSON.parse(fs.readFileSync(fichier, "utf8"));
  if (!brut || !Array.isArray(brut.domaines) || !brut.domaines.length) throw new Error("liste de sortie : « domaines » doit être une liste non vide");
  const domaines = new Set();
  for (const entree of brut.domaines) {
    const domaine = typeof entree?.domaine === "string" ? entree.domaine : "";
    if (!DOMAINE.test(domaine)) throw new Error(`liste de sortie : domaine invalide « ${domaine} » (minuscules, sans joker ni port)`);
    if (typeof entree.raison !== "string" || entree.raison.trim().length < 10 || entree.raison.length > 300) throw new Error(`liste de sortie : raison absente ou trop courte pour ${domaine}`);
    if (domaines.has(domaine)) throw new Error(`liste de sortie : ${domaine} en double`);
    domaines.add(domaine);
  }
  return domaines;
}

/** « hôte:port » du maître, ou null. Une valeur mal formée est refusée au démarrage. */
function lireMaitre(valeur) {
  if (!valeur) return null;
  const m = /^(.+):(\d{1,5})$/.exec(String(valeur).trim());
  const port = m ? Number(m[2]) : 0;
  if (!m || !HOTE.test(m[1]) || port < 1 || port > 65535) throw new Error("ORCH_SORTIE_MAITRE doit valoir hôte:port");
  return { hote: m[1].toLowerCase(), port };
}

function cible(url) {
  const m = /^\[?([^\]]+?)\]?:(\d{1,5})$/.exec(String(url || ""));
  return m ? { hote: m[1].toLowerCase(), port: Number(m[2]) } : null;
}

/**
 * @param {{ domaines: Set<string>, maitre?: {hote: string, port: number}|null,
 *   journal?: (evenement: object) => void, connecter?: typeof net.connect }} options
 */
function creerProxy({ domaines, maitre = null, journal = (e) => console.log(JSON.stringify(e)), connecter = net.connect }) {
  const autorise = (c) => Boolean(c) && ((c.port === PORT_TLS && domaines.has(c.hote)) ||
    (maitre !== null && c.hote === maitre.hote && c.port === maitre.port));
  const refuser = (methode, demande, raison) => journal({ event: "sortie.refus", methode, cible: String(demande || "").slice(0, 300), raison });
  let ouvertes = 0;

  const serveur = http.createServer((req, res) => {
    // Pas de relais HTTP en clair : les clients du runner passent tous par CONNECT.
    refuser(req.method, req.url, "methode");
    res.writeHead(403, { "content-type": "text/plain", connection: "close" });
    res.end("sortie refusée\n");
  });

  serveur.on("connect", (req, client, tete) => {
    const c = cible(req.url);
    if (!autorise(c)) {
      refuser("CONNECT", req.url, c ? "hors-liste" : "cible-invalide");
      client.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      return;
    }
    if (ouvertes >= CONNEXIONS_MAX) {
      refuser("CONNECT", req.url, "saturation");
      client.end("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
      return;
    }
    ouvertes += 1;
    let ferme = false;
    const fermer = () => { if (!ferme) { ferme = true; ouvertes -= 1; } };
    const amont = connecter(c.port, c.hote);
    let etabli = false;
    amont.once("connect", () => {
      etabli = true;
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (tete?.length) amont.write(tete);
      amont.pipe(client); client.pipe(amont);
    });
    amont.on("error", (err) => {
      journal({ event: "sortie.erreur", cible: req.url, code: err.code || "erreur" });
      if (!etabli && !client.destroyed) client.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n");
    });
    client.on("error", () => amont.destroy());
    amont.on("close", () => { fermer(); client.destroy(); });
    client.on("close", () => { fermer(); amont.destroy(); });
  });

  serveur.on("clientError", (_err, sock) => { if (sock.writable) sock.end("HTTP/1.1 400 Bad Request\r\n\r\n"); });
  return serveur;
}

module.exports = { lireListe, lireMaitre, creerProxy, CONNEXIONS_MAX };
