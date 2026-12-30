# La mémoire d'un agent

Un modèle oublie tout d'une conversation à l'autre. Le harnais donne à l'agent une mémoire
écrite, dans son dossier, relue à chaque démarrage.

Elle se lit dans **Atelier**, **Agents**, l'agent, bloc « Ce qu'il sait » :

| Ce que HUD affiche | Ce que c'est |
|---|---|
| **Ses consignes** | son rôle et ses règles |
| **Ce qu'il a retenu** | les faits durables du projet : but, choix, contraintes |
| **Son travail en cours** | où il en est, et ce qui reste à faire |
| **Ses documents** | les traces datées : décisions, archives |

## Lui faire retenir quelque chose

Dis-le-lui : « Retiens que nos clients paient à 30 jours. » Il te propose le fait, tu valides.
À la fin d'un gros travail, il peut te proposer plusieurs faits d'un coup. Pour chacun : garde,
corrige ou rejette.

Pour **changer** un document, demande-le à l'agent : c'est lui qui le tient à jour.

## Ce qui va pour tous

**Atelier**, **Agents**, **Règles communes** : ce que tous tes agents lisent avant de
travailler. Dans HUD, tu peux la lire, pas la modifier. Pour la changer, demande-le à l'agent
qui en a la charge, ou modifie toi-même le fichier `CLAUDE.md` du dossier qui contient tes
agents. N'y mets que ce qui vaut pour tous tes agents.

## Bon à savoir

- **Une conversation n'est pas une mémoire.** Ce qui n'est pas noté peut se perdre au
  résumé ou à la session suivante.
- **En équipe**, les faits du projet sont communs ; le travail en cours est propre à chacun.
- **N'écris jamais un mot de passe** dans une consigne ou un fait.
- **La mémoire reste sur ton ordinateur**, sauf si tu l'envoies toi-même : voir
  [Sauvegarder](13-sauvegarder.md). Ce que l'agent lit pour travailler est transmis au
  service du modèle, comme le reste de la conversation.
