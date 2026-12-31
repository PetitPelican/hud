# L'Atelier

L'onglet **Atelier** sert à s'occuper des agents eux-mêmes, pas à leur parler.

| Page | On y vient pour |
|---|---|
| **Accueil** | voir ce qui demande ton attention, et les gestes courants |
| **Agents** | régler tous tes agents, un rôle ou un seul ; lire ce qu'un agent sait |
| **Outils** | voir les compétences et les services branchés, les utiliser |
| **Modèles** | comparer et choisir |
| **Consommation** | voir ce que chaque agent dépense, sur un poste ou sur tous |
| **Sauvegarde** | garder une copie des agents dans un dépôt privé |
| **Entretien** | vérifier que tout tourne, corriger un point, mettre à jour |
| **Avancé** | automatismes, gestes répétés, dépôts de code, mesures |

Rien dans **Avancé** n'est nécessaire au quotidien.

## Régler tous tes agents

**Atelier**, **Agents**, onglet **Réglages par défaut** : ce que tes agents suivent tant que tu ne les
règles pas à part.

1. **Moteurs** : une ligne par moteur, avec son modèle, son effort, ses sous-agents et ses
   autorisations. « Nouveaux agents sur … » choisit le moteur des prochains.
2. **Rôles** : « Tous les rôles », puis **Conseillers**, **Exécutants**, **Autres**, ce que chaque rôle
   change. « Par défaut » veut dire que la case suit le moteur ou tous les rôles.
3. **Un agent réglé à part** l'emporte sur son rôle.
4. **Un choix fait sous la saisie** l'emporte dans cette conversation. Si des conversations gardent
   leur propre modèle ou effort, HUD le dit ; « Les faire suivre » les remet sur la règle.

En bas du tableau : le style de réponse, « Sous-agents en parallèle », et deux boutons :

- **Règles communes** : ce que tous tes agents lisent avant de travailler ;
- **Autres réglages** : l'envoi au clavier, l'archivage automatique, les choix d'une nouvelle session.

Un changement s'applique au prochain message, sans couper un agent au travail. « Annuler » s'affiche
juste après.

## Régler un agent, ou plusieurs

- **Un seul** : **Atelier**, **Agents**, onglet **Tes agents**, clique son nom. Ou, depuis sa
  conversation, le menu « … », « Réglages de l'agent… ». Tu y trouves ce qu'il sait, ses outils et
  « Comment il travaille » : moteur, modèle, effort, autorisations ; le rôle et les longues
  conversations sont sous « Plus de réglages ».
- **Plusieurs** : « Changer plusieurs agents », coche-les, choisis le moteur, le compte, le modèle ou
  l'effort, puis le bouton qui dit ce qu'il va faire. Un agent au travail ne change pas de moteur : il reste
  coché, à refaire après la fin de son tour.

Changer ainsi le modèle ou l'effort d'un agent vaut aussi pour ses conversations déjà ouvertes, même si
tu y avais choisi autre chose.

## Ce qui est un agent

Un dossier est un agent quand il a des consignes à sa racine et, en plus, une mémoire, une place dans
une équipe ou une conversation dans HUD. Un simple dépôt de code n'apparaît pas. Le dossier d'une
équipe n'est pas un agent : ses membres le sont.

Au bout de chaque ligne, **⋯** :

- **Ce n'est pas un agent** : il quitte la liste, rien n'est effacé. « Annuler » s'affiche juste après.
  On le retrouve sous la liste, dans **Dossiers mis de côté**, avec « Remettre ».
- **Rattacher à un autre agent** : quand un seul agent travaille sur plusieurs dossiers. Le dossier
  quitte la liste et appartient à l'agent choisi ; sa fiche les montre dans **Ses dossiers**, avec
  « Détacher » et « Ajouter un dossier ». Rien n'est déplacé. Claude reçoit les dossiers rattachés au
  prochain démarrage de sa session ; les autres moteurs ne les reçoivent pas.
- **Supprimer de l'ordinateur…** : le dossier part à la **Corbeille**, jamais effacé pour de bon. HUD dit
  d'abord ce qui part (fichiers, changements jamais envoyés, sauvegarde), et demande d'écrire son nom.
  Ses conversations vont dans les archives.

Pour plusieurs agents à la fois, coche-les : la barre du bas propose les mêmes gestes, sous **Leurs
dossiers**. Pour supprimer, HUD montre ce qui part pour chacun et demande une seule confirmation. Un
agent qu'il refuse de supprimer reste en place, avec la raison.

HUD refuse de supprimer un agent qui travaille ou attend, un dossier qui en contient d'autres, ton
dossier personnel, le sien, un lien, ou un dossier que la Corbeille ne peut pas prendre (disque du
réseau ou amovible, dossier trop gros). La suppression se fait sur le poste lui-même : elle n'est pas
offerte depuis un autre poste.

## Compétences et services

- Une **compétence** est un savoir-faire tout prêt. « Utiliser » demande à quel agent, puis
  écrit le début du message dans sa conversation : tu complètes et tu envoies.
- Un **service branché** donne à l'agent l'accès à un autre logiciel : une
  messagerie, un agenda, une base de données. N'en branche que ce dont il a besoin.

## Mettre à jour

HUD signale les agents dont le harnais a une version de retard. « Mettre à jour » ne les
interrompt pas ; la nouvelle version sert après un redémarrage. « Redémarrer » reprend la
conversation, mais arrête ce que l'agent avait lancé en arrière-plan. Le redémarrage est refusé
si l'agent travaille ou attend ta réponse. Si le service ne sait pas rouvrir la conversation,
une nouvelle démarre : la mémoire de l'agent reste.
