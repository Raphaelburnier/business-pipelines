import { defineConfig, devices } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Un état jetable par passage. La config est relue par chaque processus de test : le dossier
// est créé une fois, puis transmis par l'environnement.
process.env.E2E_ETAT ||= fs.mkdtempSync(path.join(os.tmpdir(), "cockpit-e2e-"));
process.env.E2E_PORT ||= "4611";
const port = process.env.E2E_PORT;
const mutation = process.env.MUTATION_SERVEUR || "aucune";
if (!["aucune", "raccordement"].includes(mutation)) {
  throw new Error(`Mutation serveur inconnue : ${mutation}`);
}
const dansWeb = (chemin: string) => fileURLToPath(new URL(`../../${chemin}`, import.meta.url));

export default defineConfig({
  testDir: ".",
  // Bureau et mobile partagent le serveur et sa base, et un parcours verrouille la base :
  // un seul test à la fois.
  workers: 1,
  fullyParallel: false,
  // Une relance est permise pour diagnostiquer, jamais pour réussir : un test qui ne passe
  // qu'à la relance est marqué instable dans le rapport et fait échouer la commande (20.3).
  // Un test.only oublié ferait passer moins de tests sans le dire : il est refusé.
  retries: 1,
  failOnFlakyTests: true,
  forbidOnly: true,
  reporter: [["list"], ["html", { open: "never", outputFolder: dansWeb(`playwright-report/serveur-${mutation}`) }]],
  outputDir: dansWeb(`test-results/serveur-${mutation}`),
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    serviceWorkers: "block",
    trace: "on",
  },
  projects: [
    { name: "chromium-bureau", use: { ...devices["Desktop Chrome"] } },
    { name: "chromium-mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: "node e2e/serveur/cockpit-temporaire.mjs",
    cwd: dansWeb(""),
    url: `http://127.0.0.1:${port}/api/atelier/catalogue`,
    timeout: 180_000,
    reuseExistingServer: false,
    stdout: "pipe",
    // SIGTERM plutôt que SIGKILL : le lanceur arrête le cockpit et efface l'état temporaire.
    gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
    env: { E2E_ETAT: process.env.E2E_ETAT, E2E_PORT: port, MUTATION_SERVEUR: mutation === "aucune" ? "" : mutation },
  },
});
