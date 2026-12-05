# Pont entre le cockpit et le service de décision du harness

Statut : Raphaël a validé le 2 décembre 2026 le service du harness et la préparation de
l'étape 21.1. Le 4 décembre, il a validé le fournisseur Ollama local, le délai de 3 s, la
barre de recherche des runs et les quatre cartes ci-dessous. L'étape 21.1 est en
développement.

## Objectif

La barre de recherche de la liste des runs envoie le texte tapé au service de décision et
reçoit, en quelques secondes, l'action probable à proposer sous forme de carte. La carte ouvre
l'écran où cette action existe déjà ; aucune ne s'exécute d'elle-même.

## Contrat

- Le service est celui du dépôt local `harness` (FastAPI). Il n'est pas dans un dépôt
  GitHub : cette page fait référence. Il tourne dans la WSL du PC sur `127.0.0.1:8765`.
  La WSL est en NAT et ne porte pas l'adresse tailnet du PC : c'est `tailscale serve` côté
  Windows (`--tcp 8765` vers `localhost:8765`) qui le rend joignable sur le tailnet, jamais
  sur internet. Windows atteint la WSL par `localhost`, vérifié le 5 décembre.
- Le cockpit le trouve par la variable `HARNESS_URL` (par exemple
  `http://<nom tailnet du PC>:8765`). Sur le NAS, elle s'écrit dans `specs/compose.env` ;
  `deploy.sh` la lit par motif strict (http ou https, hôte, port, rien d'autre), sans
  sourcer le fichier, et le compose la transmet au seul service `cockpit`. L'adresse du
  PC reste sur le NAS, hors du dépôt public. Absente ou hors motif, la variable est vide :
  la fonction est éteinte et la recherche reste celle d'aujourd'hui.
- `POST /decide` : corps `{ "text", "question", "min_confidence" }` (`min_confidence` entre
  0 et 1, défaut 0,8), réponse `{ "score", "confidence", "provider", "actionable" }`. Le
  harness répond 503 quand son fournisseur ne répond pas.
- `GET /killswitch` : `{ "active": bool }`, lecture seule. Aucune route ne modifie cet
  état : seul un humain édite `config/kill_switch.json` du harness. Comme le harness, le
  cockpit ne tient l'arrêt pour levé que sur un `false` explicite.
- L'arrêt d'urgence du harness est distinct de la pause et de l'annulation de runs du
  cockpit (`SPEC-arret-urgence.md`). Le premier bloque les actions décidées par un score, les
  seconds contrôlent les runs du moteur. Ne pas les fusionner.
- Le cockpit appelle le service depuis son serveur (`GET /api/decisions-rapides?q=`,
  `src/decisions-rapides.js`), jamais depuis le navigateur. Il envoie en parallèle
  `GET /killswitch` et une requête `/decide` par carte, puis propose la carte au meilleur
  score si sa réponse est `actionable` et son score d'au moins 0,5. Le harness rend
  `actionable` dès que la confiance passe le seuil, y compris pour un « non » très sûr :
  d'où le score minimal.

## Cartes

| Carte | Question posée au harness | Écran ouvert |
| --- | --- | --- |
| Mettre les démarrages en pause | Does the person want to pause or stop new agent runs from starting? | tiroir Activité, contrôle des démarrages |
| Voir les runs en échec | Is the person looking for failed or crashed runs? | `/run?statut=echecs` |
| Trancher les décisions en attente | Does the person want to review pending approvals or decisions? | `/decisions` |
| Ouvrir les livraisons | Does the person want to deploy, deliver or roll back a release? | `/systeme` |

Le clic ouvre l'écran ; le bouton existant de cet écran reste à cliquer. Aucune route
d'action n'est ajoutée.

## Valeurs par défaut et cas limites

- Délai : 3 s pour l'ensemble des appels. La liste se filtre tout de suite sur le texte ; la
  carte arrive ensuite. Mesure du 4 décembre sur le PC (RTX 3060, `gemma3:12b` chargé) :
  quatre questions en parallèle en 1,3 à 1,5 s, bonne carte en tête sur cinq phrases d'essai.
  Un chargement à froid du modèle (26 s) dépasse le délai : la première recherche après
  un déchargement retombe sur le repli.
- Le front n'interroge le serveur qu'après 400 ms sans frappe et à partir de trois
  caractères ; le serveur refuse un texte de plus de 500 caractères.
- Fournisseur `mock` : badge « simulation » et aucune carte, puisque `actionable` est
  toujours faux. La maquette du front affiche le même état.
- Service injoignable, en erreur, réponse hors contrat, arrêt actif ou délai dépassé : repli
  sur la recherche textuelle, avec un message explicite.
- Les probabilités du modèle ne sont pas calibrées : la mesure de confusion entre cartes
  (objectif de plus de 95 %) et le réglage du seuil de confiance restent une étape séparée.

## Ordre de mise en œuvre

1. Service `/decide` et `/killswitch` dans le harness, fournisseur Ollama local (fait,
   testé, local, `main` du harness du 4 décembre).
2. Étape 21.1 : client serveur, carte sous la recherche des runs, badge, repli, tests ; une
   PR du cockpit (#341). La livraison du 5 décembre a montré que `HARNESS_URL` n'atteignait
   pas le conteneur : une seconde PR la branche dans le compose et `deploy.sh`. Recette sur
   la version livrée, avec `HARNESS_URL` dans `specs/compose.env` et `tailscale serve` actif
   sur le PC.
3. Mesure de confusion et seuil de confiance, sur un jeu de recherches dont on connaît la
   bonne carte.
