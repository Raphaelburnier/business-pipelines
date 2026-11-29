# 19.2 : preuves de refus des trois régressions du cockpit

Résumé : les contrôles détectent les trois familles d'erreurs retenues en 19.1.
Six mutations isolées sortent en échec sur le test attendu, puis les six
restaurations réussissent. L'absence du front construit est également refusée.
La suite serveur complète, les 101 tests front et le build passent. La PR #330 est
fusionnée après CI verte et revue approuvée ; 19.2 est clos et le lot 19 archivé.

## Version et périmètre

Les preuves ont été rejouées le 29 novembre 2026 sur l'implémentation
`b02ebea3e25a6884a7a9f5ab7fc1a6c6fe12018e`, issue de `36c9b81`.
Le [cadrage de 19.1](CADRAGE-erreurs-cockpit-19-1.md) reste la référence.
L'accord explicite du 28 novembre autorise l'implémentation de 19.2 en parallèle.

La [PR #330](https://github.com/Raphaelburnier/business-pipelines/pull/330) est
fusionnée le 29 novembre à 11:25:08 UTC en
`0d9330c4c5377b904ef9bbe3ed0ae3ce566da956`. Son arbre Git est identique à celui
de la tête `15a32b0913f04f9fe33446844149097024eb4378`, vérifiée par la
[CI complète](https://github.com/Raphaelburnier/business-pipelines/actions/runs/46255713005)
et la [revue approuvée sans constat](https://github.com/Raphaelburnier/business-pipelines/actions/runs/46255712828).
Entre l'implémentation `b02ebea` rejouée et cette tête, seuls ce rapport et le suivi
de la feuille ont changé ; les sources et tests ont les mêmes empreintes. Les
preuves locales restent rattachées à leur commit réellement vérifié.

Changements :

- Le test des deux constructions de mission compare séparément chaque sortie aux
  critères canoniques et au critère supplémentaire, au but du lot et au détail
  complet, avec un marqueur après le caractère 1 100.
- Les tests HTTP comparent les adresses connues du Planning à la même entrée HTML,
  avec le type de contenu et l'absence de cache. L'adresse inconnue reste en 404.
  Le mode `--front-construit` impose HTTP 200 et refuse de commencer sans build.
- Les réponses GitHub simulées couvrent 100 000/100 001 octets par source, dont de
  l'UTF-8 multioctet, et 500 000/500 001 octets cumulés avant/après. Les tests
  vérifient aussi les raisons des refus de patch incomplet.
- Le groupe CI qui construit déjà le front rejoue ensuite les tests HTTP en mode
  strict. Les autres groupes ne reconstruisent pas le front.

Le code servi, les API, le préparateur de revue et les seuils de fusion ne sont pas
modifiés. Les changements volontairement fautifs n'existent que dans une copie
temporaire ; aucune commande de production ou de fournisseur de modèle n'est émise.

## Verification

Commandes réussies pendant la reprise :

```sh
npm test
npm --prefix web test
npm --prefix web run build
node test/cockpit-routes.test.js --front-construit
node bin/valider-feuille.js --base origin/main
```

`npm test` termine en code 0 sur la suite serveur complète. Vitest termine avec
101 tests réussis sur 24 fichiers. Le build inclut la compilation TypeScript.
Les six tests du vrai serveur HTTP réussissent avec le front construit, une base
temporaire et des services simulés.

Dans la CI, les suites serveur sont les commandes de `npm test`, distribuées par
`bin/tests-groupe.js`. Le front est vérifié par `npm run web:test` (TypeScript et
Vitest), puis construit avec `npm run build` depuis `web`. La commande HTTP stricte
est exactement celle utilisée ci-dessus. Le script de preuve cible les fichiers
de test concernés pour isoler la cause de chaque refus ; ces mêmes tests restent
dans les suites CI complètes.

## Recette des controles

Le script versionné `test/fixtures/prouver-regressions-19-2.js` copie les fichiers
suivis dans un dossier temporaire et réutilise les dépendances installées ainsi
que le build. Les commandes suivantes ont d'abord réussi dans cette copie :

```sh
npm --prefix web test -- src/avenir/AVenir.test.ts
node --test test/github-review.test.js
node test/cockpit-routes.test.js --front-construit
```

Chaque mutation est appliquée seule. Le script exige le test fautif attendu,
écarte les erreurs d'import, d'installation ou de syntaxe, restaure le fichier
dans un bloc `finally`, puis réexécute la même commande.

| Famille et contre-exemple appliqué | Résultat attendu observé | Code fautif / restauré |
| --- | --- | --- |
| O7 : retirer le premier critère du résultat d'Attribuer | Échec de « Attribuer conserve les critères canoniques… » | 1 / 0 |
| O7 : tronquer le document commun à 950 caractères | Échec de « Calendrier conserve les critères canoniques… » ; le détail complet est exigé pour les deux trajets | 1 / 0 |
| O8 : retirer `taches` de la règle des sous-onglets du serveur copié | `/taskboard/taches` renvoie 404 au lieu du 200 attendu | 1 / 0 |
| Revue : neutraliser la concordance entre patch et compteurs de lignes | Le test de diff incomplet refuse l'admission erronée | 1 / 0 |
| Revue : neutraliser la borne de taille d'une source | Le test refuse l'admission erronée de 100 001 octets | 1 / 0 |
| Revue : neutraliser la borne cumulée | Le test refuse l'admission erronée de 500 001 octets | 1 / 0 |

Un contrôle supplémentaire retire temporairement `web/dist/index.html` dans la
copie : le mode strict sort en code 1 avec « Front construit requis ». Après
restauration, les six tests HTTP passent en code 0. Une réussite fondée seulement
sur le comportement 503 n'est donc pas acceptée dans ce mode.

Les SHA-256 des sources et tests concernés sont comparés avant/après. Le résultat
final confirme la restauration de la copie et l'identité des sources d'origine.
La copie temporaire est supprimée ; les journaux et résultats restent dans le
dossier de preuves choisi par l'appelant.

## Reproduire

Prérequis : Node 22, dépendances du cockpit et du front installées, front construit
depuis cette révision, fichiers suivis commités. Choisir un dossier vide et durable
pour les résultats, hors d'un répertoire temporaire :

```sh
npm --prefix web run build
node test/fixtures/prouver-regressions-19-2.js .preuves-19-2/rejeu
```

Le script conserve un journal par commande et un résultat `preuves.json` avec le
commit vérifié, les empreintes et les mutations exactes. Il refuse d'écraser des
preuves précédentes. Ces fichiers de travail ne sont pas publiés automatiquement :
les traces d'erreur peuvent contenir les chemins du poste.

Les preuves du premier passage du 28 novembre étaient restées dans un répertoire
temporaire et ont disparu après interruption. Les résultats rapportés ici sont
ceux du rejeu complet du 29, après correction du lecteur de résultats HTTP du
script de preuve. Le script, le présent rapport et les changements de tests sont
versionnés pour rendre cette vérification rejouable.

## Cloture

La fusion et l'identité de la version intégrée sont vérifiées. Le suivi de 19.2
passe à `fait`, phase `clos`, sans attente, avec ses preuves de vérification,
recette et fusion. Le lot 19, entièrement fait, passe dans la feuille d'archive.
Les deux étapes restent hors catalogue et ne peuvent pas être réattribuées.
La recette présentée est celle des contrôles
de test, exécutés sur une copie et un serveur temporaire ; elle ne modifie pas
l'application de production. Aucun besoin de recette d'une API modifiée n'est
introduit par ce changement.

Le fichier sensible `.github/workflows/ci.yml` fait partie de la PR #330 dont la
fusion est constatée ci-dessus. Aucun seuil, workflow de fusion ou instantané de sensibilité n'a été
assoupli. Les autres étapes et cadrages de la feuille sont conservés ; aucune
livraison NAS n'a été effectuée par cette session.
