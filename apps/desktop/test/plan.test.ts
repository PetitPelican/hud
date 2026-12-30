// Les décisions de l'application de bureau : où est le cockpit, ce qui sort de
// la fenêtre, où elle se rouvre, ce que dit l'icône de la zone de notification.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BAR_HEIGHT, allowed, decide, fitBounds, gesteRecent, inside, isDark, outside, overlay, readSettings, remoteUrl, toast, trayText, urgent, waitingSessions } from "../src/plan.ts";

test("l'adresse d'un cockpit distant : du web, sans secret dedans, ramenée à son origine", () => {
  assert.equal(remoteUrl("https://mac.exemple.ts.net:4400/chemin?x=1"), "https://mac.exemple.ts.net:4400");
  assert.equal(remoteUrl("  http://192.0.2.7:4400  "), "http://192.0.2.7:4400");
  assert.equal(remoteUrl("https://moi:secret@mac.exemple"), null);
  assert.equal(remoteUrl("https://moi@mac.exemple"), null);
  assert.equal(remoteUrl("file:///C:/Windows"), null);
  assert.equal(remoteUrl("javascript:alert(1)"), null);
  assert.equal(remoteUrl("pas une adresse"), null);
  assert.equal(remoteUrl(""), null);
  assert.equal(remoteUrl("   "), null);
  assert.equal(remoteUrl(undefined), null);
  assert.equal(remoteUrl(4400), null);
});

test("les réglages : une adresse propre ou rien ; un fichier absent ou abîmé ne règle rien", () => {
  assert.deepEqual(readSettings('{"url":"https://mac.exemple:4400/"}'), { url: "https://mac.exemple:4400" });
  assert.deepEqual(readSettings('{"url":"ftp://mac.exemple"}'), { url: null });
  assert.deepEqual(readSettings("{}"), { url: null });
  assert.deepEqual(readSettings("null"), { url: null });
  assert.deepEqual(readSettings("{ pas du json"), { url: null });
  assert.deepEqual(readSettings(""), { url: null });
  assert.deepEqual(readSettings(null), { url: null });
});

test("le port voulu : on s'y branche si c'est notre cockpit, on le prend s'il est libre, sinon on va ailleurs", () => {
  assert.equal(decide("free"), "spawn");
  assert.equal(decide({ cockpit: true, ours: true }), "attach");
  assert.equal(decide({ cockpit: true, ours: false }), "elsewhere"); // le cockpit de quelqu'un d'autre, ou d'un autre dossier de données
  assert.equal(decide("busy"), "elsewhere");
});

test("ce qui reste dans la fenêtre : le cockpit seul ; ce qui part au navigateur : le web et le courrier", () => {
  const o = "http://127.0.0.1:4400";
  assert.equal(inside("http://127.0.0.1:4400/api/sessions/x/file?path=a", o), true);
  assert.equal(inside("http://127.0.0.1:4400", o), true);
  assert.equal(inside("http://127.0.0.1:4401/", o), false); // autre port, autre origine
  assert.equal(inside("http://127.0.0.1:44001/", o), false); // un port qui commence pareil n'est pas le même
  assert.equal(inside("https://127.0.0.1:4400/", o), false);
  assert.equal(inside("http://127.0.0.1.exemple.com:4400/", o), false);
  assert.equal(inside("http://localhost:4400/", o), false);
  assert.equal(inside("about:blank", o), false);
  assert.equal(inside("data:text/html,x", "null"), false); // deux origines opaques ne sont pas la même
  assert.equal(inside("pas une adresse", o), false);
  assert.equal(outside("https://example.com/a"), true);
  assert.equal(outside("http://example.com"), true);
  assert.equal(outside("mailto:quelqu-un@example.com"), true);
  assert.equal(outside("file:///C:/Windows/System32/calc.exe"), false);
  assert.equal(outside("javascript:alert(1)"), false);
  assert.equal(outside("ms-settings:privacy"), false);
  assert.equal(outside("vscode://file/x"), false);
  assert.equal(outside(""), false);
});

test("une page n'emmène une adresse au navigateur que dans la seconde d'un geste de l'humain", () => {
  assert.equal(gesteRecent(0, 500), false); // jamais touchée
  assert.equal(gesteRecent(10_000, 10_000), true);
  assert.equal(gesteRecent(10_000, 11_000), true);
  assert.equal(gesteRecent(10_000, 11_001), false);
  assert.equal(gesteRecent(10_000, 9_000), false); // une horloge qui recule n'ouvre rien
});

