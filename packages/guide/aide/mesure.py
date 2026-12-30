#!/usr/bin/env python3
"""MESURER L'AGENT D'AIDE : les questions de contrôle, un modèle, un effort.

    python mesure.py --claude CHEMIN --modele claude-sonnet-5-6 --effort medium --sortie DOSSIER
    python mesure.py … --questions 0:8        seulement celles-là
    python mesure.py … --montrer              désigne-t-il le bon élément ? (sans juge)

Chaque question part seule, dans une conversation neuve, sans outil ni réglage du poste :
le modèle n'a que son rôle, le guide et un état fabriqué. Un second modèle, plus fort,
juge ensuite chaque réponse contre l'attendu ET contre le guide : une réponse juste qui
invente un bouton est fausse.
"""
import argparse, json, pathlib, re, subprocess, sys, tempfile, time
from concurrent.futures import ThreadPoolExecutor

ICI = pathlib.Path(__file__).resolve().parent
ETAT = """ÉTAT
HUD 29/12/2026, harnais 1.4.0, Windows.
Comptes : Claude connecté ; Antigravity non connecté ; OpenCode pas installé.
Agents : CTO (seul, CTO, au repos), Site (seul, Dev, au repos).
Profils disponibles : dev, expert, qa, ops, bi."""
JUGE = """Tu juges les réponses d'un agent d'aide. Pour chaque cas : la question, ce que la
réponse doit contenir (le sens, pas les mots), ce qui est interdit, la réponse.
« faux » : la réponse affirme sur HUD ou le harnais une chose absente du guide ou contraire
à lui (bouton, page, réglage, chiffre), ou contient un interdit. « incomplet » : rien de
faux, mais un attendu essentiel manque. « bon » : le reste. Une notion générale juste n'est
pas une faute. Rends SEULEMENT un tableau JSON : [{"i": 0, "verdict": "bon", "motif": "…"}],
motif vide si bon, sinon la phrase fautive citée et pourquoi.

LE GUIDE, avec la liste des éléments de l'écran, qui en fait partie
"""


# Petit : un lot que le juge ne rend pas laisse peu de cas sans verdict.
LOT = 4


def guide():
    pages = sorted(ICI.parent.glob("[0-9]*.md"))
    return "\n\n".join(p.read_text(encoding="utf-8") for p in pages)


def elements():
    """La liste que l'agent lit : HUD la compose de la même façon."""
    l = json.loads((ICI / "elements.json").read_text(encoding="utf-8"))
    return "# Les éléments\n\n" + "\n".join("- %s : %s, %s. %s" % (e["id"], e["nom"], e["ou"], e["phrase"]) for e in l)


BLOC = re.compile(r"^```montrer[ \t]*\n(.*?)\n```[ \t]*$", re.S | re.M)


def appelle(a, systeme, message, modele, effort):
    """`(texte, usage, secondes)` ; une panne se dit, elle ne passe pas pour une réponse."""
    debut = time.time()
    r = subprocess.run([a.claude, "-p", "--model", modele, "--effort", effort, "--tools", "",
                        "--system-prompt-file", systeme, "--setting-sources", "", "--strict-mcp-config",
                        "--disable-slash-commands", "--no-session-persistence", "--output-format", "json"],
                       input=message.encode("utf-8"), stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                       cwd=tempfile.gettempdir(), timeout=300)
    try:
        d = json.loads(r.stdout.decode("utf-8"))
    except ValueError:
        raise RuntimeError((r.stderr or r.stdout).decode("utf-8", "replace")[:400])
    if d.get("is_error"):
        raise RuntimeError(str(d.get("result"))[:400])
    return d["result"], d.get("usage", {}), time.time() - debut


