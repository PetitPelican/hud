# HUD pour iPhone et iPad

App native (SwiftUI, iOS 26). `HudKit/` porte la logique sans écran (`cd HudKit && swift test`) ;
`essai.sh <simulateur> <dossier>` joue le parcours de bout en bout sur un service de démonstration.
À l'iPad, le tour des écrans : `HUD_UN=testIpad sh essai.sh <simulateur iPad> <dossier>`.

## iPad (`App/Pad/`)

Une seule app, les mêmes écrans : `PadView` les range en liste, fil et panneau à la demande (superposés en
portrait) ; en dessous de 700 points de large, l'écran iPhone revient. `PadCommands` porte les raccourcis
d'un clavier matériel, `PadSettings` les réglages sur deux colonnes.

## Écran → service

| Écran | Ce qu'il lit ou demande |
|---|---|
| Connexion | `POST /api/login`, puis le jeton de l'appareil en `Authorization` |
| Agents, rangement | `/ws` (`sessions`, `session`, `sections`), `GET /api/bootstrap` (projets) |
| Appui long | `PATCH /api/sessions/:id` (titre, épingle, section, archive), `DELETE`, `POST /api/sections` |
| Recherche | titres en local, `GET /api/search` |
| Nouvelle session, conversation | `POST /api/sessions` puis le premier message |
| Fil, file d'attente | `/ws` `subscribe`, événements ; `cancel`, `unqueue`, `queue_edit`, `queue_move`, `queue_send_now`, `queue_pause`, `queue_clear` |
| « + » : fichier, dossier, connecteurs, plug-ins | `GET /api/files`, `/api/dirs`, `/api/extras`, `POST /api/extras/plugin` |
| Modèle, mode, effort | `/ws` `set_model`, `set_mode`, `set_option` |
| Commandes « / » | `session.commands` |
| Autorisation, question, plan | `POST /api/sessions/:id/permission`, `/answer` |
| Consommation | `GET /api/usage`, événement `context_usage` |
| Pages | `GET /api/pages`, `GET /api/sessions/:id/file` puis `/preview/:jeton/*` |
| Alertes | `POST /api/push/apns`, contenu scellé (AES-GCM) |
| Partager | `GET /api/sessions`, `POST /api/sessions/:id/prompt` |

| Panneaux de session (`App/Session/`) | `/api/sessions/:id/{tree,file,git,commit,publish,context,compact,terminals,provider,close}`, `/ws` `term_*` |
| Réglages (`App/Settings/`) | `/api/{accounts,account-profiles,usage,import/*,sections,hosts,remote,git-repos,extras,agent-prefs,context-policy}` |
| Atelier (`App/Atelier/`) | `/api/harnais/*`, `/api/benchmarks` |
| Autre poste | les mêmes routes par `/api/host/:id/*`, `/ws/host/:id`, `/host-preview/:id/*` |
