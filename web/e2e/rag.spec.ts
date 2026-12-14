import { expect, test, type Page } from '@playwright/test';

const instant = new Date('2026-12-13T20:00:00Z');
test.beforeEach(async ({ page, context, baseURL }, info) => {
  const origin = new URL(baseURL!).origin;
  await context.route((url) => url.origin !== origin || /^\/api(?:\/|$)/.test(url.pathname), (route) => route.abort());
  await page.clock.setFixedTime(instant);
  if (info.project.name.includes('mobile')) await page.setViewportSize({ width: 390, height: 844 });
});
async function demander(page: Page) {
  await page.goto('/demander');
  await page.getByRole('checkbox', { name: 'Expliquer un run avec mes notes' }).check();
  await page.getByRole('combobox', { name: 'Run à expliquer' }).selectOption({ index: 1 });
  await page.getByRole('textbox', { name: 'Question à Cockpit' }).fill('Pourquoi ce run attend-il ?');
  await page.getByRole('button', { name: 'Envoyer', exact: true }).click();
  await page.clock.setFixedTime(new Date(instant.getTime() + 30_000));
}
test('le parcours documentaire affiche les citations et leur extrait', async ({ page }) => {
  await demander(page);
  const sources = page.getByRole('region', { name: 'Sources documentaires' });
  await expect(sources).toBeVisible();
  await sources.getByText(/\[R1\] Reprendre un run/).click();
  await expect(sources.getByText(/lignes 3 à 6/)).toBeVisible();
  await expect(sources.getByText('La décision est prise par l’opérateur depuis le cockpit.')).toBeVisible();
  await expect(sources.getByRole('link', { name: 'Ouvrir dans Obsidian' })).toHaveAttribute('href', /^obsidian:\/\//);
  await expect(page.getByRole('button', { name: 'Envoyer', exact: true })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
test('un PC absent laisse un avertissement et aucune citation inventée', async ({ page }) => {
  await page.route((url) => url.pathname === '/src/mock/source.ts' && !url.searchParams.has('e2e-original'), (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `import { sourceMaquette as originale } from '/src/mock/source.ts?e2e-original';
      const modifier = (f) => f && ({ ...f, messages: f.messages.map(m => m.role === 'assistant' ? { ...m, statut: 'complete', contenu: 'Le run attend une décision. La recherche documentaire est indisponible.', rag: { version: 1, etat: 'indisponible', avertissements: ['Le PC ne répond pas.'], sources: [] } } : m) });
      export function sourceMaquette(options) { const s = originale(options); return { ...s, async poser(...args) { return modifier(await s.poser(...args)); }, async fil(id) { return modifier(await s.fil(id)); } }; }`,
  }));
  await demander(page);
  const sources = page.getByRole('region', { name: 'Sources documentaires' });
  await expect(sources.getByText('Le PC ne répond pas.')).toBeVisible();
  await expect(sources.getByRole('link')).toHaveCount(0);
});
