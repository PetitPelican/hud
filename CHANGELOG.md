# Versions de HUD

Un seul numéro pour tout HUD : iPhone, iPad, écran web, app Mac et service. Chaque livraison en prend un nouveau.
Le numéro se lit dans les réglages ; celui du service ne change qu'à sa relance.

## 0.4.43 — 31/12/2026

- iPhone et iPad : changer plusieurs agents d'un coup (modèle, effort, sous-agents), avec « Annuler ».
- iPhone et iPad : « Réglages de l'agent » depuis le menu de sa conversation.
- iPhone et iPad : renommer un compte.
- Onglet Git refait, sur ordinateur comme au téléphone : les changements en haut, le graphe des commits en bas. Branches, étiquettes, travail mis de côté et commits à défaire se gèrent depuis de courts menus.
- HUD ne prend plus le verrou d'un dépôt qu'il lit : il ne peut plus faire échouer le commit d'un agent.
- Onglet Plan : un projet peut enchaîner plusieurs plans, à plier, à réordonner et à supprimer (Corbeille). Chaque agent y voit son plan, ou ses seuls points dans celui de l'équipe.
- Sous l'en-tête, les étapes du plan en cours en points reliés, faites et à faire, sinon celles de la tâche en cours. Un clic y mène.
- Les limites d'un compte se lisent partout en consommé.
- Le Backlog est en haut de Suivi. Un fichier ou un artefact s'ouvre au milieu, avec la saisie dessous.
- Les épinglés se plient et se déplient d'un clic.
- Atelier : une page Consommation, et la page Agents distingue les agents des simples dossiers, à écarter, rattacher ou mettre à la Corbeille.
- Un agent réveillé par sa propre commande, ou dont une construction tourne encore, reste dans « À suivre ».
- Revenir sur HUD n'affiche plus « le service ne répond plus » à tort.
- Le nom d'un poste se change d'un double-clic, et la couleur d'un compte dans les Réglages.
- La sauvegarde vers GitHub peut reprendre une application déjà créée.
- Les gardes du harnais se branchent d'un clic, aussi pour OpenCode.

## 0.4.42 — 31/12/2026

- iPhone et iPad : le compte est sur la même ligne que la phrase de l'agent, devant elle.
- iPhone et iPad : la durée d'un travail en parallèle ne se coupe plus sur trois lignes.

## 0.4.41 — 31/12/2026

- iPhone et iPad : le logo Inline devient l'icône d'origine, sur fond clair ou sombre selon le réglage du téléphone. Contour reste au choix.

## 0.4.40 — 31/12/2026

- iPhone et iPad : glisser vers le bas sur une saisie courte ferme le clavier.
- iPhone et iPad : « Message précédent » revient après une longue réponse lue de ton absence.

## 0.4.39 — 31/12/2026

- iPhone et iPad : « Agents et défauts » dans l'Atelier, avec les réglages par moteur et par rôle, et un agent réglé à part.

## 0.4.38 — 31/12/2026

- iPhone et iPad : « Entretien » dans l'Atelier, avec les vérifications du harnais, les lancer et envoyer un écart à un agent.
- iPhone et iPad : « Sauvegarde » dans l'Atelier, avec ce qui part, les agents à cocher et l'état du dernier envoi.

## 0.4.37 — 31/12/2026

- iPhone et iPad : « En parallèle » montre les sous-agents et les commandes en arrière-plan, leur détail, et arrête l'un d'eux en deux temps.
- iPhone et iPad : depuis les fichiers modifiés, cocher, faire un commit, pousser ou récupérer.

## 0.4.36 — 31/12/2026

- iPhone et iPad : le compte Claude de chaque agent se lit sous son nom et dans la liste, et se change depuis la consommation.
- iPhone et iPad : un avis à 70 % puis 90 % de la limite de 5 h d'un compte, avec les agents qui consomment le plus.
- iPhone et iPad : les modes d'autorisation portent les mêmes noms qu'ailleurs, en anglais.
- iPad : « Annuler » dans « À faire » ne reste plus grisé.

## 0.4.35 — 30/12/2026

