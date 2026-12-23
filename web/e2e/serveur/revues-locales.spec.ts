import { expect, test } from "@playwright/test";
import fs from "node:fs";
import crypto from "node:crypto";
import path from "node:path";

const entetes = () => ({
  Authorization: `Bearer ${fs.readFileSync(path.join(process.env.E2E_ETAT!, "jeton-agent"), "utf8")}`,
});
const fixe = {
  version: 1,
  model: "qwen2.5-coder:7b",
  model_digest:
    "dae161e27b0e90dd1856c8bb3209201fd6736d8eb66298e75ed87571486f4364",
  model_origin: "base",
  prompt_version: "ci-review-v1",
};

test("revue consultative : clic, bail, résultat, rechargement et SHA périmé", async ({
  page,
  request,
}, info) => {
  const snapshot = path.join(process.env.E2E_ETAT!, "etat/pull-requests.json");
  const s = JSON.parse(fs.readFileSync(snapshot, "utf8"));
  s.releveLe = new Date().toISOString();
  s.depots[0].ouvertes[0].sha = crypto
    .createHash("sha1")
    .update(info.project.name + info.retry)
    .digest("hex");
  fs.writeFileSync(snapshot, JSON.stringify(s));
  const battement = await request.post("/api/conseiller/battement", {
    headers: entetes(),
    data: {
      version: "test",
      revueCode: { ...fixe, available: true, reason: null },
    },
  });
  expect(battement.ok()).toBe(true);
  await page.goto("/decisions");
  const panneau = page.getByRole("region", { name: "Revue locale de la PR" });
  await expect(panneau.getByText(/modèle de base, non affiné/)).toBeVisible();
  await panneau
    .getByRole("button", { name: "Revue locale", exact: true })
    .click();
  await expect(
    panneau.getByRole("button", { name: "Revue locale en cours…" }),
  ).toBeDisabled();
  const prise = await request.post("/api/conseiller/travail", {
    headers: entetes(),
    data: { genres: ["revue-code"] },
  });
  const travail = await prise.json();
  // Une tête synthétique différente distingue les formats bureau et mobile.
  expect(travail.genre).toBe("revue-code");
  const review = {
    verdict: "REQUEST_CHANGES",
    risk_level: "medium",
    summary: "Une valeur métier incorrecte est introduite.",
    findings: [
      {
        file: "module.py",
        line: 1,
        category: "logic",
        explanation: "La valeur attendue par le contrat est un.",
        suggested_patch:
          "--- a/module.py\n+++ b/module.py\n@@ -1 +1 @@\n-return_value = 2\n+return_value = 1\n",
      },
    ],
  };
  const retour = await request.post("/api/conseiller/resultat", {
    headers: entetes(),
    data: {
      id: travail.id,
      bail: travail.bail,
      resultat: {
        ...travail.charge,
        input_sha256: "c".repeat(64),
        coverage: {
          complete: true,
          visible_ranges: { "module.py": [[1, 1]] },
          omitted_files: [],
        },
        review,
      },
    },
  });
  expect(retour.ok()).toBe(true);
  await expect(
    panneau.getByText("REQUEST_CHANGES", { exact: true }),
  ).toBeVisible();
  await panneau.getByText("module.py:1 · logic", { exact: true }).click();
  await expect(panneau.locator("pre")).toContainText("+return_value = 1");
  await page.reload();
  await expect(
    panneau.getByText("REQUEST_CHANGES", { exact: true }),
  ).toBeVisible();
  s.depots[0].ouvertes[0].sha = "d".repeat(40);
  fs.writeFileSync(snapshot, JSON.stringify(s));
  await page.reload();
  await expect(panneau.getByText(/Résultat périmé/)).toBeVisible();
  await expect(panneau.getByText(/Aucun patch appliqué/)).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath("revue-locale.png"),
    fullPage: true,
  });
});

test("un historique en échec ne bloque pas l'état et un ID disparu est purgé", async ({
  page,
  request,
}) => {
  const b = await request.post("/api/conseiller/battement", {
    headers: entetes(),
    data: {
      version: "test",
      revueCode: { ...fixe, available: true, reason: null },
    },
  });
  expect(b.ok()).toBe(true);
  const cle = "revue-locale:api:example/project:3";
  await page.addInitScript(({ cle }) => localStorage.setItem(cle, "999999"), {
    cle,
  });
  let liberer!: () => void;
  const retenue = new Promise<void>((resolve) => {
    liberer = resolve;
  });
  await page.route("**/api/revues-locales/999999", async (r) => {
    await retenue;
    await r.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ erreur: "échec synthétique de lecture" }),
    });
  });
  await page.goto("/decisions");
  const panneau = page.getByRole("region", { name: "Revue locale de la PR" });
  try {
    await expect(
      panneau.getByRole("button", { name: "Revue locale", exact: true }),
    ).toBeEnabled();
  } finally {
    liberer();
  }
  await expect(panneau.getByRole("alert")).toContainText(
    "temporairement indisponible",
  );
  expect(await page.evaluate((cle) => localStorage.getItem(cle), cle)).toBe(
    "999999",
  );
  await page.unroute("**/api/revues-locales/999999");
  await expect
    .poll(() => page.evaluate((cle) => localStorage.getItem(cle), cle))
    .toBeNull();
  await expect(
    panneau.getByRole("button", { name: "Revue locale", exact: true }),
  ).toBeEnabled();
});
