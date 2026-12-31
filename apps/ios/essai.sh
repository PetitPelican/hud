#!/bin/sh
# De bout en bout sur un simulateur : service de démonstration à part (port 4477), agents d'essai, puis les écrans.
# usage : essai.sh <identifiant du simulateur> <dossier de travail>
set -e
U=$1 W=$2
[ -n "$U" ] && [ -n "$W" ] || { echo "usage : essai.sh <simulateur> <dossier>"; exit 64; }
cd "$(dirname "$0")"
ROOT=$(cd ../.. && pwd)
rm -rf "$W/demo" "$W/result.xcresult" "$W/cut.xcresult"; mkdir -p "$W/demo/tmp"
B=http://127.0.0.1:4477
A="authorization: Bearer demo-jeton-local-0123456789"
mkdir -p "$W/demo/claude/sessions"
# Le service de démonstration ne suit que ses propres agents de terminal, jamais ceux de la machine.
demo() {
  (cd "$ROOT" && TMPDIR="$W/demo/tmp" COCKPIT_SUIVI_DIR="$W/demo/claude" COCKPIT_PORT=4477 COCKPIT_DEMO_PROJETS="$W/demo/projets" exec node scripts/demo.ts > "$W/demo/service.log" 2>&1) &
  PID=$!
  for _ in $(seq 50); do curl -sf -H "$A" $B/api/sessions >/dev/null && return 0; sleep 0.2; done
  cat "$W/demo/service.log"; return 1
}
# La bascule démarre Antigravity : un faux, pour ne toucher ni au vrai ni à son quota.
[ "$HUD_UN" != testBascule ] || export COCKPIT_AGENT_ANTIGRAVITY="[\"$(command -v node)\",\"$ROOT/apps/daemon/test/fake-agent.mjs\"]"
[ "$HUD_UN" != testEntretien ] || { python3 -I paquet.py "$W/demo/paquet"; export HUD_HARNAIS_ROOT="$W/demo/paquet"; }
demo
trap 'kill $PID 2>/dev/null || true' EXIT
# La connexion de l'app échange le jeton contre la sienne ; le garnissage fait de même.
TICKET=$(curl -s -D - -o /dev/null -H 'content-type: application/json' -d '{"token":"demo-jeton-local-0123456789"}' $B/api/login | sed -n 's/.*cockpit_token=\([^;]*\).*/\1/p')
A="authorization: Bearer $TICKET"
# seed <dossier> <message> [mode]
seed() {
  mkdir -p "$W/demo/projets/$1"
  id=$(curl -sf -H "$A" -H 'content-type: application/json' -d "{\"provider\":\"claude\",\"cwd\":\"$W/demo/projets/$1\"}" $B/api/sessions | sed 's/^{"id":"\([^"]*\)".*/\1/')
  [ -z "$3" ] || curl -sf -H "$A" -H 'content-type: application/json' -d "{\"title\":\"$3\"}" -X PATCH $B/api/sessions/$id >/dev/null
  curl -sf -H "$A" -H 'content-type: application/json' -d "{\"text\":\"$2\",\"images\":[],\"clientId\":\"seed-$id\"}" $B/api/sessions/$id/prompt >/dev/null
}
# Un second abonnement, pour le seul essai des comptes : la marque ne se montre qu'à partir de deux.
if [ "$HUD_UN" = testComptes ]; then
  curl -sf -H "$A" -H 'content-type: application/json' -d '{"provider":"claude","label":"Pro"}' $B/api/account-profiles >/dev/null
fi
# « lent » ne finit jamais son tour : le commit, lui, demande un agent au repos.
WEB="lent, corrige le total du panier"; [ "$HUD_UN" != testCommit ] || WEB="corrige le total du panier"
seed Boutique/web "$WEB" "Corrige le total du panier"
# Un vrai dépôt sous « web », avec une modification : les fichiers et les modifications Git ont de quoi lire.
( cd "$W/demo/projets/Boutique/web" && git init -q -b main && echo "export const total = (l) => l.reduce((s, x) => s + x.prix, 0);" > panier.js \
  && git add -A && git -c user.name=Essai -c user.email=essai@example.invalid -c commit.gpgsign=false commit -qm Depart \
  && echo "export const total = (l) => l.reduce((s, x) => s + x.prix * x.n, 0);" > panier.js )
# Un serveur git à côté et une signature, pour le seul essai « Commit et Pousser ».
if [ "$HUD_UN" = testCommit ]; then
  git init -q --bare -b main "$W/demo/distant.git"
  ( cd "$W/demo/projets/Boutique/web" && git config user.name Essai && git config user.email essai@example.invalid && git config commit.gpgsign false \
    && git remote add origin "$W/demo/distant.git" && git push -q -u origin main )
