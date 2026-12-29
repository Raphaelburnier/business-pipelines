const path = require("node:path");
const fs = require("node:fs");
const { spawn } = require("node:child_process");
const contrat = require("./revue-locale");
// Réglages du PC uniquement : le travail ne fournit jamais programme, endpoint ou chemin.
function creerClient({
  python,
  tokenizer,
  programme = path.join(__dirname, "revue-locale/client.py"),
  spawnImpl = spawn,
} = {}) {
  const configure = [python, tokenizer, programme].every(
    (p) => typeof p === "string" && path.isAbsolute(p) && fs.existsSync(p),
  );
  async function executer(charge = null) {
    if (!configure) throw new Error("Client de revue locale non configuré.");
    if (charge) contrat.charge(charge);
    return new Promise((resolve, reject) => {
      const child = spawnImpl(
        python,
        [programme, "--tokenizer", tokenizer, ...(charge ? [] : ["--status"])],
        { stdio: ["pipe", "pipe", "ignore"], detached: true, shell: false },
      );
      const morceaux = [];
      let taille = 0;
      let fini = false;
      const terminer = (err, result) => {
        if (fini) return;
        fini = true;
        clearTimeout(timer);
        if (err) {
          if (child.pid) {
            try {
              process.kill(-child.pid, "SIGKILL");
            } catch {}
          }
          reject(err);
        } else resolve(result);
      };
      const timer = setTimeout(
        () => terminer(new Error("Revue locale expirée.")),
        charge ? 220000 : 8000,
      );
      child.on("error", () =>
        terminer(new Error("Client de revue locale indisponible.")),
      );
      child.stdin.on("error", () =>
        terminer(new Error("Client de revue locale indisponible.")),
      );
      child.stdout.on("data", (chunk) => {
        taille += chunk.length;
        if (taille > 160000)
          terminer(new Error("Résultat de revue trop volumineux."));
        else morceaux.push(chunk);
      });
      child.on("close", (code) => {
        if (code !== 0) {
          let message;
          try {
            message = JSON.parse(
              Buffer.concat(morceaux).toString("utf8"),
            ).erreur;
          } catch {}
          return terminer(new Error(contrat.erreurPublique(message)));
        }
        try {
          terminer(null, JSON.parse(Buffer.concat(morceaux).toString("utf8")));
        } catch {
          terminer(new Error("Résultat de revue invalide."));
        }
      });
      child.stdin.end(charge ? JSON.stringify(charge) : "");
    });
  }
  return {
    configure,
    etat: async () => {
      if (!configure) return null;
      try {
        return contrat.capacite(await executer());
      } catch {
        return {
          ...contrat.FIXE,
          available: false,
          reason: "Client ou Ollama indisponible.",
        };
      }
    },
    revoir: async (charge) => contrat.resultat(await executer(charge), charge),
  };
}
module.exports = { creerClient };
