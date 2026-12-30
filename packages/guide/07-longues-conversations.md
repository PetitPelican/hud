# Les longues conversations

## Le contexte

Le **contexte** est ce que l'agent a sous les yeux : tes messages, ses réponses, les
fichiers lus, ses consignes, ses outils. Il a une taille limitée. La jauge **Contexte**
montre où il en est ; avec Claude, un clic donne le détail.

Plus il est rempli, plus chaque message coûte, et plus l'agent risque de passer à côté d'un
détail.

## Le résumé

Quand la conversation atteint son **plafond de contexte**, elle est **résumée** automatiquement :
l'agent garde l'essentiel et continue. Des détails peuvent se perdre. C'est pourquoi ce qui compte doit être écrit dans sa mémoire, pas seulement dit.

Tu peux déclencher ce résumé toi-même, HUD dit « compacter » : jauge Contexte, « Compacter la
session ». S'il travaille, « Compacter dès la fin du tour ». Avec OpenCode, ce n'est pas
toujours proposé.

Pour régler ce moment, **Atelier**, **Agents**, pour tous, pour un rôle ou pour un agent :

- **Plafond de contexte** : la taille à partir de laquelle la conversation est résumée. Plus bas,
  elle coûte moins ; plus haut, l'agent garde plus de détails.
- **Autocompactage** : « Au plafond », ou « Jamais ».
- **Inactivité** (« Après inactivité » chez un agent) : résumer aussi quand l'agent n'a rien fait
  depuis un moment.

## Continuer, compacter ou vider

| Situation | Le mieux |
|---|---|
| Même sujet, l'agent suit bien | continuer |
| Même sujet, conversation très lourde | compacter |
| Nouveau travail | vider la conversation |
| Il tourne en rond ou répète une erreur | vider la conversation, puis redire la demande avec ce que tu as appris |

Un agent se garde : pour changer de sujet, on vide sa conversation, on n'en ouvre pas une autre.
Jauge Contexte, « Vider la conversation », ou tape `/clear`.

Vider n'efface pas ce que l'agent **sait** : sa mémoire est dans son dossier et il la relit
aussitôt. Ce qui n'a été que dit est perdu pour lui. Avant de vider, demande-lui : « Note où tu
en es et ce qui reste. »