fi
# Deux projets avec leur mémoire : l'Atelier a des agents à montrer.
for d in Boutique Portfolio; do mkdir -p "$W/demo/projets/$d/brain/fact" "$W/demo/projets/$d/brain/mind"; printf '# Base\n\ncap: vendre sans rupture\n' > "$W/demo/projets/$d/brain/fact/base.md"; done
printf '## Parcours — Stock\n\n- [x] 1. Besoin\n- [x] 2. Colonne\n- [ ] 3. Essais\n- [ ] 4. Remise\n' > "$W/demo/projets/Boutique/brain/mind/todo.md"
seed Boutique/api "permission pour ajouter la colonne stock"
seed Boutique/tests "récapitule les prix :\\n- les tasses\\n- les théières\\n- les bols\\n- les assiettes\\n- les plats\\n- les pichets\\n- les vases\\n- les bougeoirs"
seed Portfolio/vitrine "question claude sur la couleur"
seed Portfolio/rapports "planifie l'export mensuel"
seed Portfolio/depot "envoie, permission sous garde"
seed Portfolio/blog "écris la page d'accueil du blog"
seed Portfolio/blog "montre-moi les brouillons" "Les brouillons"
BROUILLONS=$id
seed Portfolio/photos "page compteur"
# La todo d'un agent qui pose aussi une question, pour les seuls essais de « À faire ».
case "$HUD_UN" in testAFaire*)
  mkdir -p "$W/demo/projets/Portfolio/vitrine/brain/fact" "$W/demo/projets/Portfolio/vitrine/brain/mind"
  printf '# Base\n\ncap: montrer les photos\n' > "$W/demo/projets/Portfolio/vitrine/brain/fact/base.md"
  printf '# À faire\n\n- [ ] !haut @user Valider le texte du pied de page\n- [>] !haut Refaire la galerie — fini quand → les photos se chargent\n- [ ] !moyen Première tâche\n- [ ] !moyen Deuxième tâche\n- [ ] !moyen Troisième tâche\n- [ ] !bas Quatrième tâche\n- [x] Choisir la police\n' > "$W/demo/projets/Portfolio/vitrine/brain/mind/todo.md"
esac
# Une section faite à la main, pour ce seul essai : les autres comptent sur une liste rangée par dossier.
if [ "$HUD_UN" = testDossier ]; then
  seed Boutique/boulot "bonjour"
  SEC=$(curl -sf -H "$A" -H 'content-type: application/json' -d '{"name":"Boulot"}' $B/api/sections | sed 's/^{"id":"\([^"]*\)".*/\1/')
  curl -sf -H "$A" -H 'content-type: application/json' -d "{\"sectionId\":\"$SEC\"}" -X PATCH $B/api/sessions/$id >/dev/null
fi
# Un sous-agent qui dure et une commande de fond suivie, pour le seul essai « En parallèle ».
if [ "$HUD_UN" = testParallele ]; then
  seed Portfolio/etude "délègue longue" "Le marché"
  sleep 2
  curl -sf -H "$A" -H 'content-type: application/json' -d '{"text":"fond suivi"}' $B/api/sessions/$id/prompt >/dev/null
  sleep 2
fi
# Un message à six photos, pour le seul essai de la mosaïque.
if [ "$HUD_UN" = testImages ]; then
  python3 -I images.py | curl -sf -H "$A" -H 'content-type: application/json' --data-binary @- $B/api/sessions/$BROUILLONS/prompt >/dev/null
fi
# Un fil qui finit sur des images, pour le seul essai de l'ouverture en bas.
if [ "$HUD_UN" = testOuverture ]; then
  for envoi in "6 un" "1 deux" "4 trois" "1 quatre"; do
    python3 -I images.py $envoi | curl -sf -H "$A" -H 'content-type: application/json' --data-binary @- $B/api/sessions/$BROUILLONS/prompt >/dev/null
    sleep 2
  done
  curl -sf -H "$A" -H 'content-type: application/json' -d '{"text":"dernier mot"}' $B/api/sessions/$BROUILLONS/prompt >/dev/null
  sleep 2
fi
# Une réponse qui porte une citation, pour le seul essai de la sélection.
if [ "$HUD_UN" = testSelection ]; then
  seed Boutique/notes "à passer à un autre agent :\\n\\n> « Mets Néon moyen et le mode tout autoriser. »\\n\\nPuis dis-moi quand c’est en place."
fi
# Deux agents « de terminal », pour le seul essai des tâches de fond : l'un a fini son tour et laisse un programme
# allumé, l'autre lance une commande.
if [ "$HUD_UN" = testTaches ]; then
  python3 -I taches.py "$W/demo" $PID $$
