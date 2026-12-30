# Sauvegarder

## Ce qui est sur ton ordinateur

Tes agents, leur mémoire et tes conversations sont sur ton ordinateur. S'il tombe en panne sans
sauvegarde, tout est perdu. La sauvegarde de HUD garde les agents et leur mémoire, pas les
conversations.

## La sauvegarde de HUD

**Atelier**, **Sauvegarde** garde une copie des agents et de leur mémoire dans un dépôt
GitHub **privé**, à toi.

## Ce qu'il faut pour envoyer

- **Windows** : l'envoi n'existe pas encore ailleurs.
- **Ta liste de mots à ne jamais envoyer** (un nom de client, une adresse…), gardée sur ton
  ordinateur. Sans elle, l'envoi est refusé. HUD ne la crée pas encore : demande à un agent de
  préparer « la liste des mentions de la sauvegarde du harnais » et dicte-lui les mots.

## Envoyer

**La première fois**, une petite fenêtre te guide :

1. crée sur GitHub un dépôt **privé et vide**, réservé à ça ;
2. la fenêtre te fait créer une « application GitHub » : suis ses étapes, dont la case « Enable
   Device Flow », puis « Save changes » ;
3. n'autorise cette application que sur ce dépôt. Si le dépôt est public, ou si tu en autorises
   plusieurs, rien ne part.

**À chaque envoi** :

1. coche les agents à garder ;
2. regarde « Ce qui part », puis « Envoyer la sauvegarde » ;
3. valide sur GitHub le code affiché. Il en faut un nouveau à chaque fois : HUD ne garde pas
   l'accès.

**Rien ne part sans ton clic.** L'envoi n'est pas automatique : pense à le refaire.

## Ce qui ne part jamais

Les mots de passe, les conversations et le code. Restent aussi chez toi : les fichiers de plus
de 1 Mo, les fichiers qui ne sont pas du texte et les réglages propres à ton ordinateur.

Un fichier qui contient un secret est laissé de côté, et HUD le dit. Juste avant l'envoi, HUD
vérifie une dernière fois. S'il trouve encore un secret, **rien** ne part.

## Et le code ?

Il se sauvegarde avec Git, dans le dépôt du projet. Demande à l'agent : « Mon code est-il
sauvegardé ailleurs que sur cet ordinateur ? »

## Si l'envoi n'aboutit pas

HUD dit « Rien n'est parti » et pourquoi. S'il dit que le dernier envoi est resté sans
réponse, recommence : il regarde d'abord si l'envoi était arrivé.
