# Quand ça coince

| Ce que tu vois | Quoi faire |
|---|---|
| « Pas installé sur ce poste » | installe le service avec le lien de la carte, puis reviens dans Réglages, Comptes |
| La connexion n'aboutit pas | recommence depuis Réglages, Comptes ; si la page te donne un code, colle-le dans HUD ; si HUD en affiche un, vérifie que c'est le même |
| L'agent ne répond plus | regarde s'il t'attend (« À suivre ») ; sinon interromps (■) et réécris |
| Mon message ne part pas | il est dans la file d'attente, peut-être en pause : reprends la file |
| « Jamais parti » sous un message | l'agent s'est arrêté avant de le lire : renvoie-le |
| « Quota atteint » sur un agent | attends la remise à zéro, puis « Relancer » sur sa ligne ; ou bascule sur un autre service connecté |
| « Le service ne répond plus » | l'écran se rebranche seul ; si ça dure, ferme et rouvre HUD |
| Un geste est refusé en mode Auto | si tu le veux, passe en Manual et demande à l'agent de réessayer |
| La sauvegarde refuse de partir | voir « Ce qu'il faut pour envoyer » dans [Sauvegarder](13-sauvegarder.md) |
| « Une garde demande ton accord » | lis la raison ; refuse si tu ne la comprends pas |
| L'agent dit qu'il n'a ni rôle ni mémoire | la session n'est pas ouverte dans son dossier : rouvre-la depuis Atelier, Agents |
| « aucun Python 3.9 ou plus » | demande au [CTO](18-le-cto.md) : « Installe Python. » ; ou installe-le depuis python.org, puis redémarre l'agent |
| Aucune modification affichée | le dossier n'est pas suivi par Git : demande à l'agent de l'y ajouter |

## L'agent se trompe

1. **Dis ce qui est faux**, avec un exemple : « Le total devrait être 120, tu affiches 100. »
2. **Demande comment il a vérifié.**
3. **S'il répète l'erreur**, vide sa conversation (jauge Contexte) et dis ce qui n'a pas marché.
4. **Si c'est difficile**, passe à un modèle plus puissant pour cette question.

## L'agent est lent

Regarde dans l'ordre : l'effort de réflexion, le poids du contexte (compacte la session), le
nombre d'agents qui travaillent en même temps, puis le nombre d'outils allumés.

## Savoir si tout va bien

**Atelier**, **Entretien**, « Tout vérifier ». HUD regarde sans rien changer et dit ce qui est
à corriger.
