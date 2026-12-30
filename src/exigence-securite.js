// L'exigence « revue-securite » d'une spec, traduite en critère jugé et en consigne écrite.
// Les anciens objectifs de la feuille de route, retirée au profit des notes de tâche du vault,
// sont refusés au plan comme au départ : leur cadrage n'existe plus.
const CRITERE_SECURITE = "Les contrôles d'accès, les entrées invalides et la non-régression du changement sont vérifiés et documentés par des preuves ; la revue de sécurité indépendante est favorable.";
const CONTROLE = "Sensibilité vérifiée par l'orchestrateur :\nRevue de sécurité supplémentaire demandée par l'utilisateur.";
const ANCIEN = "Cet objectif vient de l'ancienne feuille de route : le lancer depuis sa note, dans l'onglet Tâches du Planning.";

function refuserAncienObjectif(contexte = {}) {
  if (Object.hasOwn(contexte, "_roadmapObjective") || Object.hasOwn(contexte, "_taskBoardObjective")) throw new Error(ANCIEN);
}

function cadrerSensibilite(spec) {
  refuserAncienObjectif(spec.contexte);
  if (!spec.exigences.includes("revue-securite")) return spec;
  return { ...spec, criteres: [...new Set([...spec.criteres, CRITERE_SECURITE])],
    document: spec.document.includes(CONTROLE) ? spec.document : `${spec.document}\n\n${CONTROLE}` };
}

/** Un départ mis en file avant le retrait de la feuille ne part plus sans son cadrage. */
function verifierDepartMission(mission) {
  const m = mission?.resolution?.spec?._mission;
  if (m?.objectifFeuille || m?.taskBoardObjective) throw new Error(ANCIEN);
}

module.exports = { CRITERE_SECURITE, refuserAncienObjectif, cadrerSensibilite, verifierDepartMission };
