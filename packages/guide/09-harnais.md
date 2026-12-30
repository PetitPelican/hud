# Le harnais

## En une phrase

Le **harnais** est ce qui entoure l'agent : une mémoire, des gardes et une façon de travailler.
Il s'applique à chaque fois, même si l'agent n'y pense pas.

## Pourquoi

Un agent livré à lui-même oublie, affirme sans vérifier et enterre ses questions dans un
long texte. Lui demander d'y penser ne suffit pas. Le harnais branche donc des
**automatismes** à des moments précis :

| Moment | Ce qu'il fait |
|---|---|
| au démarrage | rappelle à l'agent son but, où il en est, ce qui t'attend |
| avant un geste | refuse ce qui est dangereux, ou te demande ton accord |
| quand il veut rendre la main | le renvoie travailler, une fois, s'il a oublié quelque chose : mettre sa liste à jour, te poser vraiment sa question, vérifier, te dire qu'un geste a été refusé |

## Ce que les gardes arrêtent

- afficher un mot de passe ou une clé, ou les enregistrer avec le code ;
- un envoi de code vers la branche principale (`main`, `master`, `dev`) sans ton clic ;
- une mise en ligne sans ton accord, **dans une équipe qui a un OPS**. Pour un agent seul, ce
  n'est pas fermé d'office : demande-lui de déclarer ta Production au harnais ;
- un contrôle affaibli ou effacé pour que « ça passe » ;
- la modification de ses propres consignes sans en avoir le droit ;
- une question que l'agent te pose sans dire pourquoi c'est à toi de décider (argent, mise en
  ligne, geste irréversible…).

Un geste refusé n'est pas une panne : l'agent lit la raison et s'y prend autrement.

## Ce que ça ne fait pas

- Il ne décide pas à ta place, et n'impose ni modèle ni effort.
- Il ne garantit pas que le résultat est bon : il oblige à vérifier et à le dire.
- Il ne voit pas tout : une garde reconnaît des gestes connus.

## Ce qu'il lui faut

Python 3.9 ou plus, et Git (sous Windows, Git pour Windows). S'il manque Python, le harnais
le dit.

Il fonctionne avec Claude, et avec Antigravity, où il s'installe séparément : demande à un
agent Claude de le faire. Avec OpenCode, il n'est pas encore branché : l'agent a ses fichiers
de mémoire, mais aucune garde ni aucun automatisme du harnais.

## Le voir à l'œuvre

**Atelier**, **Avancé**, **Automatismes** : ce qui se déclenche tout seul. **Atelier**,
**Entretien** : HUD vérifie que tout tourne.
