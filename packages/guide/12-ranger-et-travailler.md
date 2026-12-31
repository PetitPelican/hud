# Ranger, voir les fichiers, travailler sur du code

## La liste de gauche

- **Sections** : crée tes groupes et glisses-y les sessions.
- **Épingler** : une session reste en tête. Un clic sur « Épinglés » plie ou déplie la section.
- **Archiver** : elle sort de la liste sans être effacée.
- **Supprimer** : pour de bon. Dans le doute, archive.
- **Ranger la liste** : grouper, trier, choisir quoi afficher.
- **Rechercher** (`Ctrl+K`) : dans les noms et dans les conversations.

Une session peut être **rattachée** à une autre, sa mère, par son menu « … », « Rattacher à une
session… » : la mère est prévenue quand la session rattachée a fini un tour.

## Les fichiers

`Ctrl+Maj+F` ouvre l'explorateur du dossier. L'onglet **Pages** rassemble les pages que tes
agents ont écrites ; elles s'ouvrent sans quitter HUD.

## Le code

- **Fichiers modifiés** (`Ctrl+Maj+D`) montre ce qui a changé. Il faut que le dossier soit suivi
  par Git.
- **Copie isolée**, au démarrage d'une session, fait travailler l'agent dans une copie du
  projet, sur une branche à part : rien ne bouge chez toi tant que tu n'as pas fusionné. Utile
  quand deux agents touchent au même code. Il faut Git. La copie part de ton dernier
  enregistrement dans Git (un « commit ») : ce que tu as changé depuis n'y est pas.
- **Commit** et **Pousser**, sous la saisie, apparaissent si le dossier est suivi par Git. « Commit »
  enregistre les fichiers choisis sur ton ordinateur ; « Pousser » envoie ces enregistrements au
  serveur, et n'est là que si le projet en a un. Les deux attendent que l'agent ait fini.
- **Git**, en haut de la barre de droite, a deux parties, qui se plient et dont le trait du
  milieu règle la hauteur :
  - **Changements** : écris un message, coche les fichiers, puis « Commit » (ou `Ctrl`+`Entrée`).
    La lettre dit ce qui arrive au fichier : M modifié, U neuf, D supprimé, R renommé. Clique un
    fichier pour voir ses lignes. La flèche à côté de « Commit » permet de pousser aussitôt,
    d'ajouter au dernier commit ou de le défaire, tant qu'il n'est pas envoyé.
  - **Graphe** : l'historique dessiné, une couleur par ligne de travail. Un rond creux n'est pas
    encore envoyé, une flèche vers le bas est à récupérer. Clique un commit pour voir ses fichiers.
  - Le nom de la branche, en haut, ouvre ce qui touche aux branches. Le menu « … » d'une ligne (ou le
    clic droit) a les gestes de ce fichier ou de ce commit ; celui du haut met de côté et relie à un
    serveur.
  - Des changements jetés partent à la Corbeille, dans un dossier daté. HUD ne force jamais un envoi
    et n'efface rien sur le serveur.
  - Pour une copie isolée, tu y trouves aussi le lien de la demande de fusion, si ton hébergeur est
    reconnu.
- **Terminal** : `Ctrl` et la touche située sous Échap. Il est à toi, pas à l'agent.

## Reprendre des conversations existantes

**Nouvelle session**, puis « Importer des sessions Claude ou Antigravity » : HUD retrouve tes
conversations, sans toucher aux applications d'origine. Il te le propose aussi juste après la
connexion d'un compte. Ne fais pas travailler un même
agent dans deux applications à la fois.
