# Recette 18.12 : sorties réseau du runner (20 décembre 2026)

Résumé : sur le NAS, le runner ne joint pas un domaine hors liste, ni par le proxy ni sans lui,
et le refus est journalisé. Un modèle répond depuis le runner, et les liens avec le maître et
le cockpit fonctionnent. L'étape 18.12 est close. Deux refus vers `github.com` restent à
expliquer ; ils n'ont bloqué aucun des usages vérifiés.

## Vérification

`node --test test/sortie-runner.test.js` : 7 tests sur 7 réussis le 20 décembre. Ils contrôlent
la liste livrée (une raison par domaine), le refus journalisé d'un domaine hors liste, le tunnel
vers le maître et l'isolement du runner dans le compose. Le code du proxy, la liste et le compose
sont identiques dans la version servie `b4effd6`.

## Recette

Commandes lancées sur le NAS par Raphaël le 20 décembre. Version servie relevée le même jour :
cockpit `b4effd6`, moteur `f459fc3`, registre `06a9b93`.

| Étape de la spec | Preuve | Résultat |
| --- | --- | --- |
| 1. Domaine hors liste, par le proxy | `fetch("https://example.com")` dans `business_runner` | échec, et `sortie.refus` sur `example.com:443`, raison `hors-liste`, dans les journaux de `business_sortie_runner` |
| 2. Même requête sans les variables de proxy | `env -u HTTP_PROXY -u HTTPS_PROXY …` | échec, `getaddrinfo EAI_AGAIN` : le nom n'est pas résolu |
| 3. Appel réel à un modèle | réponse du répondant Cockpit (Sonnet) dans « Demander » | réussi |
| 4. Runner sain, maître et cockpit joints | `/api/sante` et run `c23eb37e` | `sain` ; étapes confiées au PC par le maître, résultats affichés par le cockpit |

La même sonde, lancée depuis le PC qui n'a pas de proxy, répond 200 : l'échec vient donc du NAS.

## Limites

- Étape 2 : l'essai montre que le nom n'est pas résolu. Il n'a pas essayé une adresse IP
  directe ; l'absence de route vient du réseau `internal: true` du compose.
- Étape 3 : le passage par le proxy est déduit. Le chat tourne dans le runner, dont le proxy est
  la seule sortie, et le proxy ne journalise que les refus.
- Le critère cite aussi git et npm. Ils n'ont pas été essayés vers internet : d'après la spec,
  les dépôts sont montés et aucun run du NAS n'installe de paquet. Un run qui en aurait besoin
  serait refusé.

## Refus observés vers github.com

Deux `CONNECT github.com:443` ont été refusés dans les dix minutes relevées, sans lien avec les
sondes. Dans le code du cockpit, seul le publieur contacte GitHub, depuis un autre conteneur.
L'origine est probablement un outil en ligne de commande d'agent (Claude ou Codex) lancé dans le
runner, ce qui n'est pas vérifié. `github.com` n'est pas ajouté à la liste : aucun besoin connu
ne le justifie.
