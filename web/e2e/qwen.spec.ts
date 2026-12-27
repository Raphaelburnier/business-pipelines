import { expect, test, type Page } from "@playwright/test";

const instant = new Date("2026-12-27T15:00:00Z");
test.beforeEach(async ({ page, context, baseURL }, info) => {
  const origine = new URL(baseURL!).origin;
  await context.route((url) => url.origin !== origine || /^\/api(?:\/|$)/.test(url.pathname), (route) => route.abort());
  await page.clock.setFixedTime(instant);
  if (info.project.name.includes("mobile")) await page.setViewportSize({ width: 360, height: 780 });
});

/** Modifie ce que rend la maquette, comme le ferait l'API. */
const adapter = (page: Page, corps: string) =>
  page.route((url) => url.pathname === "/src/mock/source.ts" && !url.searchParams.has("e2e-original"), (route) => route.fulfill({
    contentType: "text/javascript",
    body: `import { sourceMaquette as originale } from '/src/mock/source.ts?e2e-original';
      export function sourceMaquette(options) { const s = originale(options); return { ...s, ${corps} }; }`,
  }));
const deborde = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

async function demander(page: Page) {
  await page.goto("/demander");
  await page.getByRole("button", { name: "Qwen", exact: true }).click();
  await page.getByRole("textbox", { name: "Question à Qwen" }).fill("Combien de temps attend le verrou ?");
  await page.getByRole("button", { name: "Envoyer", exact: true }).click();
}

test("Qwen réfléchit avec le temps écoulé, puis montre ce qu'il a lu", async ({ page }) => {
  await demander(page);
  await expect(page.getByText("Envoi à Qwen, sur ton PC…")).toBeVisible();
  await page.clock.setFixedTime(new Date(instant.getTime() + 12_000));
  await expect(page.getByText(/Qwen réfléchit depuis 12 s/)).toBeVisible();
  await page.clock.setFixedTime(new Date(instant.getTime() + 25_000));
  const lectures = page.getByRole("region", { name: "Lectures de Qwen" });
  await expect(lectures.getByText("2 lectures")).toBeVisible();
  await lectures.getByText("Voir ce que Qwen a lu").click();
  await expect(lectures.getByText("agent-orchestrator/src/verrou-local.js", { exact: true })).toBeVisible();
  await expect(lectures.getByText("(échec)")).toBeVisible();
  expect(await deborde(page)).toBe(false);
});

for (const [motif, texte] of [["PC indisponible", "Qwen indisponible : PC indisponible."], ["modèle non évalué", "Qwen indisponible : modèle non évalué."],
  ["mémoire de la carte insuffisante", "Qwen indisponible : mémoire de la carte insuffisante."], ["Qwen occupé", "Qwen est occupé."]] as const) {
  test(`Qwen grisé, motif écrit : ${motif}`, async ({ page }) => {
    await adapter(page, `async fils() { return { ...await s.fils(), repondantLocal: { modele: 'qwen', disponible: false, motif: ${JSON.stringify(motif)} } }; }`);
    await page.goto("/demander");
    await expect(page.getByRole("button", { name: "Qwen", exact: true })).toBeDisabled();
    await expect(page.getByText(texte)).toBeVisible();
    await page.getByRole("button", { name: "Claude", exact: true }).click();
    await page.getByRole("textbox", { name: "Question à Claude" }).fill("Et toi ?");
    await expect(page.getByRole("button", { name: "Envoyer", exact: true })).toBeEnabled();
    expect(await deborde(page)).toBe(false);
  });
}

test("Qwen choisi puis perdu : la question reste écrite, l'envoi est bloqué", async ({ page }) => {
  await adapter(page, `async fils() { return { ...await s.fils(), repondantLocal: { modele: 'qwen', disponible: !window.pcPerdu, motif: window.pcPerdu ? 'PC indisponible' : null } }; }`);
  await page.clock.install({ time: instant });
  await page.goto("/demander");
  await page.getByRole("button", { name: "Qwen", exact: true }).click();
  const champ = page.getByRole("textbox", { name: "Question à Qwen" });
  await champ.fill("Encore là ?");
  await expect(page.getByRole("button", { name: "Envoyer", exact: true })).toBeEnabled();
  await page.evaluate(() => { (window as unknown as { pcPerdu: boolean }).pcPerdu = true; });
  await page.clock.runFor(8_000);
  await expect(page.getByText("Qwen indisponible : PC indisponible.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Envoyer", exact: true })).toBeDisabled();
  await expect(champ).toHaveValue("Encore là ?");
});

test("désactivé sur le cockpit, Qwen disparaît et le choix retenu ne bloque rien", async ({ page }) => {
  await adapter(page, "async fils() { const { repondantLocal, ...l } = await s.fils(); return l; }");
  await page.addInitScript((le) => localStorage.setItem("cockpit:brouillon:demander:agent", JSON.stringify({ valeur: "qwen", le })), instant.getTime());
  await page.goto("/demander");
  await expect(page.getByRole("textbox", { name: "Question à Cockpit" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Qwen", exact: true })).toHaveCount(0);
});

test("réponse longue, chemins sans espace et échec tiennent dans l'écran", async ({ page }) => {
  const chemin = "business-pipelines/web/src/composants/" + "SousDossierAuNomInterminable/".repeat(8) + "Fichier.tsx";
  await adapter(page, `...(() => { const pire = (f) => f && ({ ...f, messages: f.messages.flatMap((m) => m.role !== 'assistant' ? [m] : [
      { ...m, statut: 'complete', contenu: 'Une réponse longue. '.repeat(400) + ${JSON.stringify(chemin)}, local: { modele: 'qwen', dureeMs: 239000,
        lectures: Array.from({ length: 8 }, () => ({ nom: 'Read', cible: ${JSON.stringify(chemin)}, ok: true, ms: 5 })), depots: [{ id: 'business-pipelines', sha: 'a'.repeat(40) }] } },
      { ...m, id: 'echec', statut: 'failed', contenu: "Qwen n'a pas répondu : PC perdu pendant la réponse : rien reçu en 5 minutes." }]) });
    return { async poser(...a) { return pire(await s.poser(...a)); }, async fil(id) { return pire(await s.fil(id)); } }; })()`);
  await demander(page);
  const lectures = page.getByRole("region", { name: "Lectures de Qwen" });
  await expect(lectures).toHaveCount(1);
  await lectures.getByText("Voir ce que Qwen a lu").click();
  await expect(page.getByText(/rien reçu en 5 minutes/)).toBeVisible();
  expect(await deborde(page)).toBe(false);
  expect(await lectures.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(false);
});
