# Faux paquet des essais de « Changer de profil » : chaque réponse du contrat (format 1) sans rien toucher d'autre.
# Ce qu'il doit répondre se lit dans <dossier>/.faux-profil.json : {"refus": code, "quand": "go"|"apercu"|"toujours",
# "absent": true, "illisible": true}. Chaque appel est noté dans <dossier>/.faux-profil.appels.
import json
import os
import sys

sys.stdout.reconfigure(encoding="utf-8")
sys.stderr.reconfigure(encoding="utf-8")


def valeur(args, nom):
    return args[args.index(nom) + 1] if nom in args else None


def lis(chemin, defaut):
    try:
        with open(chemin, encoding="utf-8") as f:
            return f.read()
    except FileNotFoundError:
        return defaut


def ecris(chemin, texte):
    os.makedirs(os.path.dirname(chemin), exist_ok=True)
    with open(chemin, "w", encoding="utf-8", newline="\n") as f:
        f.write(texte)


def fiche_de(nom):
    expert = nom == "expert"
    # « grand » et « haut » : des choix que le faux agent des essais annonce.
    return {"titre": "Fiche d'essai " + nom, "modele": "grand" if nom == "qa" else None,
            "effort": "haut" if nom == "qa" else None,"classe": "conseillers" if nom in ("qa", "po") or expert else "exécutants",
            "fenetre": 400000 if nom == "qa" else None}


def main(args):
    if args[:1] == ["adopte"]:
        os.makedirs(os.path.join(args[1], ".claude"), exist_ok=True)
        return 0
    if not args or args[0] != "profil":
        sys.stderr.write("harnais : sous-commande inconnue\n")
        return 2
    args = args[1:]
    dossier = args[0]
    regle = json.loads(lis(os.path.join(dossier, ".faux-profil.json"), "{}"))
    if regle.get("absent"):
        sys.stderr.write("harnais : sous-commande inconnue\n")
        return 2
    with open(os.path.join(dossier, ".faux-profil.appels"), "a", encoding="utf-8") as f:
        f.write(json.dumps(args[1:]) + "\n")
    if regle.get("illisible"):
        sys.stdout.write("Traceback : essai\n")
        return 1
    copie = os.path.join(dossier, ".claude", "rules", "profil.md")
    journal = os.path.join(dossier, ".faux-profil.journal")
    actuel = None
    for l in lis(copie, "").split("\n"):
        if l.startswith("profil:"):
            actuel = l.split(":", 1)[1].strip()
    vers, annule, go = valeur(args, "--vers"), "--annule" in args, "--go" in args
    empreinte = "%s>%s>%s" % (actuel, vers, lis(os.path.join(dossier, "CLAUDE.md"), "").__len__())
    r = {"format": 1, "ok": True, "go": go, "code": None, "message": None, "dossier": dossier.replace("\\", "/"),
         "avant": actuel, "apres": None, "empreinte": None, "fiche": fiche_de(actuel) if actuel else None,
         "savoirs": {"ajoutes": [], "retires": [], "gardes": [], "absents": []},
         "outils": {"ouverts": [], "refuses": [], "gardes_recents": []},
         "sous_agents": {"ajoutes": [], "retires": []}, "variables": {"ajoutees": [], "retirees": []}, "a_relire": []}

    def refus(code, message):
        r.update(ok=False, go=False, code=code, message=message)

    quand = regle.get("quand", "toujours")
    if regle.get("refus") and (vers or annule) and (quand == "toujours" or (quand == "go") == go):
        refus(regle["refus"], "essai : refus " + regle["refus"])
    elif annule:
        avant = lis(journal, None)
        if avant is None:
            refus("rien_a_annuler", "aucun changement de profil à annuler ici")
        else:
            r.update(avant=actuel, apres=avant or None, fiche=fiche_de(avant) if avant else None)
            r["savoirs"].update(ajoutes=["relecture"], retires=["recette"])
            if go:
                if avant:
                    ecris(copie, "---\nprofil: %s\n---\n" % avant)
                else:
                    os.remove(copie)
                os.remove(journal)
    elif vers:
        r.update(apres=vers, empreinte=empreinte, fiche=fiche_de(vers))
        r["savoirs"].update(ajoutes=["recette"], retires=["relecture"], gardes=["outil-a-lui"], absents=["savoir-introuvable"])
        r["outils"].update(ouverts=["WebSearch"], refuses=["Artifact"], gardes_recents=["NotebookEdit"])
        r["sous_agents"].update(ajoutes=["audit-securite", "audit-interface"], retires=[])
        r["variables"].update(ajoutees=["SEUIL_ESSAI"])
        r["a_relire"] = [{"fichier": "CLAUDE.md", "ligne": 5, "texte": "Tu es le développeur de ce projet, avec une phrase assez longue pour vérifier qu'elle passe à la ligne sans déborder."}]
        if go:
            if "--fiches" not in args or valeur(args, "--empreinte") != empreinte:
                refus("apercu_perime", "l'agent ou la fiche a changé depuis l'aperçu")
            else:
                ecris(journal, actuel or "")
                ecris(copie, "---\nprofil: %s\nclasse: %s\n---\n" % (vers, fiche_de(vers)["classe"]))
    r["annulable"] = os.path.exists(journal)
    r["redemarrage"] = r["ok"] and r["go"]
    r["copie"] = "a_jour" if os.path.exists(copie) else None
    print(json.dumps(r))
    return 0 if r["ok"] else 1


sys.exit(main(sys.argv[1:]))
