# Parler à un agent

## Bien demander

- **Le résultat, puis le pourquoi.** « Je veux une page qui liste mes factures impayées,
  pour relancer chaque lundi. » L'agent choisit le comment.
- **Dis à quoi on verra que c'est réussi.** « Le total doit être celui de mon tableur. »
- **Une demande à la fois** quand elles sont sans rapport.
- **Demande un plan d'abord** si c'est gros ou risqué (mode « Plan », voir
  [Les autorisations](05-autorisations.md)).

S'il affirme que c'est fini, tu peux demander : « Comment l'as-tu vérifié ? » Le harnais le
pousse à distinguer ce qui marche, ce qui ne marche pas et ce qu'il n'a pas vérifié. Vérifie
aussi toi-même : ouvre la page, clique, relis les chiffres.

S'il a mal compris, interromps-le tout de suite. Si tu l'as déjà corrigé deux fois pour rien,
[vide sa conversation](07-longues-conversations.md) et explique mieux ta demande.

## Envoyer

| Geste | Effet |
|---|---|
| `Entrée` | envoyer |
| `Maj+Entrée` | aller à la ligne |
| `Ctrl+Entrée` | envoyer tout de suite, en interrompant l'agent |
| `/` au début | les commandes de l'agent |
| `@` | citer un fichier du dossier |
| `Ctrl+U` ou « + » | joindre des fichiers ou des photos |

**Attention** : si la saisie est vide et qu'une demande d'autorisation attend, `Ctrl+Entrée`
**autorise** le geste.

Pour envoyer avec `Ctrl+Entrée` : **Atelier**, **Agents**, **Réglages par défaut**, bouton **Autres réglages**, « Envoi au
clavier ». `Entrée` va alors à la ligne, et `Ctrl+Maj+Entrée` envoie tout de suite.

## Quand il travaille déjà

Ton message ne l'interrompt pas. Il se range dans la **file d'attente**, au-dessus de la
saisie, et part à la fin du **tour**, quand l'agent te rend la main. Dans la file, tu peux
modifier un message, le déplacer, le retirer, l'envoyer tout de suite, ou mettre la file en
pause. Vingt messages au plus.

Pour l'arrêter : le bouton d'interruption (■). Il se remplit dès que tu cliques, et ce que l'agent
a déjà fait reste fait. S'il n'obéit pas en quelques secondes, le bouton devient **Forcer
l'arrêt** : HUD ferme l'agent et ses commandes en arrière-plan, et la conversation reprend à
ton prochain message.

## Quand il te pose une question

Une carte apparaît, avec des choix et toujours une réponse libre (« Autre chose… »). Tu
peux la replier pour relire la conversation.

Il attend ta réponse. Si la carte montre un compte à rebours, la question est **mise de côté** à la
fin du délai : l'agent continue ce qui n'en dépend pas. Elle n'est pas perdue. Le **Backlog**, en
haut de l'onglet Suivi de la barre de droite, garde les questions sans réponse ; tu y réponds quand tu veux, et ta
réponse part à l'agent en message.

## Retrouver ceux qui t'attendent

En haut de la liste, **À suivre** rassemble les agents qui te posent une question,
attendent ton accord, sont en erreur, ont fini sans que tu aies lu, ou travaillent. Un agent arrêté
par son forfait y reste, marqué « Quota atteint » ; **Relancer**, sur sa ligne, le fait reprendre.

## Suivre un plan

Si ton agent tient un fichier `plan.md`, l'onglet **Plan** paraît dans la barre de droite : ce qui est
vérifié, ce qui reste, qui le fait et ce qui t'attend. Demande-lui : « écris ton plan dans plan.md ».

Un fichier peut porter plusieurs plans à enchaîner, un titre `# Plan — …` pour chacun. Celui en cours
est ouvert, les autres sont pliés ; un clic sur un titre le plie ou le déplie. Les flèches passent un plan avant ou
après un autre : l'ordre change dans le fichier, et l'agent l'apprend avec ton prochain message.
L'agent peut aussi changer cet ordre lui-même. Le menu « … » d'un plan le supprime : il part à la Corbeille.

Dans une équipe, l'agent qui tient le plan le voit en entier. Les autres n'y voient que leurs points.

Sous l'en-tête, des points reliés montrent où il en est : bleu, fait (en contour, encore à vérifier) ;
orange, ce qui reste (plein, l'étape en cours). Un clic ouvre le plan, ou la todo s'il n'y a pas de plan.

## Pendant qu'il travaille

La barre de droite montre ce qui est en cours, les fichiers modifiés et les
process en cours : sous-agents et commandes, que tu peux ouvrir (le terminé reste replié). Le carré, au
bout de sa ligne, arrête l'un d'eux seul : l'agent et les autres continuent.
