import { defineConfig, devices } from "@playwright/test";
import { fileURLToPath } from "node:url";

const adresse = "http://127.0.0.1:4175";
const dansWeb = (chemin: string) => fileURLToPath(new URL(`../${chemin}`, import.meta.url));
const mutation = process.env.MUTATION_MAQUETTE || "aucune";
if (!["aucune", "navigation", "soumission"].includes(mutation)) {
  throw new Error(`Mutation maquette inconnue : ${mutation}`);
}

export default defineConfig({
  testDir: ".",
  // Les parcours sur le vrai serveur ont leur propre config (serveur/playwright.config.ts).
  testIgnore: "serveur/**",
  workers: 2,
  // Une relance est permise pour diagnostiquer, jamais pour réussir : un test qui ne passe
  // qu'à la relance est marqué instable dans le rapport et fait échouer la commande (20.3).
  // Un test.only oublié ferait passer moins de tests sans le dire : il est refusé.
  retries: 1,
  failOnFlakyTests: true,
  forbidOnly: true,
  reporter: [["list"], ["html", { open: "never", outputFolder: dansWeb(`playwright-report/${mutation}`) }]],
  outputDir: dansWeb(`test-results/${mutation}`),
  use: {
    baseURL: adresse,
    serviceWorkers: "block",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "chromium-bureau", use: { ...devices["Desktop Chrome"] } },
    { name: "chromium-mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: "npm run dev -- --config e2e/vite.config.ts --host 127.0.0.1 --port 4175 --strictPort",
    cwd: dansWeb(""),
    url: adresse,
    env: { VITE_SOURCE: "maquette", MUTATION_MAQUETTE: mutation === "aucune" ? "" : mutation },
  },
});
