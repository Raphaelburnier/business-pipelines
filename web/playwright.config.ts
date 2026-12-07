import { defineConfig, devices } from "@playwright/test";

const adresse = "http://127.0.0.1:4175";
const mutation = process.env.MUTATION_MAQUETTE || "aucune";
if (!["aucune", "navigation", "soumission"].includes(mutation)) {
  throw new Error(`Mutation maquette inconnue : ${mutation}`);
}

export default defineConfig({
  testDir: "./e2e",
  workers: 2,
  retries: 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: `playwright-report/${mutation}` }]],
  outputDir: `test-results/${mutation}`,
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
    command: "vite --config e2e/vite.config.ts --host 127.0.0.1 --port 4175 --strictPort",
    url: adresse,
    env: { VITE_SOURCE: "maquette", MUTATION_MAQUETTE: mutation === "aucune" ? "" : mutation },
  },
});
