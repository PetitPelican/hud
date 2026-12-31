# Un faux paquet du harnais pour les essais : il rend un inventaire de sauvegarde et deux vérifications.
import json, os, sys

root = sys.argv[1]
os.makedirs(root + "/py", exist_ok=True)
os.makedirs(root + "/.claude-plugin", exist_ok=True)
os.makedirs(root + "/verifications", exist_ok=True)
open(root + "/.claude-plugin/plugin.json", "w").write(json.dumps({"version": "1.3.0"}))
open(root + "/py/main.py", "w").write('''import json, sys, os
a = sys.argv[1:]
D = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "verifications")
def unit(nom, cle, exclus):
    return {"nom": nom, "cle": cle, "sorte": "agent", "dossier": "/atelier/" + cle, "fichiers": [{"chemin": "CLAUDE.md", "octets": 4200}], "exclus": exclus, "octets": 4200}
if a[:1] == ["sauvegarde"]:
    u = [unit("Boutique", "Boutique", []), unit("Portfolio", "Portfolio", [{"chemin": ".env", "raison": "fichier de secrets"}])]
    print(json.dumps({"format": 1, "quand": "2026-12-31T01:00:00", "racine": "/atelier", "maison": "/maison", "unites": u, "total": {"unites": 2, "fichiers": 2, "octets": 8400, "exclus": 1}, "jamais": []}))
elif a == ["verifie", "--liste", "--json"]:
    print(json.dumps([{"numero": i, "nom": n, "libelle": l, "frequence_h": 24, "livree": v, "duree_max_s": 30} for i, (n, l, v) in enumerate([("versions", "Version du paquet par agent", True), ("marche", "Le marché pointe sur le bon dépôt", True), ("battements", "Battement de chaque garde", False)], 1)]))
elif a == ["verifie", "--dossier"]:
    print(D)
elif len(a) == 3 and a[0] == "verifie":
    bad = a[1] == "versions"
    r = {"numero": 1, "nom": a[1], "etat": "mauvais" if bad else "bon", "quand": "2026-12-31T01:00:00+0100", "duree_s": 1, "paquet": "1.3.0", "claude_code": "2.1.3",
         "ecarts": [{"agent": "Boutique", "constat": "sert une version ancienne", "geste": "relancer l'agent au repos", "destinataire": "agent"}] if bad else [], "pas_mesure": []}
    open(os.path.join(D, a[1] + ".json"), "w").write(json.dumps(r))
    print(json.dumps(r))
else:
    sys.exit(2)
''')
