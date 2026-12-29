# Deux agents de terminal inventés, pour l'essai des tâches de fond : leurs fiches et leurs journaux.
import datetime, json, os, re, sys, time

demo, fond, actif = os.path.realpath(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3])
claude = os.path.join(demo, "claude")


def line(role, content, **more):
    at = datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")
    return json.dumps({"type": role, "timestamp": at, "message": {"role": role, "content": content}, **more}) + "\n"


def geste(call, command, description):
    return line("assistant", [{"type": "tool_use", "id": call, "name": "Bash", "input": {"command": command, "description": description}}])


def agent(pid, conv, name, status, journal):
    cwd = os.path.join(demo, "projets", "Atelier", name)
    project = os.path.join(claude, "projects", re.sub(r"[^A-Za-z0-9]", "-", cwd))
    os.makedirs(cwd, exist_ok=True)
    os.makedirs(project, exist_ok=True)
    with open(os.path.join(project, conv + ".jsonl"), "w") as f:
        f.write(journal)
    with open(os.path.join(claude, "sessions", f"{pid}.json"), "w") as f:
        json.dump({"pid": pid, "sessionId": conv, "cwd": cwd, "name": name, "kind": "interactive", "entrypoint": "cli", "status": status}, f)
    return os.path.join(project, conv + ".jsonl")


agent(fond, "11111111-2222-4333-8444-555555555555", "captures", "shell",
      line("user", "lance les captures") + geste("a", "sh captures.sh", "Capture les écrans retouchés")
      + line("user", [{"type": "tool_result", "tool_use_id": "a", "content": "ok"}], toolUseResult={"backgroundTaskId": "b1"})
      + line("assistant", [{"type": "text", "text": "Les captures tournent."}]))
journal = agent(actif, "66666666-2222-4333-8444-555555555555", "essais", "busy", line("user", "passe les essais"))
# La commande s'écrit une fois l'agent suivi : un geste d'avant ne se relit pas.
time.sleep(2)
with open(journal, "a") as f:
    f.write(geste("c", "npm test", "Passe les essais"))
