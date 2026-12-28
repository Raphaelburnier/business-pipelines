import type { EtatObservation } from "../donnees/observation";

export function observationMaquette(maintenant: number): EtatObservation {
  const le = new Date(maintenant - 40 * 60_000).toISOString();
  const calculeeLe = new Date(maintenant).toISOString();
  const livraison = { cle: "l", titre: "cockpit 1b06091 · moteur 19d66f2 · registre 15b3c3d", part: false, motifs: ["clic exigé : cockpit : docker-compose.yaml"], reserves: ["copie contrôlée de la base avant le départ"], premierLe: le, partiraitLe: null };
  const fusion = { cle: "f", titre: "business-pipelines#412 feat(chat): cite les sources", url: "https://github.com/Raphaelburnier/business-pipelines/pull/412", part: true, motifs: [], reserves: ["revue de sécurité séparée, à créer en phase 3"], premierLe: le, partiraitLe: le };
  return { livraison: { calculeeLe, decision: livraison, journal: [livraison] }, fusion: { calculeeLe, decisions: [fusion], journal: [fusion] } };
}