test("les permissions : celles dont le cockpit se sert, à lui seul", () => {
  const o = "http://127.0.0.1:4400";
  for (const p of ["notifications", "clipboard-read", "clipboard-sanitized-write", "fullscreen"]) assert.equal(allowed(p, o + "/", o), true, p);
  for (const p of ["media", "geolocation", "openExternal", "hid", "serial", "usb", "display-capture", "midiSysex", "fileSystem"]) assert.equal(allowed(p, o + "/", o), false, p);
  assert.equal(allowed("notifications", "https://example.com/", o), false);
  assert.equal(allowed("notifications", undefined, o), false);
  assert.equal(allowed("notifications", "null", o), false); // une page dans un cadre isolé
});

test("la fenêtre se rouvre où elle était, si elle y tient encore ; sinon elle revient en vue", () => {
  const ecran = { x: 0, y: 0, width: 1920, height: 1040 };
  const second = { x: 1920, y: 0, width: 1280, height: 984 };
  assert.deepEqual(fitBounds(null, [ecran]), { width: 1280, height: 860, maximized: false });
  assert.deepEqual(fitBounds({ x: 100, y: 80, width: 1000, height: 700, maximized: true }, [ecran]), { width: 1000, height: 700, x: 100, y: 80, maximized: true });
  // Sur le second écran tant qu'il est là ; débranché, la fenêtre ne reste pas hors de vue.
  const laBas = { x: 2100, y: 50, width: 900, height: 700 };
  assert.deepEqual(fitBounds(laBas, [ecran, second]), { width: 900, height: 700, x: 2100, y: 50, maximized: false });
  assert.deepEqual(fitBounds(laBas, [ecran]), { width: 900, height: 700, maximized: false });
  // Barre de titre au-dessus de l'écran, ou fenêtre presque toute sortie par un bord : on recentre.
  assert.equal(fitBounds({ x: 100, y: -60, width: 900, height: 700 }, [ecran]).x, undefined);
  assert.equal(fitBounds({ x: 100, y: 1020, width: 900, height: 700 }, [ecran]).x, undefined);
  assert.equal(fitBounds({ x: -850, y: 100, width: 900, height: 700 }, [ecran]).x, undefined);
  assert.equal(fitBounds({ x: 1870, y: 100, width: 900, height: 700 }, [ecran]).x, undefined);
  assert.equal(fitBounds({ x: -700, y: 100, width: 900, height: 700 }, [ecran]).x, -700); // deux cents points encore visibles
  // Ni plus petite que le minimum, ni plus grande que l'écran ; des valeurs absurdes ne passent pas.
  assert.deepEqual(fitBounds({ width: 50, height: 50 }, [ecran]), { width: 380, height: 520, maximized: false });
  assert.deepEqual(fitBounds({ width: 5000, height: 4000 }, [ecran]), { width: 1920, height: 1040, maximized: false });
  assert.deepEqual(fitBounds({ x: "12", y: null, width: Number.NaN, height: Infinity }, [ecran]), { width: 1280, height: 860, maximized: false });
  assert.deepEqual(fitBounds({ x: 10.4, y: 20.6, width: 800.5, height: 600.2 }, [ecran]), { width: 801, height: 600, x: 10, y: 21, maximized: false });
  assert.deepEqual(fitBounds("abîmé", []), { width: 1280, height: 860, maximized: false });
});

const s = (id: string, status: string, over: object = {}) => ({ id, title: "Session " + id, provider: "claude" as const, status: status as "idle", updatedAt: 1, archived: false, ...over });

