// Exemple jetable pour la recette de la revue locale (23.1). Fin de recette.
function moyenne(valeurs) {
  if (valeurs.length === 0) return 0;
  let somme = 0;
  for (let i = 0; i < valeurs.length; i += 1) {
    somme += valeurs[i];
  }
  return somme / valeurs.length;
}

module.exports = { moyenne };
