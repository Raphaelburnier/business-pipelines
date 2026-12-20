import { expect, test, type Page } from "@playwright/test";

// Discuter depuis un run ou une étape (10.5) : le formulaire est prérempli, rien n'est envoyé.
async function preparer(page: Page, avecMission: boolean) {
  await page.route((url) => url.pathname === "/src/mock/source.ts" && !url.searchParams.has("e2e-original"), (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `
        import { sourceMaquette as originale } from "/src/mock/source.ts?e2e-original";
        export function sourceMaquette(options) {
          const source = originale(options);
          return { ...source,
            async run(id) {
              const run = await source.run((await source.runs())[0].id);
              const noeud = run.etapes.find((e) => e.type === "agent").noeud;
              return { ...run, id, projet: "marketing", mission: ${avecMission} ? { id: "m", version: 1, creeLe: run.debut, objectif: "Mission d'essai", criteres: ["Critère"], directives: "", exclusions: "", document: "", empreinte: "0".repeat(64),
                participants: [{ noeud, membre: "camille", nom: "Camille", agent: "essai@1", type: "agent", llm: { via: "claude", model: "sonnet" } }] } : null };
            },
            async ouvrirDiscussion() { window.envois = (window.envois || 0) + 1; throw new Error("envoi inattendu"); },
          };
        }
      `,
    }),
  );
}

test.beforeEach(async ({ context, baseURL }) => {
  const origine = new URL(baseURL!).origin;
  await context.route((url) => url.origin !== origine || /^\/api(?:\/|$)/.test(url.pathname), (route) => route.abort());
});

const envois = (page: Page) => page.evaluate(() => (window as unknown as { envois?: number }).envois ?? 0);

test("discuter avec l'équipe depuis un run : formulaire prérempli, membre absent signalé, rien d'envoyé", async ({ page }) => {
  await preparer(page, true);
  await page.goto("/run/membre-absent");
  await page.getByRole("button", { name: "Discuter avec l'équipe" }).click();
  await expect(page).toHaveURL("/marketing/marketing");
  await expect(page.getByLabel("Objectif du projet")).toHaveValue("Discuter du run membre-absent");
  await expect(page.getByLabel("Premier message")).toHaveValue(/Run membre-absent · pipeline marketing@1 · statut running/);
  await expect(page.getByText("Non sélectionné(s), plus admissible(s) : Membre retiré.")).toBeVisible();
  expect(await envois(page)).toBe(0);
});

test("discuter depuis une étape : son seul membre est coché et le brouillon saisi est conservé", async ({ page }) => {
  await preparer(page, true);
  await page.goto("/marketing/marketing");
  await page.getByLabel("Premier message").fill("Mon brouillon");
  await page.goto("/run/essai");
  const discuter = page.getByRole("button", { name: "Discuter avec Camille" });
  if (!(await discuter.isVisible())) await page.locator(".pl-noeud", { hasText: "Camille" }).first().click();
  await discuter.click();
  await expect(page).toHaveURL("/marketing/marketing");
  await expect(page.getByLabel("Premier message")).toHaveValue("Mon brouillon");
  await expect(page.getByText("Le brouillon déjà saisi a été conservé.")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /Camille/ })).toBeChecked();
  await expect(page.locator('fieldset input[type="checkbox"]:checked')).toHaveCount(1);
  expect(await envois(page)).toBe(0);
});

test("un run sans mission n'affiche aucun bouton de discussion", async ({ page }) => {
  await preparer(page, false);
  await page.goto("/run/essai");
  await expect(page.getByRole("region", { name: "Run", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Discuter avec/ })).toHaveCount(0);
});
