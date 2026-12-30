# Commencer

## Ce qu'est HUD

HUD est une application où tu parles à des **agents** : des assistants qui travaillent dans un
dossier de ton ordinateur. Ils lisent, écrivent, lancent des programmes et vérifient. Ils te
demandent ton accord quand il le faut.

HUD ne fournit pas l'intelligence : elle vient d'un service auquel **tu** es abonné. HUD réunit
ces services au même endroit et donne à chaque agent un dossier, une mémoire et des garde-fous,
appelés **gardes**. L'ensemble s'appelle le **harnais**.

## 1. Connecter un compte

Tant que tu n'as pas d'agent, HUD s'ouvre sur « Bienvenue dans HUD ». Connecte le service que tu
as déjà ; un seul suffit :

| Service | Avec quoi |
|---|---|
| Claude | ton abonnement Claude |
| Antigravity (modèles Gemini) | ton compte Google |
| OpenCode | ton compte OpenCode |

Selon le service, il faut un abonnement payant ou non : regarde ses conditions. « Passer », en
haut à droite, ferme cet accueil. Plus tard, les comptes se connectent dans les **Réglages**
(l'engrenage, ou `Ctrl+,`), catégorie **Comptes**.

Clique sur « Se connecter », valide sur la page qui s'ouvre, reviens. Si la page te donne un
code, colle-le dans HUD. Si HUD affiche un code, vérifie que la page montre le même.

Pour commencer, préfère Claude : ses agents ont les gardes du harnais. Avec Antigravity, elles
s'installent à part ([Le harnais](09-harnais.md)). Avec OpenCode, l'agent a sa mémoire, mais
aucune garde.

Si la carte dit « Pas installé sur ce poste », le lien « Voir comment l'installer » mène à
la page du service : installe, puis reviens.

## 2. Créer un premier agent

Avant, installe **Python** 3.9 ou plus (python.org) et **Git** (git-scm.com) : le harnais en a
besoin. S'il en manque un, HUD l'affiche avec le lien. Tu peux continuer sans, mais l'agent est
alors créé sans harnais.

Le compte connecté, HUD demande « Que veux-tu faire en premier ? » :

- **Expliquer mon besoin** : écris-le avec tes mots. L'aide te propose l'agent qui convient. Il
  faut un compte Claude, et cela utilise un peu de ton forfait.
- **Créer mon premier agent** : choisis son métier (voir [Choisir un profil](03-profils.md)).

Dans les deux cas, tu vérifies une fiche courte : nom, métier, objectif, dossier, service. Rien
n'est créé avant ton clic sur « Créer l'agent et ouvrir ». Sa conversation s'ouvre alors.

## Créer les agents suivants

Bouton **Créer agent / équipe**, à gauche, sous « Nouvelle session ». Pour un agent seul,
trois étapes :

1. **Forme & dossier** : « Agent seul » pour commencer, un nom, et si tu veux son objectif en
   une phrase. HUD crée un dossier neuf.
2. **Fiche métier** : le profil qui ressemble le plus à ce que tu attends.
3. **Outils & budget** : garde ce que le profil propose. HUD montre ce qu'il va créer avant de
   le faire.

## 3. Lui dire quoi faire

Écris ce que tu veux **obtenir**, pas comment t'y prendre. Un bon premier message :

> Présente-toi en trois lignes. Puis pose-moi les questions qu'il te faut pour bien
> commencer sur : (ton sujet).

## Juste poser une question, sans agent

Ouvre **Conversations**, en bas de la barre de gauche : le modèle te répond sans toucher à tes projets. Il n'écrit
que dans le dossier de la conversation. C'est pratique pour réfléchir ou te renseigner. Pour un
travail qui dure, crée un agent.

## Demander à l'aide

Le bouton **Aide** est en bas à droite de la conversation ; au téléphone, en haut. Pose ta
question avec tes mots : l'aide répond d'après ce guide et peut t'éclairer le bon bouton. Elle ne
clique jamais à ta place. Il lui faut un compte Claude, et elle utilise un peu de ton forfait. Sans
elle, le guide se lit au même endroit.
