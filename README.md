# HUD

*Anciennement « Cockpit », renommée le 14/12/2026 ; les noms internes (dossier de données `~/.agent-cockpit`, variables `COCKPIT_*`, outils « cockpit » des agents) restent ceux d'avant.*

Un écran, dans le navigateur ou installé sur le téléphone, pour piloter à
distance des agents de code qui tournent sur une machine à soi. Deux
fournisseurs : Claude et Antigravity (Gemini). Même fil de conversation pour
les deux : messages, réflexion repliée, outils regroupés en une ligne,
demandes d'autorisation, modifications du dossier.

Le service ouvre lui-même chaque session (une seule porte) et parle à l'agent
par le protocole ACP. Tout ce qui se passe est écrit dans un journal local :
un écran qui se reconnecte reprend exactement où il en était.

## Lancer

Il faut Node 24 ou plus (le service s'exécute sans étape de compilation).

```sh
npm install
npm run build      # construit l'écran
npm run daemon     # lance le service sur http://127.0.0.1:4400
```

Au premier lancement le service écrit un jeton dans son dossier de données et
dit où. On le colle une fois dans l'écran de connexion ; le navigateur garde
ensuite un témoin qui ne porte pas le jeton : une connexion tirée pour cet
appareil, valable trente jours et prolongée à l'usage, que « Se déconnecter »
efface aussi côté service (fichier `connexions` du dossier de données, empreintes
seulement).

| Réglage | Rôle | Par défaut |
| --- | --- | --- |
| `COCKPIT_HOST`, `COCKPIT_PORT` | adresse d'écoute | `127.0.0.1`, `4400` |
| `COCKPIT_ALLOWED_HOSTS` | noms d'hôte admis en plus des adresses IP, de `localhost`, de `*.ts.net` et du nom du tunnel lu dans la configuration de cloudflared (contre le rebinding DNS) ; liste séparée par des virgules | — |
| `COCKPIT_TURN_SILENCE_S` | silence de l'agent pendant un tour (hors attente de ta réponse) au-delà duquel HUD l'interrompt, puis l'arrête s'il reste figé ; `0` : jamais | 1800 |
| `COCKPIT_ROOTS` | dossiers où une session peut s'ouvrir ; sans elle, le fichier `racines` du dossier de données (un chemin par ligne, `~` admis) | `~/Projects` s'il existe, sinon le dossier personnel |
| `COCKPIT_HOME` | dossier de données (journal, jeton) | `~/.agent-cockpit` |
| `COCKPIT_TOKEN` | jeton imposé plutôt que généré | — |
| `COCKPIT_WEB` | écran construit | `apps/web/dist` |
| `COCKPIT_AGY` | chemin de la commande `agy` | cherchée dans le PATH puis `~/.gemini/bin` |
| `COCKPIT_AGENT_CLAUDE`, `COCKPIT_AGENT_ANTIGRAVITY` | commande d'agent de remplacement (tableau JSON) | — |

Les agents doivent être connectés à leur compte **sur la machine du service** :
`claude` puis `/login` pour Claude, `agy` pour Antigravity. Le cockpit ne
connecte personne ; il dit quoi faire quand un agent ne l'est pas.

## L'application de bureau

Le même écran dans sa propre fenêtre, sans navigateur ni commande : l'application
lance le service en ouvrant, et l'arrête en quittant.

```sh
npm run app            # depuis les sources
npm run app:demo       # avec le décor d'essai et le faux agent
npm run app:build      # fabrique dist/app/HUD-win32-x64 (rien n'est téléchargé)
npm run app:install    # l'installe pour toi : dossier de l'utilisateur, raccourcis « HUD » et « Arrêter HUD »
npm run app:install -- --remove
```

**Quand Windows refuse le programme.** Le contrôle intelligent des applications
de Windows peut refuser les fichiers non signés d'Electron. C'est mesuré le
11/12/2026 sur le poste : d'abord des bibliothèques de l'écran, puis le
programme lui-même une fois refabriqué. Les raccourcis du menu Démarrer passent
donc par le lanceur, qui ne fait tourner que des programmes signés :
- **« HUD »** démarre le service sous Node, caché, s'il ne tourne pas, puis
  ouvre la fenêtre dans Edge en mode application. Si le service tourne déjà, il
  ouvre seulement la fenêtre.
- **« Arrêter HUD »** arrête le service, qui éteint d'abord ses agents.
- **Aucune fenêtre de console :** le lanceur part par `conhost --headless`.
- **L'arrêt** passe par une demande au service, jeton dans l'en-tête seulement,
  jamais par le témoin d'une page.
- **Le journal** est celui de l'application.
- **Ce qu'on y perd :** l'icône près de l'horloge et les notifications du
  programme de bureau. Le jeton se colle une fois dans Edge.

- **Connectée d'office.** L'application lit le jeton du dossier de données,
  ouvre avec lui une connexion pour sa fenêtre et la garde d'un lancement à
  l'autre ; le jeton ne va ni dans le témoin ni dans une adresse.
- **Le service est son fils.** Il tourne avec le programme de l'application (aucun
  Node à installer à côté), s'arrête quand elle le demande, et de lui-même si elle
  disparaît. Si un cockpit qui accepte notre jeton répond déjà sur le port, elle
  s'y branche et le laisse tourner en quittant ; si le port est tenu par autre
  chose, elle lance le sien sur un port libre.
- **Fermer n'arrête rien.** La fenêtre fermée, l'application reste dans la zone de
  notification : un clic la rouvre, le clic droit propose les sessions qui
  attendent, le lancement à l'ouverture de session, et « Quitter » (qui éteint le
  service et ses agents). `HUD.exe --quit` fait de même.
- **Notifications du système** quand une session attend ou finit et que la fenêtre
  n'est pas sous les yeux — la règle du téléphone. Les toucher ouvre la session.
- **Rien ne sort par mégarde.** La fenêtre ne navigue que dans le cockpit ; un
  lien du web part au navigateur de la machine ; le reste est refusé. La page n'a
  ni Node ni accès à l'application, sauf recevoir « ouvre cette session ».
