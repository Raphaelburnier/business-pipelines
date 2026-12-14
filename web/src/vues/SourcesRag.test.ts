import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { SourcesRag } from './SourcesRag';
import type { MessageChat } from '../types';

describe('citations documentaires', () => {
  it('affiche les preuves et traite un extrait hostile comme texte', () => {
    const rag: NonNullable<MessageChat['rag']> = { version: 1, etat: 'partiel', avertissements: ['Référence R99 inconnue.'], sources: [{
      repere: 'R1', id_note: 'agentic-os:reprise.md', vault: 'agentic-os', chemin: 'reprise.md', titre: 'Reprise', theme: '11-agentic-os', section: 'Quota',
      ligne_debut: 4, ligne_fin: 8, generation: 'g1', indexe_le: '2020-01-01T00:00:00Z', origine: 'recherche', ouvrir: 'obsidian://open?vault=Agentic+OS&file=reprise.md', extrait: '<script>agir()</script>',
    }] };
    const html = renderToStaticMarkup(createElement(SourcesRag, { rag, contenu: 'Voir [R1] et [R99]' }));
    expect(html).toContain('lignes 4 à 8'); expect(html).toContain('index ancien');
    expect(html).toContain('citée'); expect(html).toContain('Référence R99 inconnue.');
    expect(html).not.toContain('<script>'); expect(html).toContain('&lt;script&gt;');
    expect(html.match(/<a /g)).toHaveLength(1);
  });
});
