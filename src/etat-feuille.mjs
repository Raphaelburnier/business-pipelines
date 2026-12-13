// État de la feuille de route pour une session qui reprend le travail : ce qui est
// réellement attribuable, la cadence 18.11 et les statuts qu'une fusion a périmés.
// Pourquoi : le 13 décembre, 20.1 et 18.12 restaient en « fusion attendue » deux jours
// après la fusion de leur PR, et le tri des étapes attribuables se refaisait à la main.
import { creerCadreur } from './cadrage-lots.mjs';

// Décision 18.11 : au plus trois étapes en développement en même temps.
export const PLAFOND_DEVELOPPEMENT = 3;

const RE_URL_PR = /https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/g;
const RE_NUMERO_PR = /(?<![\w&/#])#(\d{1,6})\b/g;

/** Les PR citées par un texte : URL complètes, ou « #N » pour le dépôt par défaut. */
export function referencesPr(texte, depotParDefaut) {
  if (typeof texte !== 'string') return [];
  const refs = [];
  for (const [, depot, n] of texte.matchAll(RE_URL_PR)) refs.push({ depot, numero: Number(n) });
  for (const [, n] of texte.replace(RE_URL_PR, '').matchAll(RE_NUMERO_PR)) refs.push({ depot: depotParDefaut, numero: Number(n) });
  const vues = new Set();
  return refs.filter((r) => { const k = cle(r); return !vues.has(k) && vues.add(k); });
}

export const cle = ({ depot, numero }) => `${depot}#${numero}`;

/**
 * Classe les étapes et défauts de la feuille assemblée, avec la même règle que le cockpit.
 * @param {any} feuille feuille assemblée (assemblerFeuille)
 * @param {any[]} catalogue objectifs.json
 * @param {string} depotParDefaut dépôt d'une référence « #N »
 */
export function etatFeuille(feuille, catalogue, depotParDefaut) {
  const { index, admis } = creerCadreur(feuille, catalogue);
  const etat = { developpement: [], attribuables: [], horsCatalogue: [], attenteDependance: [], sansCadrage: [], defautsSansCadrage: [], fusionsAttendues: [] };
  for (const [id, { etape, lot }] of index) {
    if (etape.statut === 'a-faire') {
      if (!etape.cadrage) { (lot ? etat.sansCadrage : etat.defautsSansCadrage).push(id); continue; }
      const manquantes = etape.cadrage.dependances.filter((d) => index.get(d).etape.statut !== 'fait');
      if (manquantes.length) etat.attenteDependance.push({ id, manquantes });
      else (admis.has(id) ? etat.attribuables : etat.horsCatalogue).push(id);
    }
    const phase = etape.suivi?.phase;
    if (phase === 'developpement') etat.developpement.push(id);
    if (phase === 'fusion-attendue') {
      const textes = [etape.suivi.attente, ...etape.suivi.preuves.map((p) => p.reference)];
      etat.fusionsAttendues.push({
        id,
        prs: referencesPr(textes.filter(Boolean).join('\n'), depotParDefaut),
        fusionConsignee: etape.suivi.preuves.some((p) => p.type === 'fusion'),
      });
    }
  }
  return etat;
}

/**
 * Confronte les étapes en « fusion attendue » à l'état réel de leurs PR.
 * @param {ReturnType<typeof etatFeuille>['fusionsAttendues']} fusionsAttendues
 * @param {Map<string, 'OPEN'|'CLOSED'|'MERGED'|null>} etatsPr null : état illisible
 */
export function statutsPerimes(fusionsAttendues, etatsPr) {
  const perimes = [], nonVerifies = [];
  for (const { id, prs, fusionConsignee } of fusionsAttendues) {
    if (fusionConsignee) { perimes.push({ id, raison: 'preuve de fusion déjà consignée : passer à recette-attendue ou clos' }); continue; }
    if (!prs.length) { nonVerifies.push({ id, raison: 'aucune PR citée dans l\'attente ni dans les preuves' }); continue; }
    const etats = prs.map((r) => etatsPr.get(cle(r)) ?? null);
    const libelles = prs.map(cle).join(', ');
    if (etats.includes(null)) nonVerifies.push({ id, raison: `état illisible pour ${libelles}` });
    else if (etats.every((e) => e === 'MERGED')) perimes.push({ id, raison: `toutes les PR citées sont fusionnées (${libelles}) : vérifier, puis passer à recette-attendue ou clos` });
    else if (!etats.includes('OPEN') && etats.includes('CLOSED')) perimes.push({ id, raison: `${libelles} fermée sans fusion : citer la PR qui la remplace ou rouvrir l'étape` });
  }
  return { perimes, nonVerifies };
}
