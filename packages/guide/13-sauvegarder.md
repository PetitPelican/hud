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

1. sur la page GitHub déjà remplie, clique « Create GitHub App » : HUD se crée un accès à toi
   seul, sur ton compte ;
2. choisis **un seul** dépôt, **privé et vide**. Tu n'en as pas ? « Créer un dépôt » ouvre une
   page déjà remplie ;
3. reviens dans HUD : il vérifie, puis dit qu'il est relié. Si le dépôt ne convient pas, il dit
   pourquoi.

La clé de cet accès reste sur ton ordinateur, protégée par Windows. Elle n'ouvre que ce dépôt.

**Tu as déjà une app** (créée par HUD une autre fois) ? Au lieu d'en refaire une, clique
« J'ai déjà une app » :

1. « Ouvrir mes apps » mène à la page des apps de ton compte : ouvre la tienne ;
2. relève son « App ID », puis clique « Generate a private key » : un fichier `.pem` se
   télécharge. GitHub ne donne une clé qu'une fois, et une app en garde 25 au plus ;
3. dans la petite fenêtre, écris l'App ID et choisis ce fichier. HUD vérifie que la clé est bien
   celle de cette app, la garde, puis efface le fichier. S'il n'y arrive pas, il te le dit.
   Si tu annules avant, le fichier reste : efface-le toi-même.

HUD refuse une app qui peut faire autre chose qu'écrire dans un dépôt. Si ton dossier de
téléchargements est synchronisé (OneDrive par exemple), une copie du `.pem` peut y rester. Sur la
page de l'app, supprime les clés qui ne servent plus, **sauf** celle d'un autre ordinateur qui
utilise la même app.

Deux limites : **Windows** seulement, et le dépôt choisi doit être **vide**. Seul le dépôt où ce
PC envoyait déjà est accepté rempli.

**À chaque envoi** :

1. coche les agents à garder ;
2. regarde « Ce qui part », puis « Envoyer la sauvegarde » ;
3. relis dans la petite fenêtre, puis « Envoyer ».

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