- iPhone et iPad : « À faire » dans le Suivi. La liste de l'agent se lit, se coche, se réordonne au doigt et se complète ; « Faire maintenant » lui confie une tâche, et chaque geste s'annule. Sa page montre aussi les finies, à archiver, et celles en sommeil, à reprendre.
- iPhone et iPad : les questions restées sans réponse s'ouvrent dans le Suivi, et on y répond sur place. Une question que l'agent n'attend plus ne prend plus la place de la saisie.
- iPhone et iPad : « Vider la conversation » et « Redémarrer l'agent » dans le menu de la session.
- iPhone et iPad : OpenCode partout où l'on choisit ou compare un moteur, quand il est installé sur l'ordinateur.
- iPhone et iPad : après une coupure de réseau, le nombre de lignes modifiées et les pages publiées ne se perdent plus.

## 0.4.34 — 29/12/2026

- Un bouton éclair, à gauche d'Envoyer, fait partir le message tout de suite, en interrompant le tour en cours (iPhone, iPad, écran web, app Mac).
- Après une relance, les agents d'abord ouverts dans un terminal puis repris par HUD reviennent eux aussi dans l'app Claude, et leurs messages en file repartent.

## 0.4.33 — 29/12/2026

- Après une relance, les agents reviennent plus vite dans l'app Claude : plusieurs à la fois, sans que les longues conversations fassent attendre les autres.

## 0.4.32 — 29/12/2026

- Après une relance de HUD, les agents Claude qui tournaient reviennent seuls dans l'app Claude, sans attendre un message.
- Un agent qui passe sur Claude garde son nom dans l'app Claude, même sur une conversation neuve.
- Sur Antigravity aussi, la conversation porte le nom de l'agent.

## 0.4.31 — 29/12/2026

- Bascule d'un agent entre Claude et Antigravity : le nouveau moteur reçoit aussitôt un résumé de la conversation et peut relire tout l'historique, y compris ce qui a été écrit hors de HUD. Vous pouvez ensuite lui écrire depuis HUD ou depuis l'app du moteur.
- Les agents lancés par HUD ne compactent plus leur conversation trop tôt.
- Les livraisons 0.4.12 à 0.4.30 n'ont pas été notées dans ce journal.

## 0.4.11 — 26/12/2026

- iPhone (page Agents) : la section « Postes » est retirée de la liste et remplacée par un bouton **Remote Control** en haut à droite qui ouvre directement **Accès distant** (Remote Control Antigravity, Claude et Postes).

## 0.4.10 — 26/12/2026

- iPhone et iPad (passe complète de fluidité et qualité Swift) :
  - Fil de conversation : mise en cache mémoire du Markdown et des blocs mis en forme, suppression des redessins déclenchés à chaque pas de défilement et des recalculs inutiles de taille des blocs de texte, isolement des lignes inchangées, et suppression de deux valeurs d'environnement qui invalidaient tout le fil à chaque mise à jour.
  - Images du fil : décodage et réduction à la taille vignette hors du fil principal avec cache mémoire.
  - Onglet Pages : capture en image cachée des miniatures web une fois chargées, pour ne plus garder plusieurs moteurs web vivants pendant le défilement.
  - Qualité Swift (contrôles compilateur + SwiftLint) : 0 avertissement sur le code Swift de l'app et suppression des 3 conversions forcées réseau dans HudKit.

## 0.4.9 — 26/12/2026

- Onglet Pages (iPhone, iPad, web, Mac et service) : les artefacts Markdown des agents Antigravity remontent maintenant dans le même groupe d'agent que leurs pages HTML Claude/Gemini, avec aperçu et lecture mise en forme.

## 0.4.8 — 26/12/2026

- iPhone et iPad : sur la carte d'une question, la croix est remplacée par un chevron vers le bas pour montrer qu'on la replie sans la supprimer.

## 0.4.7 — 26/12/2026

- iPhone et iPad : un appui long sur un agent ouvre son menu d'actions (Épingler, Renommer, Section, Archiver, Supprimer), comme dans l'app Claude ; ligne « Archives » espacée et alignée avec son compteur.
- iPhone et iPad : la bulle de file d'attente a exactement la même largeur que la bulle de saisie en dessous.
- iPhone et iPad : une question mise de côté après 5 min affiche son bandeau directement sur la carte de question.
- Bascule avec tâches de fond (iPhone, iPad, web, Mac et service) : au lieu de bloquer, la confirmation propose de couper les tâches en fond et de basculer.
- Quotas Antigravity : les limites « Claude & GPT » ne sont plus comptées ni affichées ; seuls les quotas Google / Gemini apparaissent.
- File d'attente : après bascule vers Antigravity et relance du service, la file repart d'elle-même et aucun nouveau message ne passe devant elle.

## 0.4.6 — 26/12/2026