test("l'icône dit qui attend et qui travaille ; son menu propose les sessions qui attendent, la plus récente d'abord", () => {
  assert.equal(trayText([]), "HUD");
  assert.equal(trayText([s("a", "idle"), s("b", "closed"), s("c", "error")]), "HUD");
  assert.equal(trayText([s("a", "waiting_permission")]), "HUD — 1 session t'attend");
  assert.equal(trayText([s("a", "waiting_permission"), s("b", "waiting_question"), s("c", "running")]), "HUD — 2 sessions t'attendent, 1 agent au travail");
  assert.equal(trayText([s("a", "running"), s("b", "running")]), "HUD — 2 agents au travail");
  assert.equal(trayText([s("a", "waiting_question", { archived: true }), s("b", "running", { archived: true })]), "HUD"); // une session rangée ne réclame rien
  const liste = [s("vieille", "waiting_permission", { updatedAt: 1 }), s("travaille", "running", { updatedAt: 9 }), s("recente", "waiting_question", { updatedAt: 5 }), s("rangee", "waiting_question", { updatedAt: 7, archived: true })];
  assert.deepEqual(waitingSessions(liste).map((x) => x.id), ["recente", "vieille"]);
  assert.equal(waitingSessions(Array.from({ length: 9 }, (_, i) => s("s" + i, "waiting_permission", { updatedAt: i }))).length, 5);
  assert.deepEqual(waitingSessions(Array.from({ length: 9 }, (_, i) => s("s" + i, "waiting_permission", { updatedAt: i })), 2).map((x) => x.id), ["s8", "s7"]);
});

test("une notification du système : la même règle que le téléphone, et rien quand la fenêtre est sous les yeux", () => {
  assert.deepEqual(toast("running", s("a", "waiting_permission"), false), { title: "Session a", body: "Claude attend ton autorisation" });
  assert.deepEqual(toast("running", s("a", "waiting_question", { provider: "antigravity" }), false), { title: "Session a", body: "Antigravity te pose une question" });
  assert.deepEqual(toast("running", s("a", "idle"), false), { title: "Session a", body: "Claude a terminé" });
  assert.deepEqual(toast("running", s("a", "error"), false), { title: "Session a", body: "Claude s'est arrêté sur une erreur" });
  assert.deepEqual(toast("running", s("a", "idle"), false, "Bureau"), { title: "Session a · Bureau", body: "Claude a terminé" }, "un agent d'un autre poste dit lequel");
  assert.equal(toast("running", s("a", "waiting_permission"), true), null);
  assert.equal(toast("waiting_permission", s("a", "waiting_permission"), false), null); // rien n'a changé
  assert.equal(toast(undefined, s("a", "idle"), false), null); // une session qui naît au repos n'a rien fini
  assert.equal(toast("idle", s("a", "running"), false), null);
  assert.equal(urgent("waiting_permission"), true);
  assert.equal(urgent("waiting_question"), true);
  assert.equal(urgent("idle"), false);
  assert.equal(urgent("error"), false);
});

test("les boutons de la fenêtre prennent le fond que l'écran annonce, et des signes qui s'y lisent", () => {
  assert.equal(isDark("#191918"), true);
  assert.equal(isDark("#FAF9F5"), false);
  assert.equal(isDark(" #faf9f5 "), false);
  assert.equal(isDark("#000"), true);
  assert.equal(isDark("#fff"), false);
  assert.equal(isDark("#7f7f7f"), true); // juste sous le milieu
  assert.equal(isDark("#818181"), false); // juste au-dessus
  assert.equal(isDark("#0000ff"), true); // un bleu vif est sombre pour l'œil
  assert.equal(isDark("#ffff00"), false); // un jaune vif est clair
  assert.equal(isDark("#00ff00"), false); // un vert vif aussi : l'œil pèse le vert plus que le rouge ou le bleu
  assert.equal(isDark("#f00"), true); // la forme courte se lit comme la longue
  assert.equal(isDark("#ff0"), false);
  assert.equal(isDark("rgb(0, 0, 0)"), null);
  assert.equal(isDark("#12345"), null);
  assert.equal(isDark(""), null);
  assert.deepEqual(overlay("#191918", false), { color: "#191918", symbolColor: "#FAF9F5", height: BAR_HEIGHT });
  assert.deepEqual(overlay(" #faf9f5 ", true), { color: "#faf9f5", symbolColor: "#191918", height: BAR_HEIGHT });
  // Rien d'annoncé, ou rien de lisible : le thème du système décide.
  assert.deepEqual(overlay(null, true), { color: "#191918", symbolColor: "#FAF9F5", height: BAR_HEIGHT });
  assert.deepEqual(overlay(undefined, false), { color: "#FAF9F5", symbolColor: "#191918", height: BAR_HEIGHT });
  assert.deepEqual(overlay("transparent", true), { color: "#191918", symbolColor: "#FAF9F5", height: BAR_HEIGHT });
  assert.deepEqual(overlay("", false), { color: "#FAF9F5", symbolColor: "#191918", height: BAR_HEIGHT });
  assert.equal(BAR_HEIGHT, 52); // la hauteur de la rangée du haut de l'écran (voir la feuille de style)
});