fi
run() { xcodebuild -project HUD.xcodeproj -scheme HUD -destination "id=$U" -derivedDataPath "$W/dd" "$@"; }
xcodegen generate >/dev/null
run build-for-testing > "$W/build.log" 2>&1 || { grep -E "error:" "$W/build.log" | sort -u; exit 1; }
# Sans l'anneau qui tourne sans fin, que l'essai attendrait une minute à chaque geste.
xcrun simctl spawn "$U" defaults write com.apple.Accessibility ReduceMotionEnabled -bool true
xcrun simctl ui "$U" appearance "${HUD_APPEARANCE:-dark}"
BUNDLE=$(sed -n 's/^HUD_BUNDLE_ID *= *//p' Config.xcconfig local.xcconfig 2>/dev/null | tail -1)
# Une app neuve à chaque passage : rien de ce que l'essai d'avant a rangé ne doit peser.
xcrun simctl uninstall "$U" "$BUNDLE" >/dev/null 2>&1 || true
# L'essai des gestes sans réseau : un tour en cours avec sa file, et un relais qu'on coupe devant le service.
if [ "$HUD_UN" = testSansReseau ]; then
  seed Portfolio/flux "flot long" "Le flot"
  for t in "premier en file" "second en file"; do
    curl -sf -H "$A" -H 'content-type: application/json' -d "{\"text\":\"$t\"}" $B/api/sessions/$id/prompt >/dev/null
  done
  node coupure.mjs & RELAIS=$!
  trap 'kill $PID $RELAIS 2>/dev/null || true' EXIT
fi
# HUD_UN=<essai> : ne rejouer que celui-là, sur le service garni.
if [ -n "$HUD_UN" ]; then
  rm -rf "$W/un.xcresult"
  TEST_RUNNER_HUD_BUNDLE="$BUNDLE" run test-without-building -only-testing:"HUDUITests/HudUITests/$HUD_UN" -resultBundlePath "$W/un.xcresult" > "$W/un.log" 2>&1 || { grep -E "error:|XCTAssert|failed" "$W/un.log" | head -20; exit 1; }
  echo "$HUD_UN : bon"; exit 0
fi
[ -n "$HUD_COUPE" ] || {
run test-without-building -only-testing:HUDUITests/HudUITests/test1Connexion -only-testing:HUDUITests/HudUITests/test2Parcours -only-testing:HUDUITests/HudUITests/testGestes -only-testing:HUDUITests/HudUITests/testEcrans -only-testing:HUDUITests/HudUITests/testClavier -only-testing:HUDUITests/HudUITests/testQuotas -only-testing:HUDUITests/HudUITests/testVersion -only-testing:HUDUITests/HudUITests/testPages -resultBundlePath "$W/result.xcresult" > "$W/test.log" 2>&1 || { grep -E "error:|XCTAssert|failed" "$W/test.log" | head -20; exit 1; }
echo "parcours : bon"
}
run test-without-building -only-testing:HUDUITests/HudUITests/testLiaisonCoupee -resultBundlePath "$W/cut.xcresult" > "$W/cut.log" 2>&1 &
T=$!
for _ in $(seq 120); do grep -q "Le Mac ne" "$W/cut.log" && break; sleep 1; done
sleep 2; kill $PID; sleep 40; demo
wait $T || { grep -E "error:|XCTAssert|failed" "$W/cut.log" | head -20; exit 1; }
echo "liaison coupée puis revenue : bon"

# Les alertes : app fermée, on autorise puis on répond depuis la notification.
seed Boutique/deploiement "permission pour déployer"
SID=$id
seed Boutique/couleurs "question claude sur la couleur"
QID=$id
sleep 1
rm -rf "$W/marks" "$W/alert.xcresult" "$W/share.xcresult"; mkdir -p "$W/marks"
KEY=$(head -c 32 /dev/urandom | base64)
TEST_RUNNER_HUD_MARKS="$W/marks" TEST_RUNNER_HUD_ALERT_KEY="$KEY" run test-without-building -only-testing:HUDUITests/HudUITests/testAlertes -resultBundlePath "$W/alert.xcresult" > "$W/alert.log" 2>&1 &
T=$!
push() {
  for _ in $(seq 120); do [ -e "$W/marks/$1" ] && break; sleep 1; done
  sleep 2
  node alerte.mjs "$TICKET" "$3" "$2" "$KEY" > "$W/marks/$1.json"
  xcrun simctl push "$U" "$BUNDLE" "$W/marks/$1.json"
}
push 28-alerte-autorisation HUD_PERMISSION "$SID"
push 29-alerte-question HUD_QUESTION "$QID"
push fini HUD_DONE "$SID"
wait $T || { grep -E "error:|XCTAssert|failed" "$W/alert.log" | head -20; exit 1; }
curl -sf -H "$A" $B/api/sessions | grep -q "reponse depuis l" || { echo "la réponse n'est pas arrivée"; exit 1; }
curl -sf -H "$A" $B/api/sessions | grep -q "\"id\":\"$QID\"[^}]*\"status\":\"waiting" && { echo "la question attend toujours"; exit 1; }
curl -sf -H "$A" $B/api/sessions | grep -q "\"id\":\"$SID\"[^}]*\"status\":\"waiting" && { echo "l'autorisation attend toujours"; exit 1; }
echo "alertes : bon"

TEST_RUNNER_HUD_BUNDLE="$BUNDLE" run test-without-building -only-testing:HUDUITests/HudUITests/testPartage -resultBundlePath "$W/share.xcresult" > "$W/share.log" 2>&1 || { grep -E "error:|XCTAssert|failed" "$W/share.log" | head -20; exit 1; }
curl -sf -H "$A" $B/api/sessions | grep -q "lien partage" || { echo "le partage n'est pas arrivé"; exit 1; }
echo "partage : bon"