- **La barre de titre est fondue dans l'écran** (Windows) : les trois boutons de la
  fenêtre sont posés en haut à droite, sur le fond de la page, et prennent sa
  couleur — thème clair, sombre, ou forcé à la main. Le haut de la fenêtre sert à
  la déplacer ; la rangée du haut de la colonne de droite leur laisse la place.
  `COCKPIT_TITLEBAR=system` rend la barre de Windows.
- **Un cockpit ailleurs.** `COCKPIT_URL`, ou `{"url": "…"}` dans `desktop.json` du
  dossier de réglages de l'application : elle ne lance rien et ouvre ce cockpit-là
  (on s'y connecte une fois avec son jeton).

Réglages de fenêtre et journal : `%APPDATA%\HUD` (`COCKPIT_DESKTOP_HOME` pour
les mettre ailleurs). Les données restent celles du service.

Mesuré le 09/12/2026 sous Windows 11, Electron 45.6.2 (Node 24.23) : les essais
du service passent dans ce Node, sauf le nettoyage de quatre fichiers d'essais
(sous Electron, un effacement refuse les fichiers en lecture seule que git
laisse ; le service n'en efface pas). Dans l'application fabriquée puis
installée, avec le faux agent : tour complet, autorisation, démarrage caché,
session ouverte sur demande de l'application, arrêt propre sans programme
restant. Le vrai connecteur de Claude y est trouvé et ouvre une session (cinq
modèles, cinq modes), sans message envoyé. Pas mesuré : une notification
réellement affichée par Windows, le menu de l'icône à la souris, le lancement à
l'ouverture de session, un cockpit distant, macOS. L'application pèse 847 Mo,
dont 429 pour le connecteur de Claude et 358 pour Electron. Elle n'est pas
signée. La barre fondue est vérifiée sur de vraies images de la fenêtre : sombre,
clair, panneau ouvert, fenêtre étroite ; déplacer la fenêtre à la souris par le
haut de l'écran n'est pas mesuré. Dans l'application sur le cockpit de la machine,
le bouton de déconnexion de la barre latérale n'est pas montré.

## Depuis un autre appareil

Le service n'écoute que la machine elle-même. Pour l'atteindre d'ailleurs, on
le publie sur son réseau privé Tailscale, en HTTPS :

```sh
tailscale serve --bg 4400
```

L'adresse `https://<machine>.<réseau>.ts.net` s'ouvre alors depuis tout
appareil du réseau privé, et nulle part ailleurs. En HTTPS l'écran s'installe
comme une application (« Ajouter à l'écran d'accueil »).

### Être prévenu, écran fermé

La cloche, en bas de la barre latérale, abonne l'appareil aux notifications
poussées : le téléphone sonne quand un agent attend une autorisation, pose une
question ou a terminé, même cockpit fermé. Toucher la notification ouvre la
session qui a prévenu. Une notification d'essai part dès l'abonnement.

- Il faut l'adresse en HTTPS (celle du réseau privé) ; sur iPhone, il faut en
  plus avoir ajouté le cockpit à l'écran d'accueil et l'ouvrir de là.
- Le message passe par le service de notification de l'éditeur du navigateur
  (Google, Apple, Mozilla, Microsoft). Il est chiffré pour l'appareil abonné :
  ce service ne lit ni le titre de la session ni le texte.
- Le cockpit ne parle qu'à ces quatre services, et oublie de lui-même un
  abonnement qui n'existe plus.
- Sa paire de clés est tirée au premier abonnement et gardée dans le dossier de
  données (`push-keys.json`), hors du dépôt. Certains services demandent une
  adresse de contact : `COCKPIT_PUSH_CONTACT` (une adresse `https:` ou `mailto:`).

Vérifié le 08/12/2026 par des essais qui déchiffrent le message côté abonné ;
pas mesuré sur un vrai téléphone, ni auprès d'un vrai service de notification.

Quand le service ne répond plus pendant plus de deux secondes, un bandeau le
dit ; l'écran se rebranche seul.

## Garder le service allumé (macOS)

Un fichier `~/Library/LaunchAgents/local.cockpit.plist` :

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>local.cockpit</string>
  <key>WorkingDirectory</key><string>/chemin/vers/cockpit</string>
  <key>ProgramArguments</key>
  <array>
    <string>/opt/homebrew/bin/node</string>
    <string>apps/daemon/src/main.ts</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>/tmp/cockpit.log</string>
  <key>StandardErrorPath</key><string>/tmp/cockpit.log</string>
</dict>
</plist>
```

puis `launchctl load ~/Library/LaunchAgents/local.cockpit.plist`.

## L'écran

Trois colonnes, rangées comme celles de l'app Claude.

À gauche, les sessions en groupes repliables. Le groupe se déduit du dossier,
sans rien demander : l'agent d'une équipe `Equipe/agents/OPS` se range sous
« Equipe », ligne « OPS » ; un projet seul se range sous le nom de son dossier
parent. L'ordre est alphabétique : une ligne ne change pas de place quand son
agent travaille. À droite de chaque ligne, son état : un badge orange quand
l'agent attend l'humain, une roue bleue quand il travaille, un point bleu quand
l'agent a fini un travail pendant qu'on ne regardait pas la session (comme l'app
Claude ; un réglage ou un titre qui change ne l'allume pas, une session jamais
croisée compte pour lue, et ce qui est lu est gardé sur l'appareil), un écran quand il est au repos. Un groupe replié le dit encore.
Un dossier montre trois sessions, puis « Afficher plus » ; celle qu'on regarde,
qui attend, travaille ou a du nouveau reste toujours en vue. En tête, les
onglets en petite pilule d'icônes ; au pied, la ligne du service (relié ou
injoignable), qui ouvre les réglages.

**Ranger la liste.** À côté de « Nouvelle session », le bouton à trois traits
ouvre le menu de rangement de l'app Claude. Un point bleu s'y allume quand le
rangement n'est plus celui par défaut. Le choix est gardé sur l'appareil.
- **Grouper par :** dossier (le défaut), date (aujourd'hui, hier, 7 jours,
  30 jours, avant), statut (t'attend, en cours, erreur, au repos), ou aucun.
- **Trier par :** dernière mise à jour, création, nom ; décroissant ou
  croissant. Une date se trie d'office du plus récent au plus ancien, un nom
  de A à Z. Le tri vaut aussi dans les sections.
- **Afficher :** les métadonnées (la seconde ligne ; ce qu'une session attend
  se dit toujours), les sessions lancées par une autre, chaque section,
  « Récents » et « Archives ».
- **Plus bas :** « Nouvelle section » (ouvre les réglages), « Réinitialiser »,
  « Tout afficher ».
- **Sur un écran étroit,** le sous-menu prend la place du menu, avec « Retour ».

Dans le « … » d'une ligne : « Déplacer vers « Section » » et « Sortir de la
section ».

**Glisser-déposer.** Une session se glisse dans la barre :
- **sur une section,** elle y entre ;
- **sur « Récents »,** elle sort de sa section ;
- **sur une autre session,** elle devient sa fille et la suit dans sa section.
  Le service refuse une boucle.
- **L'en-tête d'une section** se glisse sur une autre section : elles
  échangent leur place.

La cible s'allume en bleu, et la session tenue pâlit. Les conversations ne se
glissent pas.

**Le survol** est un voile de l'encre, translucide (8 % en sombre, 6 % en
clair), qui se voit sur tous les fonds. La teinte pleine d'avant était celle
des menus : le survol y était invisible. Il s'allume en 120 ms.
La ligne ouverte est un cran plus claire que la liste en sombre, plus foncée en
clair.

Dans le fil, ce qui se dit en passant et se suit (un avis, un message d'une
autre session, une réflexion finie, des outils) tient en une ligne grise
repliée : « 1 message reçu · réflexion 4 s · 2 fichiers lus ». La saisie tient
sur une ligne tant que le message est court : « + » pour joindre une image, le
texte, la flèche d'envoi (le carré pour interrompre). Sous elle, à droite, hors
du cadre, quatre mots qui ouvrent chacun leur menu au-dessus d'eux : le modèle
(quatre d'emblée, les autres sous « Plus de modèles », « Par défaut » posé sur
celui que l'agent désigne), l'effort à part (en gris ; les autres réglages de
l'agent, mode rapide ou ultracode, en interrupteurs sous lui, un point bleu
quand l'un est allumé), le mode d'autorisation (chaque mode décrit en une ligne,
le dangereux en rouge), et pour Claude la jauge ronde du forfait (ses limites,
« Tout voir » ouvre la feuille). Au clavier : flèches, un chiffre choisit sa
ligne, `Échap` ferme. Au-dessus de la saisie, « 1 sous-agent au
travail » tant qu'un agent lancé par la session n'a pas fini. La liste de
tâches de l'agent se tient sous son dernier message, dépliée tant qu'il reste à
faire.

À droite, les détails de la session : la machine, le dossier, la branche, le
fournisseur avec son modèle et son mode ; la part du contexte déjà utilisée,
telle que l'agent la dit ; les fichiers qu'il a réellement écrits ; le compte
des modifications, avec « Voir » pour le détail. Ouvert d'office sur un écran
large, à la demande ailleurs (l'icône en haut à droite).

## Ce que l'agent dit de lui-même

Trois choses que les agents envoient d'eux-mêmes, et que l'écran montre.

**Sa liste de tâches.** Au-dessus de la saisie, une ligne dit où il en est
(« Tâches 2/3 », et la tâche du moment) ; elle se déplie, et le panneau de droite
la montre en entier. Mesuré avec Antigravity 1.5.25 le 08/12/2026 : il la tient
par un outil, que l'écran ne montre pas en plus de la liste. La forme du
protocole (celle du connecteur de Claude) est lue aussi, jamais vue tourner.
Une liste finie s'efface au message suivant ; une liste en cours reste.

**Ses commandes « / ».** Taper `/` en tête de message ouvre leur liste, filtrée
à mesure qu'on écrit ; flèches pour choisir, `Entrée` ou `Tab` pour prendre.
La commande part telle quelle à l'agent. Mesuré avec Antigravity : une
trentaine de commandes annoncées, les compétences du harnais comprises, et
`/compact` exécuté.

**Ses réglages.** Ce que l'agent laisse changer en cours de session (l'effort
de réflexion, le mode rapide) se règle dans le menu de l'effort. Une bascule
part toujours en vrai ou faux, même après une reprise où l'agent ne redit pas
ses réglages.
Mesuré avec Antigravity : l'effort changé depuis l'écran est bien celui que
l'agent applique. Quand un agent donne à la fois une liste de modèles et des
réglages séparés, les réglages font foi : un sélecteur par chose.

Le message que l'agent propose d'envoyer ensuite s'affiche en gris dans la
saisie vide, comme dans l'app Claude ; `Tab` le reprend, rien ne part avant que
tu l'envoies (au téléphone, il se reprend d'un toucher au-dessus de la saisie).
Le cockpit l'annonce à Claude (« session.promptSuggestions ») : sans cette
annonce, l'adaptateur ne prédit rien (lu le 10/12/2026 ; jusque-là, rien
n'arrivait). La prédiction coûte une requête par tour, sur le cache du tour.

## Les fichiers et les pages de l'agent

Un fichier que l'agent a lu ou écrit s'ouvre à côté du fil : depuis « Résultats »
dans le panneau de droite, ou par « Ouvrir » sur sa ligne dans le fil. Une page
s'affiche pour de vrai, un texte mis en forme se lit, une image se voit ;
« Source » montre ce que l'agent a écrit. C'est la réponse du cockpit aux
artefacts de l'app Claude : la page reste un fichier du projet, rien n'est publié.

Une page écrite par un agent est du code qu'on n'a pas relu. Elle tourne donc
isolée :

- dans un cadre sans origine : elle n'a ni le témoin de connexion ni la moindre
  prise sur le cockpit, même ouverte dans son propre onglet ;
- chargée par une adresse à jeton tirée au sort, propre à la session, gardée en
  mémoire seulement, éteinte après deux heures sans usage et à la suppression
  de la session ;
- qui ne sert que les fichiers du dossier de la session — jamais un fichier
  caché, jamais un fichier dont le nom annonce un secret, jamais rien hors du
  dossier, même par un raccourci ;
- et qui ne peut rien envoyer ailleurs : elle ne parle qu'à ses propres
  fichiers et à quelques dépôts publics de bibliothèques (les mêmes que ceux
  des artefacts de Claude).

Vérifié le 08/12/2026 dans Edge, avec une page à trois fichiers : le style et
le script se chargent, le bouton de la page fonctionne, sa demande au service
est refusée. Pas mesuré : Safari, un téléphone.

## Écrire à l'agent

**Une image.** Colle-la, dépose-la sur la zone de saisie, ou choisis-la par le
bouton « + » : quatre au plus par message, en PNG, JPEG, GIF ou WebP. Une image
trop lourde ou trop grande est réduite dans le navigateur avant de partir. Le
service ne croit pas l'étiquette donnée par l'écran : il relit les premiers
octets, refuse ce qui n'est pas une image, et garde le fichier dans son dossier
de données (`attachments/`, effacé avec la session). L'image ne se relit que
connecté. Un agent qui n'a pas annoncé savoir lire les images ne reçoit rien :
le message ne part pas amputé, et l'écran le dit.

**Un fichier du projet.** `@` ouvre la liste des fichiers du dossier de la
session, filtrée par ce que tu tapes ; flèches, puis `Entrée` ou `Tab` pour
écrire son chemin. Dans un dépôt git la liste suit git (fichiers suivis et
neufs, pas les ignorés) ; ailleurs le dossier est parcouru sans ses dossiers
cachés ni ses dépendances. Un fichier dont le nom annonce un secret n'est
jamais proposé. Le chemin part en texte : c'est l'agent qui ouvre le fichier,
avec ses propres droits.

**Pendant qu'il travaille.** Un message écrit pendant un tour n'interrompt
rien : il attend au-dessus de la saisie (« Part ensuite »), se retire d'une
croix, et part de lui-même à la fin du tour — fini, interrompu ou tombé en
erreur. Vingt messages au plus attendent. La file vit dans la mémoire du
service : s'il s'arrête, ou si l'agent ne redémarre pas, les messages restés en
attente sont marqués « jamais parti » dans le fil, pas envoyés plus tard dans
ton dos.

**Dicter.** Pas de bouton : la dictée du clavier (téléphone) ou du système
(`Win H`, touche dictée du Mac) écrit déjà dans la zone de saisie, sans rien
envoyer à un tiers de plus. Un bouton maison passerait par la reconnaissance
vocale du navigateur, qui envoie la voix à son éditeur.

Vérifié le 08/12/2026 avec le faux agent, dans Edge : citation, image collée
puis relue dans le fil, deux messages en attente, l'un retiré, l'autre parti
après l'interruption. Mesuré le même jour : Antigravity annonce savoir lire les
images ; le connecteur de Claude aussi (lu, jamais vu tourner). Pas mesuré :
une vraie image lue par un vrai agent, Safari, un téléphone.

## Plusieurs sessions

**Côte à côte.** Sur un écran large, l'icône à deux colonnes d'une ligne de la
barre latérale ouvre cette session à côté de celle où tu écris. On la regarde
vivre ; son pied dit ce qu'elle attend (« Attend ton autorisation — répondre »)
et un clic y porte la saisie : les deux sessions échangent leurs places, aucune
ne quitte l'écran. Il n'y a qu'une zone de saisie, du côté où l'on écrit — on ne
répond jamais à la mauvaise session. Sur un téléphone, une session à la fois.

**Copie isolée.** Dans un dépôt git, « Copie isolée » (à côté du choix du
dossier) fait travailler l'agent dans une copie du dépôt, sur une branche à
lui (`cockpit/<dossier>-<identifiant>`, préfixe réglable par
`COCKPIT_BRANCH_PREFIX`) : c'est un `git worktree`, rangé dans le dossier de
données du service. Ton dossier ne bouge pas, deux agents ne s'écrivent pas
dessus. La copie part du dernier commit — pas de ton travail en cours.

**Valider, pousser, proposer la fusion.** Le panneau des modifications d'une
session en copie isolée dit où en est son travail et offre le geste suivant :

1. « Valider » : tout ce qui est modifié, sous ton message (ton identité git,
   tes crochets) ;
2. « Pousser la branche » : la branche, et elle seule, vers le dépôt distant
   (`origin` s'il existe) ;
3. « Ouvrir la demande de fusion » : un lien vers la page de l'hébergeur,
   déjà remplie, pour GitHub et GitLab. C'est toi qui crées la demande, sur sa
   page : le cockpit ne crée rien chez l'hébergeur et ne suit pas ses contrôles.
   Chez un autre hébergeur, la branche est poussée et l'écran le dit.

Ces gestes attendent la fin du tour de l'agent. git ne demande jamais de mot de
passe au service : sans accès déjà en place, l'envoi échoue et dit pourquoi,
sans qu'un secret d'adresse n'apparaisse à l'écran.

**Rien ne se perd.** Supprimer une session retire sa copie seulement si tout y
est validé ; sinon la copie reste sur le disque et l'écran dit où. La branche
ne s'efface que si elle n'a aucun commit de plus que sa base — poussée ou non.

Vérifié le 08/12/2026 avec le faux agent, dans Edge, contre un dépôt distant
local : copie créée, trois fichiers validés, branche poussée, deux sessions côte
à côte, autorisation donnée après échange. Pas mesuré : un vrai hébergeur (rien
n'a été poussé hors de la machine), un vrai agent dans une copie, le Mac.

## Au téléphone

Comme la nouvelle app Claude : la liste des sessions est l'accueil, en plein
écran, sous un grand titre. Sous chaque nom, le début du dernier message
échangé ; à droite, l'état (anneau au repos, roue qui tourne au travail, pastille
quand la session t'attend). Les sessions épinglées sont en tête. En bas, une
saisie flottante démarre une session tout de suite, avec l'agent et le dossier
de la dernière fois ; « + » ouvre l'écran où les choisir. En haut, deux boutons
ronds : chercher, et les réglages. Dans une session, la flèche ramène à la liste.

**Épingler.** « Épingler » (menu « … » de l'en-tête ou de la ligne) garde la session en tête de la liste, sur
tous les écrans ; épinglée, elle quitte son groupe.

**Les tailles de texte** suivent une seule échelle de six marches (11, 12, 13, 14,
16 et 18 points), un cran plus grande au téléphone. Toute la conversation — tes
messages, les réponses, la saisie — est dans la police de l'interface, à la même
taille ; les réponses en serif restent au choix dans les réglages.

Vérifié le 09/12/2026 dans Edge, à largeur téléphone et de bureau, avec le faux
agent : liste en accueil, session démarrée de la saisie flottante, retour à la
liste, aperçu de la réponse, réglages ; police, taille, graisse et interligne
relevés pour chaque sorte de texte. Pas mesuré : un vrai téléphone, Safari.

## Code, Conversations, Pages

Trois onglets, comme l'app Claude : en bas de l'écran au téléphone, en tête de
la barre latérale ailleurs. L'onglet choisi est retenu.

**Code.** Les sessions d'agent dans un dossier de projet, rangées par groupes :
tout ce qui précède.

**Conversations.** Un agent hors de tout projet, pour poser une question. Ni
dossier ni mode à choisir : le service ouvre à chaque conversation un dossier à
elle (dans son dossier de données, `conversations/`). Le cockpit y tient une
garde, sans rien demander :

- toute commande est refusée ;
- écrire, supprimer ou déplacer un fichier hors de ce dossier est refusé, et
  aussi une écriture qui ne dit pas où ;
- dans ce dossier, l'agent demande avant d'écrire, comme ailleurs : c'est là
  qu'il fait ses pages ;
- le mode reste celui qui demande avant d'agir (« default »), même si l'agent
  démarre dans un autre ; il ne se change pas.

Un refus s'affiche dans le fil (« Refusé par le cockpit : … »), et l'agent le
reçoit comme un refus ordinaire. Supprimer une conversation retire son dossier
s'il est vide ; s'il porte des pages, il reste, et l'écran dit où. Lire, chercher
et aller sur le web restent à ta décision, comme dans une session de code. Limite
connue : ce que les réglages propres de l'agent autorisent sans demander ne passe
pas par le cockpit, qui ne peut alors rien refuser.

**Pages.** Les pages HTML que les agents ont écrites, toutes sessions
confondues, la plus récente d'abord : leur titre, la session, le chemin, le
moment. Une page s'ouvre à côté de sa session (en plein écran au téléphone),
isolée comme toute page d'agent. N'y figure qu'un fichier réellement écrit par
un agent, encore présent, dans le dossier de sa session ; une page réécrite
depuis deux sessions n'y est qu'une fois, sous la dernière.

Vérifié le 09/12/2026 dans Edge, au téléphone et au bureau, avec le faux agent :
conversation démarrée de la saisie flottante, écriture de page autorisée, commande
refusée d'office, page retrouvée dans l'onglet Pages et ouverte. Pas mesuré :
un vrai agent Claude ou Antigravity en conversation (le mode « default » et les
chemins qu'ils donnent), un vrai téléphone.

## Consommation et réglages

**La jauge.** Un anneau chiffré, dès l'accueil (en haut au téléphone, à côté de
« HUD » sur grand écran, et dans chaque session au téléphone) : la part
utilisée de la limite de la semaine, tous modèles, comme l'app Claude. Le
toucher ouvre la feuille « Consommation » : la session de cinq heures et chaque
limite de la semaine, avec sa barre et sa remise à zéro, et une alerte quand,
à ce rythme, la semaine s'épuiserait avant sa remise à zéro.

Le cockpit ne lit aucun jeton de compte : il demande `/usage` au connecteur de
Claude, dans une session à part (dossier `usage/` du service, reprise d'un
relevé à l'autre), et relit sa réponse. Cette commande n'appelle pas le modèle
(mesuré le 09/12/2026 : coût 0,00 $). Un relevé vaut deux minutes ; l'écran le
redemande toutes les cinq minutes tant qu'il est regardé, et « Relever de
nouveau » le refait. Sans compte Claude connecté sur la machine du service,
la feuille le dit. Antigravity ne dit pas sa consommation.

**Réglages.** Une page, ouverte par « … » au téléphone et « Réglages » sur grand
écran : thème, police des réponses, agent, dossier et copie isolée de la
prochaine session, notifications de l'appareil, consommation, machine du
service et déconnexion.

Vérifié le 09/12/2026 dans Edge avec le faux agent, qui répond à `/usage` par
la mise en forme même du connecteur. Pas mesuré : un vrai compte Claude (sur ce
poste, Claude n'est connecté à aucun compte), un vrai téléphone.

**Comptes.** En tête des réglages, chaque agent avec sa version et son état sur
la machine du service : connecté (et comment), non connecté, ou absent. Tout se
fait là, sans terminal :

- **Claude** : « Se connecter » lance la connexion de Claude Code, celle que son
  connecteur embarque (`auth login --claudeai`). L'état, la version, la
  connexion et la déconnexion appellent cette commande directement, cachée :
  par le détour `--cli` du connecteur, elle naissait sans console et Windows 11
  ouvrait une fenêtre de Terminal à chaque ouverture des réglages (mesuré le
  10/12/2026 : deux fenêtres avant, aucune après). Devant la machine, la page s'ouvre dans son
  navigateur et revient d'elle-même. Loin d'elle (au téléphone), l'écran donne
  « Ouvrir la page de connexion » et un champ pour le code que la page affiche.
  « Se déconnecter » demande confirmation : c'est le compte de Claude Code sur la
  machine, terminal compris.
- **Antigravity** : « Se connecter » passe par son protocole (connexion Google,
  `oauth-personal`), la page s'ouvre dans le navigateur de la machine. Il se
  déconnecte depuis Antigravity lui-même.

Le code collé va à la commande de connexion et nulle part ailleurs ; le cockpit
ne garde aucun jeton. Une connexion abandonne au bout de dix minutes. Vérifier
Antigravity ouvre une session chez lui : l'état est gardé cinq minutes.

Mesuré le 10/12/2026 sur ce poste : la commande de connexion de Claude, sans
terminal, écrit l'adresse de la page et attend le code sur son entrée ;
Antigravity 1.5.27 annonce sa connexion Google et dit « connecté » (une session
s'ouvre). Vérifié dans Edge avec le faux agent : déconnexion, page de connexion,
code collé, reconnecté. Pas mesuré : une vraie connexion de bout en bout (Claude
ou Google), la page de Claude ouverte depuis un téléphone.

## Ranger et retrouver

**Nommer.** « Renommer » dans le menu « … » à côté du titre (ou un double-clic sur le titre) renomme la
session. Un nom que tu as donné tient : le titre que l'agent propose ensuite ne
le remplace plus.

**Archiver.** « Archiver » (menu « … » de l'en-tête ou de la ligne) range la session : son agent s'éteint, son
fil reste. Elle quitte ses groupes pour « Archives », en bas de la barre
latérale, et se retrouve par la recherche. Lui écrire la ressort d'elle-même.
On n'archive pas une session en plein tour.

**Supprimer.** Dans le menu « … » d'une ligne de la barre (au survol, ou sur la
ligne ouverte) : un premier clic demande « Supprimer pour de bon ? », le second
supprime. Le même menu ouvre la session à côté, l'épingle ou l'archive.

**Chercher.** `Ctrl K` cherche dans les titres, et, à partir de trois lettres,
dans ce qui s'est dit — tes messages et les réponses des agents, sans tenir
compte des majuscules ni des accents. Trois passages au plus par session.

**Exporter.** « Exporter la conversation » (menu « … » de l'en-tête) enregistre la conversation en un fichier
texte : qui a dit quoi, et la liste de ce que l'agent a fait entre deux. Sa
réflexion n'y est pas, les images non plus (leur nombre est dit). Le fichier
est fabriqué dans le navigateur, rien ne part ailleurs.

**Le mode d'un dossier.** Le mode choisi dans une session est retenu, par
fournisseur et par dossier, dans ce navigateur : la session suivante au même
endroit le reprend, et la zone de saisie l'annonce (« Mode : plan », avec une
croix pour l'oublier).

**La machine éveillée.** Tant qu'un agent travaille, le service retient la mise
en veille de la machine (pas celle de l'écran), et la relâche vingt secondes
après le dernier tour : `caffeinate` sur macOS, `systemd-inhibit` sous Linux,
une demande au système sous Windows. Aucun réglage n'est modifié. Une session
qui t'attend ne retient rien. `COCKPIT_KEEP_AWAKE=0` s'en passe.

Vérifié le 09/12/2026 avec le faux agent, dans Edge : nom gardé après un tour,
archivage et retour, mot retrouvé dans une session archivée, fichier exporté,
mode repris dans le même dossier et pas ailleurs, `Alt` + flèches. Sous
Windows, le service en marche : aucune commande de garde avant le tour, une
pendant, plus aucune vingt-six secondes après. Pas mesuré : que le système
retienne bien sa veille (la liste de ses demandes se lit en administrateur
seulement), le Mac.

## Sections et hiérarchie

**Sections.** Comme l'app Claude, l'onglet Code range les sessions dans des
sections nommées, dans l'ordre choisi, repliables (le repli est gardé par le
service : tous les appareils le voient). Une session sans section reste dans
« Récents », groupée par dossier comme avant. Les sections se créent, se
renomment, montent, descendent et se suppriment dans Réglages, Rangement ;
supprimer une section ne supprime aucune session, elles retournent dans Récents.

**Hiérarchie.** Une session peut être gérée par une autre (sa mère) : dans sa
section, elle se range dessous, en retrait, comme ALPHA-PO et ALPHA-OPS sous ALPHA-QA.
Une session dont la mère est ailleurs reste à la racine de sa section. Section et
mère se choisissent dans le panneau de la session, bloc « Rangement » ; une
session ne se range ni sous elle-même ni sous l'une de ses filles. Supprimer une
mère remonte ses filles d'un cran.

**Reprendre l'app Claude.** « Reprendre le rangement de l'app Claude » (Réglages,
Rangement) dit d'abord ce qu'elle trouverait, puis, sur « Reprendre », crée les
sections de l'app et une session par session non archivée là-bas : même nom,
même dossier, même section, même mère, et la conversation de Claude Code
derrière, qui se rouvre quand on lui écrit. Une session sans section suit sa
mère, comme dans l'app. Reprendre de nouveau ne double rien : les sessions déjà
reprises retrouvent leur section et leur mère, un nom donné ici est gardé. Rien
n'est écrit dans l'app Claude. Une session hors des dossiers autorisés du
cockpit est laissée de côté, avec la raison.

Ce qui est lu, en lecture seule : le fichier de réglages de l'app (ses groupes,
et le groupe de chaque session) et la fiche de chaque session (nom, dossier,
conversation de Claude Code, session qui l'a lancée). Ces fichiers n'ont pas de
contrat public : relevés le 10/12/2026 sous Windows, ils peuvent changer avec
l'app. `COCKPIT_CLAUDE_APP_DIR` désigne un autre dossier.

**Les réglages repris.** Chaque session reprend aussi son modèle, son effort de
réflexion et son mode d'autorisation de là-bas ; ils sont redonnés à l'agent à
chaque démarrage. L'app écrit « claude-opus-5-5 » quand le connecteur propose
« opus », nommé « Opus 5.5 » (relevé le 10/12/2026) : le modèle se retrouve par
son nom. Reprendre à nouveau remet les réglages de l'app, tout de suite si
l'agent tourne. Un effort changé dans le cockpit tient d'un démarrage à l'autre.

**Les avis repliés.** Ce que l'app Claude ou Claude Code glisse dans une
conversation comme un message (avis sur les sessions liées, commande, hook,
sortie d'une commande) tient sur une ligne grise qui se déplie sur son texte
brut, comme dans l'app ; les rappels du système, faits pour le modèle seul, ne
s'y montrent pas. Les rapports et messages des autres sessions se replient de
même : « Rapport de ALPHA-OPS › ».

**L'historique.** Une session reprise garde sa conversation de Claude Code :
l'agent s'en souvient. À sa première ouverture dans le cockpit, son agent démarre
et la redit ; les messages échangés (de l'humain et de l'agent, sans les outils
ni la réflexion, les avis repliés) viennent au fil, une seule fois, avant
tout nouveau message. Les 300 derniers au plus, chacun coupé à 20 000 signes.
Mesuré le 10/12/2026 sur une copie d'une conversation réelle de 31 Mo : reprise
en 2 secondes, même sans compte connecté ; 845 envois du connecteur (17 Mo), dont
99 messages gardés au fil (95 000 signes).

Ne fais pas travailler un même agent dans les deux apps à la fois : elles
écriraient la même conversation.

**La remontée.** Une session fille rend compte à sa mère à chaque fin de tour :
sa réponse (ou son échec, ou son interruption) arrive dans le fil de la mère, en
carte « Rapport de … » (toucher le nom ouvre la fille), et l'agent de la mère la
reçoit balisée (`<rapport-de-session nom=… id=…>`), pour savoir qui parle.

- **Tour demandé par la mère** (message ou lancement venus d'elle) : le rapport
  part tout de suite et la réveille ; si elle travaille, il attend la fin de son
  tour.
- **Tour mené par l'humain dans la fille** : le rapport attend le prochain tour
  de la mère, sans la réveiller (le dernier de chaque fille, gardé en mémoire du
  service). Une mère archivée n'est jamais réveillée.

**Les outils « cockpit ».** Chaque agent d'une session de code reçoit un serveur
d'outils (MCP) : `list_sessions` (sa mère, ses filles, ses sœurs, avec leur
état), `start_session` (lancer une fille : nom, premier message, dossier ;
rangée sous lui, dans sa section ; vingt filles en service au plus) et
`send_message` (écrire à sa famille, et à elle seule).

**L'ordre de la file d'attente.** Pendant qu'une session travaille, les messages
attendent, dans cet ordre :
- **L'humain d'abord :** son message passe devant ceux des agents. On peut
  toujours réordonner la file à la main.
- **Les agents groupés :** les messages d'agents qui se suivent partent ensemble,
  en un seul tour, chacun avec son auteur.
- **Les informations :** `send_message` avec `information: true` ne réveille pas
  la session. Le message part avec son prochain tour, quel qu'il soit, sauf un
  `/compact`. « Envoyer maintenant » en fait un message ordinaire.

**D'un agent à l'autre.** Une famille peut mêler Claude et Antigravity (Gemini) :
- **Lancer :** `start_session` prend `agent` (`claude` ou `antigravity`, par
  défaut celui de la mère).
- **Lister :** `list_sessions` dit l'agent de chacune.
- **Rattacher :** dans le « … » d'une ligne, « Rattacher à une session… » met
  une session existante sous une autre, de n'importe quel agent ; « Détacher de
  sa session mère » défait le lien. Le service refuse une boucle (sous
  elle-même ou sous une de ses filles).

Une fille se range sous sa mère dans la liste, même si elle vient d'un autre
dossier. Chaque session tourne sur son propre abonnement : seul le texte passe. L'agent n'y a qu'un jeton
à lui, tiré du jeton du service : il ne vaut que pour ces trois gestes et que
pour sa session ; le service vérifie tout (dossiers autorisés, famille).

Vérifié le 10/12/2026 : essais du service avec le faux agent (rapport immédiat,
rapport qui attend, jetons, famille, lancement), 14 mutations sur 14 tuées ;
dans Edge, une session lancée par le relais, son rapport dans le fil de sa mère,
rangée dessous. Mesuré : Antigravity 1.5.27 lance bien le serveur d'outils du
cockpit. Pas mesuré : un vrai modèle qui appelle ces outils (Claude n'est pas
connecté sur ce poste, et Antigravity avait épuisé son quota), le Mac.

Vérifié le 10/12/2026 : sur ce poste, la lecture retrouve les 5 sections et les
25 sessions de l'app, avec leurs liens (ALPHA-PO et ALPHA-OPS sous ALPHA-QA) ; dans
Edge avec la fausse app Claude de la démo : reprise à blanc, reprise, arbre dans
la section, section montée, supprimée, rangement d'une session. Pas mesuré :
l'app Claude du Mac (emplacement deviné), une conversation reprise de 70 Mo
(celles des agents ALPHA), un tour de modèle dans une session reprise.

## Le terminal

Comme dans l'app Claude : un vrai terminal à droite du fil, dans le dossier de
la session (bouton en tête de la session, ou `Ctrl ²`, la touche sous Échap), avec des
onglets (« + » en ouvre un autre, huit ouverts par session au plus ; un terminal
fini se garde pour relire sa sortie, les plus vieux s'oublient). À l'arrêt du
service, ses terminaux sont fermés et attendus, ce qu'ils ont lancé compris. Il tourne sur la machine du
service : PowerShell 7 s'il est là, sinon celui de Windows ; ailleurs, le shell
de l'humain. Fermer le panneau ne l'arrête pas, et un écran qui s'y rebranche
retrouve sa sortie (les 256 derniers Ko). C'est l'humain qui s'en sert, pas
l'agent ; une conversation n'en a pas.

Chaque bloc de code du fil se copie ; un bloc de commande a aussi « Lancer »
quand il est écrit pour le shell du terminal (sous Windows, PowerShell : un bloc
bash ou cmd n'a que la copie ; un bloc « console », qui mêle invites et sorties,
non plus). La commande part dans le terminal de la session, ouvert s'il le faut
(celui qui tourne déjà, sinon un neuf), et s'y exécute.

Comme celui de l'app Claude : sur le fond de la page, un curseur bleu, des
onglets en pastilles bordées (« >_ Terminal 1 × »), un bouton pour l'agrandir à
la moitié de la fenêtre. En sombre, ses seize couleurs sont celles de l'app,
relevées au pixel sur une capture le 10/12/2026 (rouge #ff3a30, vert #32d74b,
jaune #ffd014, bleu #0099ff, magenta #ff2c56, cyan lavande #b796ff, gris
#828282) ; en clair, pas encore relevées, ce sont les nôtres. Chacune se lit à
4,5 contre 1 au moins sur le fond, et le terminal suit le thème du système sans
se rouvrir.

Le terminal repose sur node-pty 1.1.0 (Microsoft, MIT, binaires précompilés,
installé sans jouer ses scripts) côté service, et sur @xterm/xterm 6.0.0 et
@xterm/addon-fit 0.11.0 (MIT) côté écran. Mesuré le 10/12/2026 sous Windows :
sous Windows, un terminal fini doit quand même être tué, sinon sa console garde
le service en vie. Pas mesuré : le Mac.

## Raccourcis

`Ctrl K` palette et recherche · `Ctrl J` modifications · `Ctrl ²` terminal · `Ctrl Maj M` change de
fournisseur · `Alt ↑` / `Alt ↓` session d'avant, d'après ·
`Y` / `A` / `N` autoriser, toujours autoriser pour la session, refuser ·
`A`…`Z` ou `1`…`9` cocher une option quand l'agent pose une seule question, `Entrée` l'envoyer ·
`/` en tête de message, les commandes de l'agent · `@` cite un fichier ·
`Tab` reprend sa proposition.

« Toujours autoriser pour la session » n'est proposé, et n'est appliqué, que sur
une demande dont le cockpit sait qu'elle est ordinaire. Une demande forcée par
une garde (un crochet) attend toujours l'humain et affiche le motif de la garde.
Mesuré avec Antigravity 1.5.18 le 08/12/2026 : hors de son mode par défaut il
étiquette chaque demande (garde ou ordinaire) ; dans son mode par défaut il
n'étiquette rien, donc « toujours » n'y est pas proposé — passer la session en
« accepte les modifications » pour le retrouver. Pas mesuré avec Claude.

## Les questions de l'agent

Quand un agent a besoin d'un choix, il le demande par son propre outil de
question et le cockpit l'affiche en carte : une à plusieurs questions, des
options à cocher (une seule ou plusieurs), et toujours une réponse libre. Une
question seule à choix unique se répond d'un appui ; au clavier, sa lettre ou son
rang la coche et `Entrée` l'envoie : une frappe égarée hors du champ ne répond pas.

Par où ça passe : le cockpit annonce à l'ouverture qu'il sait montrer un
formulaire (`elicitation.form` du protocole), et l'agent lui envoie alors ses
questions par `elicitation/create`. Sans cette annonce, l'adaptateur de Claude
coupe son outil de question, et Antigravity écrit la sienne en texte (lu dans
sa documentation, pas mesuré).

- **Antigravity 1.5.25, mesuré le 08/12/2026** en sessions réelles : choix
  unique, choix multiple, réponse libre, trois questions d'un coup, bureau et
  largeur téléphone ; il attend la réponse onze minutes sans couper (plus long :
  pas mesuré).
- **Claude : pas mesuré en session**, faute de compte connecté sur ce poste. Le
  connecteur est monté en 0.115.0 (paquet renommé `@agentclientprotocol/claude-agent-acp`,
  version épinglée) : il garde son outil de question quand le cockpit annonce le
  formulaire. Mesuré le 08/12/2026 : une session s'ouvre par le cockpit, avec cinq
  modèles et cinq modes, et un message s'arrête sur « pas connecté à son compte ».
  La forme de son formulaire est lue dans son code installé et couverte par les essais.
  Ce connecteur range le modèle parmi ses options de configuration : le cockpit le lit
  et le change par là. Vu aussi : la session s'ouvre en mode « auto ».

Une question à laquelle l'agent a cessé d'attendre (tour fini, liaison rompue,
service relancé) reste ouverte : la session dit « te pose une question », et la
réponse lui part alors en message, ce qui relance la conversation. « Écarter »
la ferme sans réponse ; interrompre le tour l'annule.

## Essayer sans compte

```sh
node scripts/demo.ts
```

lance le service sur un dossier d'essai, avec un faux agent à la place de
Claude (mots-clés : `permission`, `question`, `tâches`, `page`, `patiente`,
`lent`, `plante` ; une image jointe : il dit ce qu'il a reçu). Le dossier d'essai
contient un dépôt git, avec un dépôt distant local : de quoi essayer la copie
isolée, la validation et l'envoi d'une branche sans rien sortir de la machine.

## Vérifier

```sh
npm test           # service et écran, avec un faux agent
npm run typecheck
```

## Agencement

- `packages/protocol` — le contrat entre service et écran (événements normalisés).
- `apps/daemon` — le service : sessions, journal SQLite, HTTP et fil temps réel.
- `apps/web` — l'écran : React, installable.
- `apps/desktop` — l'application de bureau : Electron, une fenêtre et le service en fils.

## Pas encore là

Le duel entre deux agents sur la même demande,
une session qui en lance une autre, la fusion locale d'une copie isolée, le
suivi des contrôles d'une demande de fusion, un troisième fournisseur.

## Licence

HUD est un logiciel libre, distribué sous la licence GNU Affero General Public License,
version 3 (AGPL-3.0) : voir [LICENSE](LICENSE). Copyright © 2026 PetitPelican.

Tu peux l'utiliser, l'étudier, le modifier et le redistribuer. Une version modifiée,
qu'elle soit distribuée ou servie à d'autres par le réseau, doit publier son code
sous la même licence.
