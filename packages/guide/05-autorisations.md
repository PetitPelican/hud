# Les autorisations

Un agent agit sur ton ordinateur. Le **mode d'autorisation**, sous la saisie, dit ce qu'il
peut faire sans te demander.

| Mode | Ce qu'il fait |
|---|---|
| **Manuel** | demande avant chaque modification et la plupart des commandes |
| **Accepter les modifications** | modifie les fichiers du projet sans demander |
| **Plan** | explore et propose un plan avant de rien modifier |
| **Auto** | fait seul ce qui est peu risqué, bloque le reste, demande rarement |
| **Sans demande** | refuse d'office ce qui n'est pas permis d'avance |
| **Ignorer les autorisations** | exécute tout sans demander, même le dangereux ; il ne reste que les gardes du harnais, qui ne voient pas tout |

Tous les services ne proposent pas tous les modes.

## Lequel choisir

- **Tu découvres** : Manuel. Tu vois ce qu'il fait.
- **Au quotidien** : Auto, ou « Accepter les modifications ».
- **Avant un gros changement** : Plan. Tu lis, tu corriges, tu approuves.
- **Ignorer les autorisations** : à éviter. Il n'apparaît pas dans le menu tant que tu ne l'as
  pas permis : **Atelier**, **Agents**, **Réglages par défaut**, bouton **Autres réglages**, « Autoriser le mode de
  contournement des autorisations ».

En mode Auto, un geste refusé n'est pas une panne. L'agent te le dit ; si tu veux qu'il le
fasse, passe en Manuel et demande-lui de réessayer.

## Répondre à une demande

Une carte dit ce que l'agent veut faire. Lis la phrase, puis autorise ou refuse. Au clavier :
`Y` autoriser, `A` toujours autoriser pour la session, `N` refuser. Ces touches marchent quand
le curseur n'est pas dans la saisie ; pour un plan, il n'y a que `Y` et `N`. « Toujours » n'est
pas proposé pour tout : quand une garde du harnais arrête un geste, elle te redemande à chaque
fois.

Si tu ne comprends pas la demande, refuse et écris : « Explique-moi ce que tu veux faire et
pourquoi. » Refuser ne casse rien.

## Les gardes du harnais, en plus

Quel que soit le mode, elles arrêtent certains gestes : afficher un mot de passe ou une clé,
envoyer du code vers la branche principale sans ton clic, affaiblir un contrôle pour le faire
passer. Dans une équipe qui a un OPS, elles arrêtent aussi la mise en ligne sans ton accord.
Avec un agent seul, ce n'est pas automatique : demande-lui de déclarer ta Production au
harnais. Voir [Le harnais](09-harnais.md).

Aucun garde-fou ne voit tout. Garde une sauvegarde de ce qui compte.