- Atelier → Abonnements (iPhone, iPad, web et Mac) : agents rangés par section, sélection d'une section entière en un toucher, filtres par abonnement en haut, pastille d'abonnement par agent, et boutons « Sur Antigravity » / « Sur Claude » clairement grisés tant qu'aucun agent éligible n'est coché.
- Plafond d'auto-compactage aligné à 300 000 jetons par défaut pour tous les agents (Claude et Antigravity).

## 0.4.5 — 26/12/2026

- iPhone et iPad : sélection de texte du système dans les conversations (poignées, « Copier », « Copier le message ») et bouton de copie sur les citations.
- Les pages servies (page d'installation, aperçu ou serveur local) ont leur propre animation (balise verte qui rayonne doucement) et ne font plus remonter l'agent dans « À suivre ».

## 0.4.4 — 26/12/2026

- iPhone et iPad : toucher un message en file l'ouvre en pleine page, lisible sur toute la largeur et corrigeable sur place.
- La file ne recouvre plus la saisie : clavier ouvert, elle se réduit à son titre ; la toucher range le clavier et la déplie. Plus de vides après avoir replié.

## 0.4.3 — 26/12/2026

- Les images d'un message en file d'attente se voient en miniature ; en le corrigeant, on en ajoute ou on en retire (iPhone, iPad, web et Mac).
- En thème clair, le bouton « Enregistrer » redevient lisible.

## 0.4.2 — 26/12/2026

- Un agent Antigravity, à son lancement ou à la bascule depuis Claude, part sur Gemini Neon en réflexion moyenne et en « tout autoriser » : il agit sans demander de confirmation, sauf quand une garde du harnais l'exige. Un modèle ou un mode choisi à la main se garde.

## 0.4.1 — 25/12/2026

- Quand un agent attend ta réponse, ou ton autorisation, tu peux quand même lui écrire : ton message passe devant, sa demande est mise de côté et il lui est rappelé de la reposer. Ce qui s'écrit dans la saisie du bas est toujours un message ; la réponse libre se tape sur la carte de la question.
- Après une relance du service, une demande d'autorisation que plus personne n'attend quitte l'écran, et la conversation le dit.

## 0.4.0 — 25/12/2026

- Un bouton en haut de la conversation fait passer l'agent de Claude à Antigravity, et retour, après confirmation.
- Dans l'Atelier, « Abonnements » montre qui est sur quel abonnement et en bascule plusieurs d'un coup.
- Un agent ouvert dans l'app Claude y est fermé pour la bascule, seulement au repos et sans programme en fond ; HUD le mène ensuite, et il garde son abonnement en revenant sur Claude.
- Un agent garde son nom quand il change de moteur, et son ancienne conversation ne se reprend plus à côté.
- Un harnais installé sur la machine peut signaler à un agent Antigravity au repos qu'un message l'attend.
- Le service doit être relancé pour que la bascule des agents de l'app Claude marche.

## 0.3.1 — 25/12/2026

- iPhone et iPad : « Message précédent » ne s'affiche que pour une réponse pas encore lue.
- La flèche du bas ramène tout en bas d'un seul toucher, même pendant que le fil défile encore.

## 0.3.0 — 25/12/2026

- iPhone et iPad sans réseau : arrêter un agent, gérer sa file d'attente, répondre à ses questions et à ses autorisations. Les gestes attendent, affichés, et partent au retour.
- Une réponse à une question s'affiche tout de suite.
- Une conversation s'ouvre tout en bas, même avec des images ou une file d'attente.
- Atelier redessiné.
- La recherche web est animée par un globe bleu qui tourne.
- Une tâche de fond est animée par un point violet en orbite.
- Consommation refaite : une barre et un chiffre par limite, le détail de la conversation au toucher.
- Changer d'agent (Claude ou Antigravity) depuis l'iPhone.
- Pages : un dossier par agent.
- Onglets Conversations et Agents intervertis.
- Un long message tient dans la saisie, et sélectionner du texte ne ferme plus le clavier.

## 0.2.0 — 25/12/2026

- Première app iPhone et iPad.
- Quotas de tous les comptes, d'un bouton sur l'accueil.
- Pages rangées par agent, en grille ou en liste, avec dossiers, filtre, tri et sélection.
- Un message écrit sans réseau attend et part tout seul au retour.
- Les tâches de fond sont visibles, l'agent remonte dans « À suivre », et chaque geste a son animation.
- Le numéro de version est affiché dans les réglages.

## 0.1.0

- Service, écran web et app Mac.