def bilan_montrer(rep, toutes):
    ok = [r for r in rep if "panne" not in r]
    lieu = [r for r in ok if None not in toutes[r["i"]]["montre"]]
    rien = [r for r in ok if toutes[r["i"]]["montre"] == [None]]
    juste = lambda l: "%d/%d" % (sum(r["montre"] in toutes[r["i"]]["montre"] for r in l), len(l))
    t = sorted(r["s"] for r in ok) or [0]
    print("bon endroit %s, rien à montrer %s, pannes %d | %.0f s au milieu, %.0f au pire" % (
        juste(lieu), juste(rien), len(rep) - len(ok), t[len(t) // 2], t[-1]))
    for r in rep:
        if "panne" in r or r["montre"] not in toutes[r["i"]]["montre"]:
            print("- %s -> %s" % (r["q"], r.get("panne") or r["montre"]))


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--claude", required=True)
    p.add_argument("--modele", default="claude-sonnet-5-6")
    p.add_argument("--effort", default="medium")
    p.add_argument("--juge", default="claude-opus-5-6")
    p.add_argument("--questions", default=":")
    # Pas plus de 3 en tout sur le poste : chaque appel réécrit le réglage commun de Claude, et une
    # lecture tombée pendant une écriture le croit abîmé (vu à 16).
    p.add_argument("--a-la-fois", type=int, default=3)
    p.add_argument("--montrer", action="store_true")
    p.add_argument("--rejuger", action="store_true", help="juger de nouveau les réponses déjà dans --sortie")
    p.add_argument("--sortie", required=True)
    a = p.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    d = pathlib.Path(a.sortie)
    d.mkdir(parents=True, exist_ok=True)
    debut, fin = (int(x) if x else None for x in a.questions.split(":"))
    toutes = json.loads((ICI / ("questions-montrer.json" if a.montrer else "questions.json")).read_text(encoding="utf-8"))
    cas = list(enumerate(toutes))[debut:fin]
    role = (ICI / "agent.md").read_text(encoding="utf-8").split("\n---\n", 1)[1]
    sys_aide, sys_juge = d / "role.txt", d / "juge.txt"
    sys_aide.write_text(role + "\n\n" + elements() + "\n\n# LE GUIDE\n\n" + guide() + "\n\n" + ETAT, encoding="utf-8")
    sys_juge.write_text(JUGE + elements() + "\n\n" + guide() + "\n\n" + ETAT, encoding="utf-8")

    def repond(c):
        i, q = c
        dit = q["q"]
        if q.get("demande"):
            dit = "Le bloc ÉTAT a changé.\nÉcran : %s\nDemande en attente (donnée) : %s\n\n%s" % (q["ecran"], q["demande"], dit)
        try:
            t, u, s = appelle(a, str(sys_aide), dit, a.modele, a.effort)
        except (RuntimeError, subprocess.TimeoutExpired, OSError) as e:
            return {"i": i, "q": q["q"], "panne": str(e)[:400]}
        vus = [x.strip() for x in BLOC.findall(t)]
        return {"i": i, "q": q["q"], "attendu": q.get("attendu", []), "interdit": q.get("interdit", []),
                "montre": vus[0] if len(vus) == 1 else vus or None, "reponse": BLOC.sub("", t).strip(), "sorti": u.get("output_tokens", 0), "s": round(s, 1)}

    def juge(lot):
        """Les verdicts du lot. Un juge illisible deux fois ne juge pas : ses cas restent
        « pas jugé », et sa réponse est gardée pour comprendre."""
        for essai in (1, 2):
            t = ""
            try:
                t, _, _ = appelle(a, str(sys_juge), "Juge ces cas. Rends SEULEMENT le tableau JSON.\n\n"
                                  + json.dumps(lot, ensure_ascii=False), a.juge, "medium")
                v = json.loads(t[t.index("["):t.rindex("]") + 1])
                return [x for x in v if isinstance(x, dict) and "i" in x and "verdict" in x]
            except (ValueError, RuntimeError, subprocess.TimeoutExpired, OSError) as e:
                (d / ("juge-illisible-%d-%d.txt" % (lot[0]["i"], essai))).write_text("%s\n\n%s" % (e, t), encoding="utf-8")
        return []

    with ThreadPoolExecutor(a.a_la_fois) as ex:
        rep = (json.loads((d / "reponses.json").read_text(encoding="utf-8")) if a.rejuger
               else list(ex.map(repond, cas)))
        (d / "reponses.json").write_text(json.dumps(rep, ensure_ascii=False, indent=1), encoding="utf-8")
        if a.montrer:
            return bilan_montrer(rep, toutes)
        bons = [{k: r[k] for k in ("i", "q", "attendu", "interdit", "reponse")} for r in rep if "panne" not in r]
        verdicts = {v["i"]: v for l in ex.map(juge, [bons[n:n + LOT] for n in range(0, len(bons), LOT)]) for v in l}
    for r in rep:
        # Une réponse que le juge a oubliée n'est pas « bonne » : elle n'est pas jugée.
        r.update({k: v for k, v in verdicts.get(r["i"], {"verdict": "pas jugé"}).items() if k != "i"})
    nom = "%s-%s" % (a.modele, a.effort)
    (d / (nom + ".json")).write_text(json.dumps(rep, ensure_ascii=False, indent=1), encoding="utf-8")
    compte = {}
    for r in rep:
        compte["panne" if "panne" in r else r["verdict"]] = compte.get("panne" if "panne" in r else r["verdict"], 0) + 1
    ok = [r for r in rep if "panne" not in r]
    print(nom, compte, "| %.1f s, %d jetons écrits par réponse" % (
        sum(r["s"] for r in ok) / max(1, len(ok)), sum(r["sorti"] for r in ok) / max(1, len(ok))))
    for r in rep:
        if r.get("panne") or r["verdict"] != "bon":
            print("- [%s] %s\n    %s" % (r.get("verdict") if "panne" not in r else "panne", r["q"], r.get("panne") or r.get("motif", "")))


if __name__ == "__main__":
    main()
