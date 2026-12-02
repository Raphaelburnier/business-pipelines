# Pont entre le cockpit et le service de décision du harness

Statut : Raphaël a validé en session le 2 décembre 2026 le service du harness et la
préparation de l'étape 21.1. Le code du cockpit attend une place sous le plafond de 18.11 et
n'est pas écrit.

## Objectif

La barre de recherche du cockpit envoie le texte tapé à un service de décision et reçoit,
en quelques millisecondes, l'action probable à proposer sous forme de carte (redémarrer un
pod, basculer l'arrêt d'urgence du harness, retour arrière). Aucun modèle génératif
n'intervient.

## Contrat

- Le service est celui du dépôt local `harness` (FastAPI, lié à l'interface du tailnet,
  jamais à internet). Il n'est pas dans un dépôt GitHub : cette page fait référence.
- `POST /decide` : corps `{ "text", "question", "min_confidence" }` (`min_confidence` entre
  0 et 1, défaut 0,8), réponse `{ "score", "confidence", "provider", "actionable" }`.
- `GET /killswitch` : `{ "active": bool }`, lecture seule. Aucune route ne modifie cet
  état : seul un humain édite `config/kill_switch.json` du harness.
- L'arrêt d'urgence du harness est distinct de la pause et de l'annulation de runs du
  cockpit (`SPEC-arret-urgence.md`). Le premier bloque les actions décidées par un score, les
  seconds contrôlent les runs du moteur. Ne pas les fusionner.
- Le cockpit appelle le service depuis son serveur, jamais depuis le navigateur. Il garde la
  liste des cartes d'action et leurs questions fixes, envoie une requête par carte
  candidate et affiche la carte au meilleur score si `actionable` est vrai.
- Une carte n'exécute rien toute seule : l'action passe par un clic humain, comme les
  fusions et les livraisons.

## Valeurs par défaut et cas limites

- Fournisseur `mock` (clé du fournisseur absente) : le cockpit affiche un badge
  « simulation » et aucune carte, puisque `actionable` est toujours faux. Le score du mock
  vient d'un hachage et ne reflète aucun sens.
- Service injoignable, arrêt actif ou délai de 500 ms dépassé : repli sur la recherche
  textuelle actuelle, avec un message explicite.
- L'objectif de plus de 95 % de précision entre cartes ne se mesure qu'avec le vrai
  fournisseur, dont l'interface n'est pas connue à ce jour. Cette étape ne le mesure pas.

## Ordre de mise en œuvre

1. Service `/decide` et `/killswitch` dans le harness (fait, testé, local).
2. Étape 21.1 : client serveur, barre de recherche, badge, repli, tests ; une PR du cockpit.
3. Mesure de confusion et seuil de confiance, quand l'interface du fournisseur sera connue.
