import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { QuotasAccueil } from './VueEnsemble';
import type { Usage } from '../types';

const maintenant = Date.parse('2026-12-03T18:00:00Z');
const reset = '2026-12-03T22:00:00Z';
const mesure = {
  runsActifs: 0, coutEquivalentJourUsd: 0, coutEquivalentMoisUsd: 0,
  quota: { cinqHeures: null, septJours: null, fournisseurs: {
    claude: { restant: 17, observeLe: new Date(maintenant).toISOString(), fenetres: [
      { id: 'five_hour', utilisation: 83, restant: 17, reinitialisation: reset },
      { id: 'seven_day', utilisation: 29, restant: 71, reinitialisation: '2026-12-09T03:00:00Z' },
    ] },
    codex: { restant: 38, observeLe: new Date(maintenant).toISOString(), fenetres: [
      { id: 'primary', utilisation: 62, restant: 38, reinitialisation: reset },
      { id: 'secondary', utilisation: 10, restant: 90, reinitialisation: '2026-12-10T18:00:00Z' },
    ] },
  } },
} satisfies Usage;
const afficher = (usage: Usage | null, instant = maintenant) => renderToStaticMarkup(createElement(QuotasAccueil, { usage, maintenant: instant, aller: () => {} }));

it('affiche les deux fenêtres de chaque compte, même sans run, avec consommation antérieure et reset', () => {
  const html = afficher(mesure);
  for (const libelle of ['Quota Claude · 5 h', 'Quota Claude · semaine', 'Quota Codex · 5 h', 'Quota Codex · semaine']) expect(html).toContain(libelle);
  for (const valeur of [83, 29, 62, 10]) expect(html).toContain(`${valeur} %`);
  expect(html).toContain('consommés');
  expect(html).toContain('remise à zéro le');
  expect(html).toContain('10.12');
});

it('distingue quota nul, fenêtre absente et fournisseur inconnu', () => {
  const usage = structuredClone(mesure);
  usage.quota.fournisseurs.codex.fenetres = [{ id: 'primary', utilisation: 0, restant: 100, reinitialisation: reset }];
  let html = afficher(usage);
  expect(html).toContain('0 %');
  expect(html.match(/aucune mesure récente/g)).toHaveLength(1);
  html = afficher({ ...usage, quota: { ...usage.quota, fournisseurs: { claude: usage.quota.fournisseurs.claude, codex: null } } });
  expect(html.match(/aucune mesure récente/g)).toHaveLength(2);
  expect(afficher(null).match(/aucune mesure récente/g)).toHaveLength(4);
});

it('masque les relevés périmés, futurs et les fenêtres déjà réinitialisées', () => {
  expect(afficher(mesure, maintenant + 16 * 60_000).match(/aucune mesure récente/g)).toHaveLength(4);
  expect(afficher(mesure, maintenant - 1).match(/aucune mesure récente/g)).toHaveLength(4);
  const usage = structuredClone(mesure);
  usage.quota.fournisseurs.codex.fenetres[0]!.reinitialisation = new Date(maintenant).toISOString();
  expect(afficher(usage).match(/aucune mesure récente/g)).toHaveLength(1);
});

it('prend la consommation la plus haute en présence de plusieurs sources du même compte', () => {
  const usage = structuredClone(mesure);
  usage.quota.fournisseurs.codex.fenetres.push({ id: 'primary', utilisation: 74, restant: 26, reinitialisation: reset });
  const html = afficher(usage);
  expect(html).toContain('74 %');
  expect(html).not.toContain('62 %');
});
