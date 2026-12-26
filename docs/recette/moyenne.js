// Exemple jetable pour la recette de la revue locale (23.1).
function moyenne(valeurs) {
  let somme = 0;
  for (let i = 0; i <= valeurs.length; i += 1) {
    somme += valeurs[i];
  }
  return somme / valeurs.length;
}

module.exports = { moyenne };
