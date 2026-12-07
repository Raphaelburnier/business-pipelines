import { expect, test, type Page } from "@playwright/test";

const instant = new Date("2026-09-30T10:00:00Z");
const titreMarketing = "Plan marketing à deux voix";
const ficheMarketing = "/pipelines/marketing";

// Le module d'origine reste la source de données. Chaque scénario adapte une seule méthode.
async function adapterMaquette(page: Page, adaptation: string) {
  await page.route((url) => url.pathname === "/src/mock/source.ts" && !url.searchParams.has("e2e-original"), (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `
        import { sourceMaquette as originale } from "/src/mock/source.ts?e2e-original";
        export function sourceMaquette(options) {
          const source = originale(options);
          return { ...source, ${adaptation} };
        }
      `,
    }),
  );
}

test.beforeEach(async ({ context, page, baseURL }) => {
  if (!baseURL) throw new Error("Adresse locale de la maquette manquante");
  const origine = new URL(baseURL).origin;
  await context.route((url) => url.origin !== origine || /^\/api(?:\/|$)/.test(url.pathname), (route) => route.abort());
  await page.clock.setFixedTime(instant);
});

test("navigation depuis un lien direct vers un pipeline", async ({ page }) => {
  await page.goto(ficheMarketing);
  const fiche = page.getByRole("region", { name: "Fiche du pipeline" });
  await expect(page.getByText("Maquette", { exact: true })).toBeVisible();
  await expect(fiche.getByRole("heading", { name: titreMarketing })).toBeVisible();

  const catalogue = page.getByRole("navigation", { name: "Pipelines enregistrés" });
  await catalogue.getByRole("link", { name: /Construire un SaaS/ }).click();
  await expect(page).toHaveURL("/pipelines/saas-build");
  await expect(fiche.getByRole("heading", { name: "Construire un SaaS" })).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(ficheMarketing);
  await expect(fiche.getByRole("heading", { name: titreMarketing })).toBeVisible();
});

test("relance du catalogue après une erreur de chargement", async ({ page }) => {
  let catalogueDisponible = false;
  await page.exposeFunction("catalogueDisponible", () => catalogueDisponible);
  await adapterMaquette(page, `
    async pipelines() {
      if (!(await window.catalogueDisponible())) throw new Error("Panne simulée du catalogue");
      return source.pipelines();
    }
  `);
  await page.goto(ficheMarketing);

  const erreur = page.getByText("Lecture du catalogue impossible", { exact: true });
  const fiche = page.getByRole("region", { name: "Fiche du pipeline" });
  await expect(erreur).toBeVisible();
  await expect(page.getByText("Panne simulée du catalogue", { exact: true })).toBeVisible();
  await expect(fiche).toBeHidden();

  catalogueDisponible = true;
  await page.getByRole("button", { name: "Réessayer" }).click();
  await expect(fiche.getByRole("heading", { name: titreMarketing })).toBeVisible();
  await expect(erreur).toBeHidden();
});

test("double clic sur le formulaire sans double soumission", async ({ page }) => {
  const question = "Question de recette navigateur\nDeuxième ligne du message synthétique";
  const envois: string[] = [];
  const attente = Promise.withResolvers<void>();
  await page.exposeFunction("enregistrerEnvoi", (texte: string) => {
    envois.push(texte);
    return attente.promise;
  });
  await adapterMaquette(page, `
    async poser(...args) {
      await window.enregistrerEnvoi(args[0]);
      return source.poser(...args);
    }
  `);
  await page.goto("/demander");
  const champ = page.getByRole("textbox", { name: "Question à Cockpit" });
  await champ.fill(question);

  try {
    await page.getByRole("button", { name: "Envoyer" }).dblclick();
    // La première réponse reste suspendue pendant les deux clics.
    await expect(page.getByRole("button", { name: "Envoi…" })).toBeVisible();
  } finally {
    attente.resolve();
  }

  const message = page.getByText("Deuxième ligne du message synthétique", { exact: false });
  await expect(message).toBeVisible();
  expect(envois, "Le formulaire doit appeler la source une seule fois").toEqual([question]);
  await expect(page).toHaveURL("/demander/fil-1");
  await expect(champ).toHaveValue("");
  await page.clock.setFixedTime(new Date(instant.getTime() + 10_000));
  await expect(page.getByText(/Les deux autres runs du jour ont réussi/)).toBeVisible();
});
