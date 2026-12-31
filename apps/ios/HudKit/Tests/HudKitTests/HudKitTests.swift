import Foundation
import Testing
@testable import HudKit

private func events(_ list: [(String, String)]) -> [HudEvent] {
    list.enumerated().map { i, e in
        let json = #"{"seq":\#(i + 1),"sessionId":"s","provider":"claude","timestamp":\#(1000 * i),"type":"\#(e.0)","payload":\#(e.1)}"#
        return try! JSONDecoder().decode(HudEvent.self, from: Data(json.utf8))
    }
}

private func session(_ id: String, _ status: String, _ at: Int, cwd: String = "/x/Boutique/web", extra: String = "") -> Session {
    let json = #"{"id":"\#(id)","provider":"claude","title":"\#(id)","cwd":"\#(cwd)","model":null,"mode":null,"status":"\#(status)","createdAt":0,"updatedAt":\#(at),"lastSeq":0\#(extra)}"#
    return try! JSONDecoder().decode(Session.self, from: Data(json.utf8))
}

private let projects = [Project(name: "Portfolio · Photos", path: "/x/Portfolio/agents/photos")]

private func shown(_ blocks: [Block]) -> [String] { blocks.map { "\($0.title): " + $0.rows.map { String(repeating: "  ", count: $0.depth) + $0.label }.joined(separator: ", ") } }

@Test func ceuxQuiAttendentSontEnTeteEtNeSeRepetentPas() {
    let blocks = Listing.agents([
        session("a", "idle", 1, cwd: "/x/Boutique/web"), session("b", "waiting_permission", 2, cwd: "/x/Boutique/api"),
        session("c", "waiting_question", 5, cwd: "/x/Portfolio/agents/photos"), session("d", "idle", 3, cwd: "/x/Boutique/tests"),
        session("range", "idle", 9, extra: #","archived":true"#), session("parle", "idle", 9, extra: #","kind":"chat""#),
    ], sections: [], projects: projects, arrangement: Arrangement())
    #expect(shown(blocks) == ["À suivre: Photos, api", "Boutique: tests, web"])
}

@Test func uneFileEnPauseResteEnHautEtUnArretSeDitSansYRester() {
    let list = [
        session("a", "idle", 1, cwd: "/x/P/pause", extra: #","queuePaused":true"#),
        session("b", "idle", 2, cwd: "/x/P/arret", extra: #","halted":"limit""#),
        session("c", "idle", 3, cwd: "/x/P/calme"),
    ]
    let shownNow = shown(Listing.agents(list, sections: [], projects: [], arrangement: Arrangement()))
    #expect(shownNow == ["À suivre: pause", "P: arret, calme"])
    // Arrêté et pas encore lu : en haut, comme tout travail fini.
    var seen = Seen()
    seen.see([session("b", "running", 1, cwd: "/x/P/arret")], open: nil)
    seen.see(list, open: nil)
    #expect(shown(Listing.agents(list, sections: [], projects: [], arrangement: Arrangement(), seen: seen)).first == "À suivre: arret, pause")
    #expect(Listing.statusGroup(list[1]) == "Erreur")
}

@Test func unAgentAvecUneTacheDeFondResteASuivre() {
    let list = [
        session("a", "idle", 1, cwd: "/x/P/fond", extra: #","tasks":[{"id":"b1","kind":"shell","title":"Captures","since":1}]"#),
        session("b", "running", 2, cwd: "/x/P/actif", extra: #","doing":"execute""#),
        session("c", "idle", 3, cwd: "/x/P/calme"),
    ]
    #expect(shown(Listing.agents(list, sections: [], projects: [], arrangement: Arrangement())) == ["À suivre: actif, fond", "P: calme"])
    #expect(list[0].tasks?.first?.title == "Captures")
    #expect(list[1].doing == "execute")
}

@Test func epinglesSectionsEtFillesSousLeurMere() {
    let blocks = Listing.agents([
        session("veille", "idle", 1, extra: #","pinned":true"#),
        session("mere", "idle", 2),
        session("fille", "idle", 3, extra: #","parentId":"mere""#),
        session("note", "idle", 4, extra: #","sectionId":"s1""#),
    ], sections: [ListSection(id: "s1", name: "Essais", position: 0)], projects: [], arrangement: Arrangement())
    #expect(shown(blocks) == ["Épinglés: web", "Essais: note", "Boutique: web,   fille"])
}

@Test func unAgentOuvertDansUnTerminalPorteSonNom() {
    let list = [session("HUD", "idle", 1, cwd: "/x/Agentic/hud", extra: #","outside":true"#)]
    #expect(shown(Listing.agents(list, sections: [], projects: [], arrangement: Arrangement())) == ["Agentic: HUD"])
}

@Test func leRangementSeChange() {
    let list = [session("a", "idle", 10, cwd: "/x/P/zeta"), session("b", "idle", 20, cwd: "/x/P/alpha")]
    #expect(shown(Listing.agents(list, sections: [], projects: [], arrangement: Arrangement(group: .none, sort: .updated))) == [": alpha, zeta"])
    let busy = [session("a", "running", 10, cwd: "/x/P/zeta"), list[1]]
    #expect(shown(Listing.agents(busy, sections: [], projects: [], arrangement: Arrangement(group: .status))) == ["À suivre: zeta", "Au repos: alpha"])
}

@Test func leNonLuSAllumeQuandUnTravailFinitSansQuOnRegarde() {
    var seen = Seen()
    seen.see([session("a", "idle", 1), session("b", "running", 1)], open: nil)
    #expect(!seen.unread(session("a", "idle", 1)))
    seen.see([session("b", "idle", 2)], open: nil)
    #expect(seen.unread(session("b", "idle", 2)))
    seen.see([session("b", "idle", 3)], open: "b")
    #expect(!seen.unread(session("b", "idle", 3)))
}

@Test func lueSurUnAutreAppareilElleLEstIciAussi() {
    var seen = Seen()
    seen.see([session("a", "running", 1)], open: nil)
    seen.see([session("a", "idle", 2)], open: nil)
    #expect(seen.unread(session("a", "idle", 2)))
    // `session` donne `lastSeq` 1 : lue jusque-là, le point s'éteint.
    seen.see([session("a", "idle", 2, extra: #","readSeq":1"#)], open: nil)
    #expect(!seen.unread(session("a", "idle", 2)))
}

@Test func sousGardePasDeToujours() {
    let options = #""options":[{"optionId":"a","name":"Allow","kind":"allow_once"},{"optionId":"s","name":"Always","kind":"allow_always"},{"optionId":"r","name":"No","kind":"reject_once"}]"#
    var t = Timeline()
    t.apply(events([("permission_request", #"{"requestId":"1","title":"ls",\#(options)}"#), ("permission_request", #"{"requestId":"2","title":"git push","guard":"Rien ne sort sans ton accord",\#(options)}"#)]))
    #expect(t.pending[0].always?.id == "s")
    #expect(t.pending[1].always == nil)
    #expect(t.pending[1].allow?.id == "a" && t.pending[1].reject?.id == "r")
}

@Test func unPlanLuALEcranGardeSesNoms() {
    var t = Timeline()
    let options = #""options":[{"optionId":"1","name":"Valider, et demander avant de modifier","kind":"allow_once"},{"optionId":"esc","name":"Continuer le plan","kind":"reject_once"}]"#
    t.apply(events([("permission_request", #"{"requestId":"tty_abc_2","title":"Valider le plan ?",\#(options)}"#)]))
    #expect(!t.pending[0].plain)
    #expect(t.pending[0].heading == "Valider le plan ?")
}

@Test func lesChoixDUnTerminalGardentLeurNom() {
    var t = Timeline()
    let options = #""options":[{"optionId":"0","name":"Autoriser","kind":"allow_once"},{"optionId":"1","name":"Passer en mode auto","kind":"allow_always"},{"optionId":"2","name":"Refuser","kind":"reject_once"}]"#
    t.apply(events([("permission_request", #"{"requestId":"tty_abc_1","title":"ls",\#(options)}"#)]))
    #expect(t.pending[0].always == nil)
    #expect(t.pending[0].standing.map { $0.label(onScreen: true) } == ["Passer en mode auto"])
}

@Test func lesTachesEtLaPlacePriseSeLisent() {
    var t = Timeline()
    t.apply(events([("plan", #"{"entries":[{"title":"Écrire l'essai","status":"in_progress"}]}"#), ("context_usage", #"{"used":84000,"size":200000}"#)]))
    #expect(t.tasks.map(\.title) == ["Écrire l'essai"])
    #expect(t.context == 0.42)
}

@Test func leFilRegroupeTexteEtOutils() {
    var t = Timeline()
    t.apply(events([
        ("user_message", #"{"text":"Salut"}"#),
        ("assistant_text_delta", #"{"text":"Je "}"#),
        ("assistant_text_delta", #"{"text":"regarde."}"#),
        ("tool_use_start", #"{"toolCallId":"a","title":"Lire","kind":"read","status":"pending","paths":[]}"#),
        ("tool_use_start", #"{"toolCallId":"b","title":"ls","kind":"execute","status":"pending","paths":[]}"#),
        ("tool_use_update", #"{"toolCallId":"a","status":"completed"}"#),
    ]))
    #expect(t.items.count == 3)
    #expect(t.items[1].content == .assistant("Je regarde."))
    guard case .tools(let tools) = t.items[2].content else { Issue.record("pas un groupe d'outils"); return }
    #expect(tools.map(\.status) == ["completed", "pending"])
    #expect(Timeline.summary(tools) == "1 fichier lu · 1 commande exécutée (en cours…)")
}

@Test func unRejeuNeDoublePasEtUneDemandeSeFerme() {
    let e = events([
        ("permission_request", #"{"requestId":"r","title":"echo","options":[{"optionId":"allow","name":"Autoriser","kind":"allow_once"}]}"#),
        ("permission_resolved", #"{"requestId":"r","optionId":"allow","outcome":"selected"}"#),
    ])
    var t = Timeline()
    t.apply([e[0]])
    #expect(t.pending.map(\.requestId) == ["r"])
    t.apply(e)
    #expect(t.pending.isEmpty)
    #expect(t.lastSeq == 2)
}

@Test func uneQuestionAttendPuisSeRepond() {
    var t = Timeline()
    t.apply(events([("question_request", #"{"requestId":"q","questions":[{"question":"Quelle couleur ?","multiSelect":false,"options":[{"label":"Bleu"}]}]}"#)]))
    #expect(t.asks.first?.questions.first?.options.first?.label == "Bleu")
}

@Test func leTexteSeDecoupeEnBlocs() {
    let blocks = Markdown.blocks("# Titre\n\nun\ndeux\n\n```sh\nls -l\n```\n- a\n- b")
    #expect(blocks == [.heading(1, "Titre"), .paragraph("un\ndeux"), .code("sh", "ls -l"), .bullet("a"), .bullet("b")])
}

@Test func laRepriseAttendDeMoinsEnMoinsSouvent() {
    #expect((0...6).map { Backoff.delay(attempt: $0) } == [0.0, 1, 2, 4, 8, 15, 15])
}

@Test func lAlerteScelleeParLeServiceSOuvreIci() throws {
    let sealed = "AQEBAQEBAQEBAQEBDcP93uTTiSzr9plSA1YZE4TZdpt87hkpelQgCgmUVNSs2GfF7jGpoi0XO3ioEYDQ6jnTIC6P3XOAMMJ5o0f24eCDfAosvgcPT3p4DMdLdrpprQJbb6VsDwATa5TS/bx6L+Y95citea5ALQ93vWJyFyxwNHAaF9JI8GXr"
    let alert = try SealedAlert.open(sealed, key: Data(repeating: 7, count: 32))
    #expect(alert.body == "echo bonjour")
    #expect(alert.allow == "allow" && alert.requestId == "r1")
    #expect(throws: (any Error).self) { try SealedAlert.open(sealed, key: Data(repeating: 8, count: 32)) }
}

@Test func lAdresseSaisieSeNettoie() {
    #expect(HudClient.url("mac.exemple.ts.net:4400")?.absoluteString == "https://mac.exemple.ts.net:4400")
    #expect(HudClient.url(" https://mac.exemple.ts.net:4400/ ")?.absoluteString == "https://mac.exemple.ts.net:4400")
    #expect(HudClient.url("http://127.0.0.1:4400")?.absoluteString == "http://127.0.0.1:4400")
    #expect(HudClient.url("http://exemple.com") == nil)
}

@Test func unFichierDeSecretsNeSeJointPas() {
    #expect(throws: (any Error).self) { try Attach.text(name: ".env.local", data: Data("A=1".utf8)) }
    #expect(throws: (any Error).self) { try Attach.text(name: "cle.p8", data: Data("x".utf8)) }
    #expect((try? Attach.text(name: "notes.md", data: Data("bonjour".utf8)))?.contains("bonjour") == true)
}

@Test func lesReglagesSeDisentEnFrancais() {
    let models = [Named(id: "default", name: "Default", description: "Opus 5.6"), Named(id: "o", name: "Opus 5.6"), Named(id: "h", name: "Haiku 5.5")]
    #expect(Labels.models(models, current: "default").checked == "o")
    #expect(Labels.model(models, current: "default") == "Opus 5.6")
    #expect(Labels.mode(Named(id: "acceptEdits", name: "Accept Edits")).name == "Accept edits")
    #expect(Labels.dangerous("bypassPermissions") && !Labels.dangerous("auto"))
}

@Test func uneQuestionRepondueResteDansLeFil() {
    var t = Timeline()
    t.apply(events([
        ("user_message", #"{"text":"vas-y"}"#),
        ("question_request", #"{"requestId":"q","questions":[{"question":"Quelle couleur ?","multiSelect":false,"options":[{"label":"Bleu"}]}]}"#),
        ("question_resolved", #"{"requestId":"q","outcome":"answered","answers":[{"selected":[],"other":"bleu nuit"}]}"#),
    ]))
    #expect(t.asks.isEmpty)
    #expect(t.items.last?.content == .answered([Answered(question: "Quelle couleur ?", answer: "bleu nuit")]))
    #expect(t.turnStart == 0)
}

@Test func leNombreEtSonMotSAccordent() {
    #expect(Labels.pluriel(0, "section") == "0 section")
    #expect(Labels.pluriel(1, "extension active", "extensions actives") == "1 extension active")
    #expect(Labels.pluriel(3, "extension active", "extensions actives") == "3 extensions actives")
    #expect(Labels.pluriel(2, "dépôt") == "2 dépôts")
}

@Test func leTravailDUnTourTientEnUneLigne() {
    func tool(_ kind: String, _ status: String = "completed") -> Tool { Tool(id: kind, title: kind, kind: kind, status: status) }
    #expect(Timeline.recap(thinking: true, tools: [tool("read"), tool("read"), tool("edit")]) == "Réflexion, 2 fichiers lus, 1 modifié")
    #expect(Timeline.recap(thinking: false, tools: [tool("execute", "failed")]) == "1 commande, 1 échec")
}

@Test func leMotifDUneGardeSeDitCommeUneQuestion() {
    var t = Timeline()
    t.apply(events([("permission_request", #"{"requestId":"1","title":"git push","guard":"GARDE : envoi vers la branche principale","options":[]}"#)]))
    #expect(t.pending.first?.guardQuestion == "Envoi vers la branche principale ?")
}

@Test func unTableauSeLitEnCases() {
    let blocks = Markdown.blocks("Avant\n\n| Nom | Prix |\n|---|--:|\n| `a|b` | 1 \\| 2 |\n| c | |\n\nAprès")
    #expect(blocks == [.paragraph("Avant"), .table([["Nom", "Prix"], ["`a|b`", "1 | 2"], ["c", ""]]), .paragraph("Après")])
    // Une phrase avec une barre, une ligne de tirets, un bloc de code : pas des tableaux.
    #expect(Markdown.blocks("a | b\nc") == [.paragraph("a | b\nc")])
    #expect(Markdown.blocks("```\na | b\n---|---\n```") == [.code("", "a | b\n---|---")])
}

@Test func unNomDeFichierSeReconnait() {
    #expect(Markdown.file("src/total.ts") == "src/total.ts")
    #expect(Markdown.file("README.md:12") == "README.md")
    #expect(Markdown.file("a.ts:3-9") == "a.ts")
    for no in ["npm test", "store.path", "/.md", "https://a.b/c.html", "*.ts", "1.2", "--x.md", "@a/b.js"] { #expect(Markdown.file(no) == nil, "\(no)") }
}

@Test func deuxLignesDuMemeNomSeDepartagentParLeurTitre() throws {
    func s(_ id: String, _ cwd: String, _ title: String) throws -> Session {
        try JSONDecoder().decode(Session.self, from: Data(#"{"id":"\#(id)","provider":"claude","title":"\#(title)","cwd":"\#(cwd)","status":"idle","updatedAt":1,"lastSeq":0}"#.utf8))
    }
    let rows = Listing.agents([try s("a", "/p/web", "Panier"), try s("b", "/p/web", "Accueil"), try s("c", "/p/api", "Stock")], sections: [], projects: [], arrangement: Arrangement()).flatMap(\.rows)
    #expect(Dictionary(uniqueKeysWithValues: rows.map { ($0.id, $0.detail) }) == ["a": "Panier", "b": "Accueil", "c": nil])
    // La deuxième ligne de l'iPhone : le titre qui départage, puis le dernier mot de l'agent.
    #expect(rows.map(Listing.detail).compactMap { $0 }.sorted() == ["Accueil", "Panier"])
    var said = rows[0]
    (said.detail, said.session.preview) = ("Panier", "\n## **Total** corrigé dans `panier.js`\nsuite")
    #expect(Listing.detail(said) == "Panier · Total corrigé dans panier.js")
}

@Test func unePageEcriteSOuvreDepuisLeFil() {
    var t = Timeline()
    t.apply(events([
        ("tool_use_start", #"{"toolCallId":"1","title":"Write","kind":"edit","status":"pending","paths":["/p/index.html"]}"#),
        ("tool_use_update", #"{"toolCallId":"1","status":"completed"}"#),
        ("tool_use_start", #"{"toolCallId":"2","title":"Read","kind":"read","status":"completed","paths":["/p/b.html"]}"#),
    ]))
    guard case .tools(let tools) = t.items.first?.content else { return #expect(Bool(false)) }
    #expect(tools.filter(\.isPage).map(\.path) == ["/p/index.html"])
}

@Test func uneCommandeDuFilNePartJamaisDElleMeme() {
    #expect(Markdown.command("sh", "npm test -- prix\n") == "npm test -- prix")
    #expect(Markdown.command("bash", "cd app\nrm -rf dist") == nil)
    #expect(Markdown.command("zsh", "echo a\recho b") == nil)
    #expect(Markdown.command("sh", "echo \u{1B}[201~ b") == nil)
    #expect(Markdown.command("console", "$ npm test") == nil)
    #expect(Markdown.command("swift", "let a = 1") == nil)
}

@Test func glisserUneLigneChangeLOrdreEtLaSection() throws {
    var rows = [session("a", "idle", 1, cwd: "/p/a"), session("b", "idle", 1, cwd: "/p/b"), session("c", "idle", 1, cwd: "/p/c")]
    rows[0].sectionId = "s1"
    rows[1].sectionId = "s1"
    let sections = [ListSection(id: "s1", name: "Un", position: 0), ListSection(id: "s2", name: "Deux", position: 1)]
    rows[2].sectionId = "s2"
    let blocks = Listing.agents(rows, sections: sections, projects: [], arrangement: Arrangement())
    let lines = Listing.lines(blocks, folded: [])
    // [Un, a, b, Deux, c] : b passe devant a, puis sous « Deux ».
    #expect(Listing.move(lines, blocks: blocks, from: 2, to: 1) == .session("b", order: ["b", "a", "c"], section: nil))
    #expect(Listing.move(lines, blocks: blocks, from: 2, to: 5) == .session("b", order: ["a", "c", "b"], section: "s2"))
    #expect(Listing.move(lines, blocks: blocks, from: 3, to: 0) == .section("s2", after: nil, before: "s1"))
    #expect(Listing.move(lines, blocks: blocks, from: 2, to: 3) == nil)
    let manual = Listing.agents(rows, sections: sections, projects: [], arrangement: { var a = Arrangement(sort: .manual); a.order = ["b", "a"]; return a }())
    #expect(manual.first?.rows.map(\.id) == ["b", "a"])
}


@Test func unProjetSeGlisseEtGardeSaPlace() throws {
    let rows = [session("a", "idle", 1, cwd: "/x/Alpha/web"), session("b", "idle", 1, cwd: "/x/Beta/web"), session("c", "idle", 1, cwd: "/x/Beta/api")]
    var a = Arrangement()
    let blocks = Listing.agents(rows, sections: [], projects: [], arrangement: a)
    #expect(blocks.map(\.title) == ["Alpha", "Beta"])
    let lines = Listing.lines(blocks, folded: [])
    // [Alpha, a, Beta, c, b] : « Beta » passe devant, qu'on le lâche sur l'en-tête d'Alpha ou dans ses lignes.
    #expect(Listing.move(lines, blocks: blocks, from: 2, to: 0) == .folders(["Beta", "Alpha"]))
    #expect(Listing.move(lines, blocks: blocks, from: 2, to: 1) == .folders(["Beta", "Alpha"]))
    #expect(Listing.move(lines, blocks: blocks, from: 0, to: 4) == .folders(["Beta", "Alpha"]))
    a.folders = ["Beta", "Alpha"]
    #expect(Listing.agents(rows, sections: [], projects: [], arrangement: a).map(\.title) == ["Beta", "Alpha"])
    // Un rangement enregistré avant cette version se relit.
    let old = try JSONEncoder().encode(Arrangement())
    #expect(try JSONDecoder().decode(Arrangement.self, from: old).folders == nil)
}

@Test func leVerdictDeLaSemaineSeDitEnUnePhrase() {
    let now = Date(timeIntervalSince1970: 1_800_000_000)
    func week(_ used: Double, _ daysPassed: Double) -> [UsageLimit] {
        [UsageLimit(name: "Semaine", window: "week", used: used, resetsAt: (now.timeIntervalSince1970 + (7 - daysPassed) * 86_400) * 1000)]
    }
    #expect(week(25, 2.8).quotaVerdict(now: now) == QuotaVerdict(title: "Tu as de la marge.", detail: "À ce rythme, tu finis la semaine vers 63 %."))
    #expect(week(60, 2.8).quotaVerdict(now: now)?.title.hasPrefix("La semaine sera pleine ") == true)
    #expect(week(9, 0.5).quotaVerdict(now: now)?.title == "Trop tôt pour prévoir.")
    #expect(week(100, 3).quotaVerdict(now: now)?.title == "Limite « Semaine » atteinte.")
    #expect(week(25, 2.8)[0].elapsed(now: now).map { ($0 * 100).rounded() } == 40)
}

@Test func unDossierPasseDevantLesSectionsEtYReste() {
    var rows = [session("a", "idle", 1, cwd: "/p/a"), session("b", "idle", 1, cwd: "/p/b"), session("c", "idle", 1, cwd: "/x/Agentic/hud")]
    rows[0].sectionId = "s1"
    rows[1].sectionId = "s2"
    let sections = [ListSection(id: "s1", name: "Un", position: 0), ListSection(id: "vide", name: "Vide", position: 1), ListSection(id: "s2", name: "Deux", position: 2)]
    var a = Arrangement()
    let titles = { Listing.agents(rows, sections: sections, projects: [], arrangement: a).map(\.title) }
    #expect(titles() == ["Un", "Deux", "Agentic"])
    let blocks = Listing.agents(rows, sections: sections, projects: [], arrangement: a)
    let lines = Listing.lines(blocks, folded: Set(blocks.map(\.id)))
    let top = ["group:Agentic", "section:s1", "section:s2"]
    #expect(Listing.move(lines, blocks: blocks, from: 2, to: 0) == .mixed(order: top, moved: "group:Agentic"))
    a.place(top, sections: sections)
    #expect(titles() == ["Agentic", "Un", "Deux"])
    // Entre deux sections : la place se compte aussi avec la section vide, qui ne se voit pas.
    a.place(["section:s1", "group:Agentic", "section:s2"], sections: sections)
    #expect(titles() == ["Un", "Agentic", "Deux"])
    // Remis en bas, il y reste.
    a.place(["section:s1", "section:s2", "group:Agentic"], sections: sections)
    #expect(titles() == ["Un", "Deux", "Agentic"])
}

@Test func leRondMontreLaLimiteLaPlusRemplie() throws {
    let json = #"[{"name":"5 heures","window":"session","used":19},{"name":"Tous les modèles","window":"week","used":58},{"name":"Fable","window":"week","used":12}]"#
    let limits = try JSONDecoder().decode([UsageLimit].self, from: Data(json.utf8))
    #expect(limits.headline?.used == 58)
    #expect([UsageLimit]().headline == nil)
}

@Test func leFilNeMontreQueSaFin() {
    let ids = Array(1...10)
    #expect(windowStart(ids, shown: 4, pinned: nil) == 6)
    #expect(windowStart([1, 2], shown: 4, pinned: nil) == 0)
    #expect(windowStart(ids, shown: 4, pinned: 3) == 2)
    // Une ligne épinglée dans la fin ne raccourcit pas la fenêtre.
    #expect(windowStart(ids, shown: 4, pinned: 9) == 6)
    #expect(windowStart([], shown: 4, pinned: 3) == 0)
}

@Test func unLienDArtefactMeneASaPage() throws {
    let json = #"[{"sessionId":"s","path":"m/index.html","name":"index.html","title":"Maquette","updatedAt":1,"url":"https://claude.ai/artifact/AbC"}]"#
    let pages = try JSONDecoder().decode([PageEntry].self, from: Data(json.utf8))
    #expect(pages.published(URL(string: "https://claude.ai/artifact/AbC")!)?.title == "Maquette")
    #expect(pages.published(URL(string: "https://claude.ai/code/artifact/AbC")!) != nil)
    #expect(pages.published(URL(string: "https://claude.ai/artifact/autre")!) == nil)
    #expect(pages.published(URL(string: "https://exemple.fr/artifact/AbC")!) == nil)
}

@Test func laReponseAUneQuestionNeSeMontreQuUneFois() {
    let question = ("question_request", #"{"requestId":"q","questions":[{"question":"Quelle couleur ?","multiSelect":false,"options":[{"label":"Bleu"}]}]}"#)
    let reponse = ("question_resolved", #"{"requestId":"q","outcome":"answered","answers":[{"selected":["Bleu"]}]}"#)
    let trace = Item.Content.answered([Answered(question: "Quelle couleur ?", answer: "Bleu")])
    var t = Timeline()
    t.apply(events([question, reponse, ("user_message", #"{"text":"Quelle couleur ? Bleu","repond":"q"}"#)]))
    #expect(t.items.map(\.content) == [trace])
    // Avec une image, elle seule s'ajoute.
    var avec = Timeline()
    avec.apply(events([question, reponse, ("user_message", #"{"text":"Quelle couleur ? Bleu","repond":"q","attachments":[{"id":"a.png"}]}"#)]))
    #expect(avec.items.map(\.content) == [trace, .user("", attachments: ["a.png"])])
    // La question n'est pas dans ce qu'on a chargé : le message reste.
    var seul = Timeline()
    seul.apply(events([("user_message", #"{"text":"Bleu","repond":"q"}"#)]))
    #expect(seul.items.map(\.content) == [.user("Bleu", attachments: [])])
}

@Test func lesReperesDeHudSeLisentAuFil() {
    var t = Timeline()
    t.apply(events([
        ("context_usage", #"{"used":50,"size":100}"#),
        ("history", #"{"role":"notice","text":"<harnais-cto>Pose du harnais en cours.</harnais-cto>"}"#),
        ("history", #"{"role":"notice","text":"<conversation-videe>Conversation vidée.</conversation-videe>"}"#),
        ("history", #"{"role":"notice","text":"<harnais-cto>Harnais en place.</harnais-cto>"}"#),
        ("history", #"{"role":"notice","text":"<system-reminder>rien</system-reminder>"}"#),
    ]))
    #expect(t.items.map(\.content) == [.mark("Harnais en place."), .mark("Conversation vidée.")])
    #expect(t.context == nil)
}

@Test func unAvertissementEnRouteNeRetirePasLaDemande() {
    var t = Timeline()
    t.apply(events([
        ("permission_request", #"{"requestId":"p","title":"Lancer","options":[]}"#),
        ("error", #"{"message":"Conversation neuve","enCours":true}"#),
    ]))
    #expect(t.pending.count == 1)
    #expect(t.items.map(\.content) == [.error("Conversation neuve")])
}

@Test func uneQuestionReponduHorsDeHudGardeSonTexte() {
    var t = Timeline()
    t.apply(events([
        ("question_request", #"{"requestId":"q","questions":[{"question":"Quelle couleur ?","multiSelect":false,"options":[{"label":"Bleu"}]}]}"#),
        ("question_resolved", #"{"requestId":"q","outcome":"answered"}"#),
    ]))
    #expect(t.items.last?.content == .answered([Answered(question: "Quelle couleur ?", answer: "Répondu hors de HUD")]))
}

@Test func enTeteQuiDemandePuisFiniPasLuPuisAuTravail() {
    var seen = Seen()
    seen.marks = ["fini": .new, "lu": .idle]
    let list = [session("zoe", "running", 9, cwd: "/x/B/zoe"), session("ana", "running", 1, cwd: "/x/B/ana"),
                session("fini", "idle", 3, cwd: "/x/B/fini"), session("demande", "waiting_question", 2, cwd: "/x/B/demande"),
                session("lu", "idle", 4, cwd: "/x/B/lu")]
    let blocks = Listing.agents(list, sections: [], projects: [], arrangement: Arrangement(), seen: seen)
    #expect(shown(blocks) == ["À suivre: demande, fini, ana, zoe", "B: lu"])
    // Ouverte alors qu'elle n'était pas lue, elle reste en tête tant qu'on la lit.
    seen.marks["fini"] = .idle
    #expect(shown(Listing.agents(list, sections: [], projects: [], arrangement: Arrangement(), seen: seen, held: "fini")) == ["À suivre: demande, fini, ana, zoe", "B: lu"])
    #expect(shown(Listing.agents(list, sections: [], projects: [], arrangement: Arrangement(), seen: seen)) == ["À suivre: demande, ana, zoe", "B: fini, lu"])
}

@Test func unTravailFiniPendantQueLAppEtaitFermeeAUnPoint() {
    let dit = { (texte: String, at: Int) in session("a", "idle", at, extra: #","preview":"\#(texte)""#) }
    var seen = Seen()
    seen.see([dit("avant", 1)], open: nil)
    #expect(!seen.unread(dit("avant", 1)))
    seen.see([dit("avant", 2)], open: nil) // un réglage, un titre : rien de neuf à lire
    #expect(!seen.unread(dit("avant", 2)))
    seen.see([dit("la réponse", 3)], open: nil)
    #expect(seen.unread(dit("la réponse", 3)))
    seen.see([dit("la réponse", 3)], open: "a")
    #expect(!seen.unread(dit("la réponse", 3)))
}

@Test func unProjetSortiEnTeteGardeSaPlaceQuandOnEnGlisseUnAutre() {
    var a = Arrangement()
    a.place(["group:Agentic", "group:Soleil", "group:Experts"], sections: [])
    a.place(["group:Experts", "group:Agentic"], sections: []) // Soleil est entièrement en tête à ce moment
    #expect(a.folders == ["Experts", "Agentic", "Soleil"])
    #expect(Arrangement.keeping(["a", "b", "c", "d"], ["d", "a", "c"]) == ["d", "a", "b", "c"])
}

@Test func unArtefactPublieASaCarte() {
    var t = Timeline()
    t.apply(events([
        ("tool_use_start", #"{"toolCallId":"a","title":"mcp__claude-artifacts__publish_files","kind":"other","status":"in_progress","input":{"title":"Soleil · Exercices","files":[{"as":"index.html","path":"/tmp/x/index.html"}]},"paths":[]}"#),
        ("tool_use_update", #"{"toolCallId":"a","status":"completed","output":"Published at https://claude.ai/artifact/1WV5WHEkh2 (v1)"}"#),
        ("tool_use_start", #"{"toolCallId":"b","title":"mcp__claude-artifacts__publish_files","kind":"other","status":"in_progress","input":{"title":"Refusée","files":[]},"paths":[]}"#),
        ("tool_use_update", #"{"toolCallId":"b","status":"failed","output":"refusé https://claude.ai/artifact/zz"}"#),
        ("tool_use_start", #"{"toolCallId":"c","title":"mcp__claude-artifacts__read_artifact","kind":"other","status":"completed","input":{},"paths":[]}"#),
        ("tool_use_update", #"{"toolCallId":"c","output":"https://claude.ai/artifact/lu"}"#),
    ]))
    guard case .tools(let tools) = t.items[0].content else { Issue.record("pas d'outils"); return }
    #expect(tools.compactMap(\.artifact) == [Artifact(title: "Soleil · Exercices", url: URL(string: "https://claude.ai/artifact/1WV5WHEkh2")!)])
}

@Test func lesLignesAjouteesEtRetireesSeComptent() {
    var t = Timeline()
    t.apply(events([
        ("tool_use_start", #"{"toolCallId":"a","title":"Edit x","kind":"edit","status":"in_progress","paths":["/p/x"]}"#),
        ("tool_use_update", #"{"toolCallId":"a","status":"completed","diff":{"path":"/p/x","oldText":"un\ndeux\ntrois","newText":"un\n2\ntrois\nquatre"}}"#),
        ("tool_use_start", #"{"toolCallId":"b","title":"Write y","kind":"edit","status":"completed","paths":["/p/y"]}"#),
        ("tool_use_update", #"{"toolCallId":"b","diff":{"path":"/p/y","oldText":null,"newText":"a\nb\n"}}"#),
        ("tool_use_start", #"{"toolCallId":"c","title":"Edit z","kind":"edit","status":"failed","paths":["/p/z"]}"#),
        ("tool_use_update", #"{"toolCallId":"c","diff":{"path":"/p/z","oldText":"a","newText":"b"}}"#),
    ]))
    guard case .tools(let tools) = t.items[0].content else { Issue.record("pas d'outils"); return }
    #expect(Timeline.changes(tools).map { [$0.added, $0.removed] } == [4, 1])
    #expect(Timeline.changes([]) == nil)
}

@Test func uneImageLueSeMontre() {
    var t = Timeline()
    t.apply(events([
        ("tool_use_start", #"{"toolCallId":"a","title":"Read /t/ecran.PNG","kind":"read","status":"completed","paths":["/t/ecran.PNG"]}"#),
        ("tool_use_start", #"{"toolCallId":"b","title":"Read /t/note.md","kind":"read","status":"completed","paths":["/t/note.md"]}"#),
        ("tool_use_start", #"{"toolCallId":"c","title":"Read /t/casse.png","kind":"read","status":"failed","paths":["/t/casse.png"]}"#),
    ]))
    guard case .tools(let tools) = t.items[0].content else { Issue.record("pas d'outils"); return }
    #expect(tools.filter(\.showsImage).map(\.id) == ["a"])
}

private let deuxQuestions = Ask(requestId: "q", questions: [
    Question(question: "Base ?", header: nil, multiSelect: false, options: [.init(label: "SQLite", description: nil), .init(label: "Postgres", description: nil)]),
    Question(question: "Briques ?", header: nil, multiSelect: true, options: [.init(label: "Notifications", description: nil), .init(label: "Aperçu", description: nil)]),
])

@Test func onChoisitPuisOnValideQuestionParQuestion() {
    var d = AskDraft(deuxQuestions)
    #expect(d.page == 0)
    #expect(!d.answered(0))
    #expect(d.next() == nil && d.page == 0) // rien de choisi : on reste
    d.toggle("SQLite")
    d.toggle("Postgres")
    #expect(d.picked(0) == ["Postgres"]) // un seul choix
    #expect(d.next() == nil && d.page == 1)
    d.toggle("Aperçu")
    d.toggle("Notifications")
    #expect(d.next() == [.init(selected: ["Postgres"]), .init(selected: ["Notifications", "Aperçu"])])
}

@Test func onRevientEnArriereEtLaReponseEcriteRemplaceLeChoix() {
    var d = AskDraft(deuxQuestions)
    d.go(1)
    d.toggle("Aperçu")
    // La dernière répondue, la première pas encore : on y est ramené.
    #expect(d.next() == nil && d.page == 0)
    d.toggle("SQLite")
    d.write("une autre")
    #expect(d.picked(0).isEmpty)
    d.go(9)
    #expect(d.page == 1)
    #expect(d.next() == [.init(selected: [], other: "une autre"), .init(selected: ["Aperçu"])])
}

@Test func unMessageEcritSansReseauAttendSonTourEtNeSePerdPas() throws {
    var o = Outbox()
    o.add(.init(id: "1", sessionId: "a", text: "un"))
    o.add(.init(id: "2", sessionId: "a", text: "deux", images: [Picture(mimeType: "image/png", data: "x")]))
    o.add(.init(id: "3", sessionId: "b", host: "poste", text: "ailleurs"))
    // Gardé sur disque : l'app fermée puis rouverte le retrouve.
    o = try JSONDecoder().decode(Outbox.self, from: JSONEncoder().encode(o))
    #expect(o.next(host: nil)?.id == "1")
    #expect(o.next(host: "poste")?.id == "3")
    let removed = o.remove("1")
    let un = try #require(removed)
    #expect(o.next(host: nil)?.id == "2")
    // Refusé par le service : il reste visible, avec la raison, sans bloquer les suivants.
    o.refuse(un, "session inconnue")
    #expect(o.next(host: nil)?.id == "2")
    #expect(o.list("a", host: nil).map(\.id) == ["1", "2"])
    #expect(o.list("a", host: nil).first?.refused == "session inconnue")
    o.retry("1")
    #expect(o.next(host: nil)?.id == "1")
}

@Test func lesPagesSeRangentParAgentLePlusRecentDAbord() throws {
    func page(_ s: String, _ path: String, _ at: Int) throws -> PageEntry {
        try JSONDecoder().decode(PageEntry.self, from: Data(#"{"sessionId":"\#(s)","path":"\#(path)","name":"p.html","updatedAt":\#(at)}"#.utf8))
    }
    let folders = PageFolder.group([
        try page("a", "a.html", 1), try page("b", "b.html", 5), try page("a", "c.html", 9),
        try page("a", "livrables/vitrine/d.html", 3), try page("parti", "e.html", 2),
    ], sessions: [session("a", "idle", 1, cwd: "/x/Boutique/web"), session("b", "idle", 1, cwd: "/x/Boutique/api")], projects: [])
    #expect(folders.map(\.label) == ["web", "api", "Autres"])
    #expect(folders[0].pages.map(\.path) == ["c.html", "livrables/vitrine/d.html", "a.html"])
}

@Test func unDossierFaitALaMainLeTriEtLeFiltreRangentLesPages() throws {
    func page(_ path: String, _ title: String, _ at: Int, url: Bool = false) throws -> PageEntry {
        try JSONDecoder().decode(PageEntry.self, from: Data(#"{"sessionId":"a","path":"\#(path)","name":"p.html","title":"\#(title)","updatedAt":\#(at)\#(url ? #","url":"https://claude.ai/artifact/x""# : "")}"#.utf8))
    }
    let pages = [try page("1.html", "Zèbre", 9), try page("2.html", "Abri", 5, url: true), try page("3.html", "Mur", 1)]
    let sessions = [session("a", "idle", 1, cwd: "/x/Boutique/web")]
    var shelf = PageShelf()
    shelf.folders = [.init(id: "d", name: "À montrer"), .init(id: "v", name: "Vide")]
    shelf.file(["/x/Boutique/web/2.html"], in: "d")
    let folders = PageFolder.group(pages, sessions: sessions, projects: [], shelf: shelf)
    #expect(folders.map(\.label) == ["À montrer", "Vide", "web"])
    #expect(folders[0].pages.map(\.path) == ["2.html"])
    #expect(folders[2].pages.map(\.path) == ["1.html", "3.html"])
    #expect(PageFolder.order(pages, sessions: sessions, sort: .name).map(\.path) == ["2.html", "3.html", "1.html"])
    shelf.opened["/x/Boutique/web/3.html"] = 100
    #expect(PageFolder.order(pages, sessions: sessions, shelf: shelf, sort: .opened).map(\.path) == ["3.html", "1.html", "2.html"])
    #expect(PageFolder.order(pages, sessions: sessions, filter: .published).map(\.path) == ["2.html"])
    shelf.hide(["/x/Boutique/web/1.html"], true)
    #expect(PageFolder.order(pages, sessions: sessions, shelf: shelf).map(\.path) == ["2.html", "3.html"])
    #expect(PageFolder.order(pages, sessions: sessions, shelf: shelf, filter: .hidden).map(\.path) == ["1.html"])
    shelf.remove(folder: "d")
    #expect(shelf.filed.isEmpty)
    #expect(shelf.folders.map(\.name) == ["Vide"])
}

@Test func unRefusNommeLeMessageEtLaSession() throws {
    let json = #"{"type":"error","message":"trop de messages","sessionId":"s","clientId":"c1"}"#
    guard case .failure(_, let sessionId, let clientId) = try JSONDecoder().decode(ServerMessage.self, from: Data(json.utf8)) else {
        Issue.record("un refus n'est pas lu comme un refus")
        return
    }
    #expect(sessionId == "s")
    #expect(clientId == "c1")
}

@Test func lesGestesSansReseauAttendentAvecLesMessages() throws {
    var o = Outbox()
    func geste(_ id: String, _ act: Outbox.Act) { o.add(.init(id: id, sessionId: "a", text: id, act: act)) }
    geste("1", .init("queue_pause", paused: true))
    geste("2", .init("unqueue", queueId: "q1"))
    geste("3", .init("queue_pause", paused: false))
    geste("4", .init("queue_move", queueId: "q3", toIndex: 0))
    geste("5", .init("queue_edit", queueId: "q2", text: "corrigé"))
    // De deux choix pareils, seul le dernier part.
    #expect(o.items.map(\.id) == ["2", "3", "4", "5"])
    let queued = ["q1", "q2", "q3"].map { Queued(id: $0, text: $0) }
    let after = queueAfter(o.items.compactMap(\.act), queued, paused: true)
    #expect(after.queued.map(\.id) == ["q3", "q2"])
    #expect(after.queued.map(\.text) == ["q3", "corrigé"])
    #expect(!after.paused)
    // Sur le disque et retour, puis la trame dit les noms du protocole, sans ce qui ne sert qu'ici.
    let kept = try JSONDecoder().decode(Outbox.self, from: JSONEncoder().encode(o))
    #expect(kept.items.last?.act == o.items.last?.act)
    let stop = Outbox.Act("cancel", turn: 12).frames("a")
    #expect(stop.count == 1 && stop[0].keys.sorted() == ["sessionId", "type"])
    #expect(Outbox.Act("queue_clear", ids: ["q1", "q2"]).frames("a").map { $0["queueId"] as? String } == ["q1", "q2"])
    let reply = Outbox.Act("answer", requestId: "r", answers: [.init(selected: ["Oui"])]).frames("a")[0]
    #expect((reply["answers"] as? [[String: Any]])?.first?["selected"] as? [String] == ["Oui"])
}


@Test func corrigerUnMessageEnFileYGardeSesImages() throws {
    var o = Outbox()
    let photo = Picture(mimeType: "image/jpeg", data: "AAAA")
    o.add(.init(id: "1", sessionId: "a", text: "1", act: .init("queue_edit", queueId: "q", text: "avec", images: [photo])))
    o.add(.init(id: "2", sessionId: "a", text: "2", act: .init("queue_edit", queueId: "q", text: "sans la vieille", drop: ["x.jpg"])))
    // Une correction qui porte des images ne remplace pas l'autre et n'est pas remplacée : rien ne se perd en route.
    o.add(.init(id: "3", sessionId: "a", text: "3", act: .init("queue_edit", queueId: "q", text: "fin")))
    #expect(o.items.map(\.id) == ["1", "2", "3"])
    let after = queueAfter(o.items.compactMap(\.act), [Queued(id: "q", text: "avant", images: ["x.jpg", "y.jpg"])], paused: false)
    #expect(after.queued[0].text == "fin")
    #expect(after.queued[0].images == ["y.jpg"])
    #expect(after.queued[0].added == [photo])
    let frame = o.items[0].act!.frames("a")[0]
    #expect((frame["images"] as? [[String: Any]])?.first?["data"] as? String == "AAAA")
    #expect(o.items[1].act!.frames("a")[0]["drop"] as? [String] == ["x.jpg"])
}

@Test func uneCitationEstUnBlocEtSeCopieSansSesMarques() {
    let text = "Passe-lui :\n\n> « Mets **Néon moyen** et le mode\n> tout autoriser. »\n\nPuis `npm test` :\n- un"
    #expect(Markdown.blocks(text) == [.paragraph("Passe-lui :"), .quote("« Mets **Néon moyen** et le mode\ntout autoriser. »"), .paragraph("Puis `npm test` :"), .bullet("un")])
    #expect(Markdown.plain(text) == "Passe-lui :\n\n« Mets Néon moyen et le mode\ntout autoriser. »\n\nPuis npm test :\n\n• un")
}

@Test func unAgentRenommeGardeSonNomEtSaCasse() {
    let hudCasse = session("HUD", "idle", 1, cwd: "/x/Agentic/hud")
    let renomme = session("MonAgent", "idle", 2, cwd: "/x/Agentic/api", extra: #","titleFixed":true"#)
    let auto = session("Une phrase de démarrage", "idle", 3, cwd: "/x/Agentic/web")
    #expect(Listing.label(hudCasse, projects: []) == "HUD")
    #expect(Listing.label(renomme, projects: []) == "MonAgent")
    #expect(Listing.label(auto, projects: []) == "web")
}

@Test func unArtefactAntigravityEtUneImageLueSeMontrentDansLeFil() {
    let artPath = "/Users/demo/.gemini/antigravity-cli/brain/2240ebe2-26ad-49e5-9e31-44251ce5ee81/miniatures-exercices.md"
    let imgPath = "/Users/demo/Agentic/Soleil/planche.png"
    var t = Timeline()
    t.apply(events([
        ("tool_use_start", #"{"toolCallId":"a1","title":"File miniatures-exercices.md","kind":"edit","status":"in_progress","input":{"Path":"\#(artPath)","ArtifactMetadata":{"UserFacing":true,"RequestFeedback":false,"Summary":"4 pistes"}}}"#),
        ("tool_use_update", #"{"toolCallId":"a1","status":"completed"}"#),
        ("tool_use_start", #"{"toolCallId":"i1","title":"File planche.png","kind":"read","status":"in_progress","input":{"Path":"\#(imgPath)"}}"#),
        ("tool_use_update", #"{"toolCallId":"i1","status":"completed"}"#),
    ]))
    guard case .tools(let tools) = t.items.first?.content else { Issue.record("outils absents"); return }
    #expect(tools.count == 2)
    #expect(tools[0].artifact?.title == "Miniatures exercices")
    #expect(tools[0].artifact?.url.path == artPath)
    #expect(Timeline.antigravityArtifactPath(artPath) == "@artifact/miniatures-exercices.md")
    #expect(tools[1].showsImage == true)
    #expect(tools[1].path == imgPath)
}

// ── « À faire », les questions restées sans réponse, vider et redémarrer, OpenCode ──

private let todoJSON = #"""
{"presente":true,"lignes":[
 {"cle":"a1","s":"attend","c":" ","t":"Choisir la couleur du bandeau","d":"","fin":""},
 {"cle":"b1","s":"cours","c":">","t":"Stock","d":"","fin":"tout est vert","n":2,"etape":"p:b2","etapes":[{"titre":"Besoin","etat":"fait"},{"titre":"Colonne","etat":"ici"},{"titre":"Remise","etat":"a-faire"}]},
 {"cle":"c1","s":"suite","c":" ","t":"Un","d":"détail","fin":""},{"cle":"c2","s":"suite","c":" ","t":"Deux","d":"","fin":""},{"cle":"c3","s":"suite","c":" ","t":"Trois","d":"","fin":""},
 {"cle":"d1","s":"comm","c":"~","t":"Commencée","d":"","fin":""},{"cle":"e1","s":"fini","c":"x","t":"Finie","d":"","fin":""}
],"sommeil":[{"cle":"f1","t":"Dort","le":"2026-12-30","etapes":3}]}
"""#

@Test func laTodoSeLitEtSeRangeParEtat() throws {
    let todo = try JSONDecoder().decode(TodoList.self, from: Data(todoJSON.utf8))
    #expect(todo.present)
    #expect(todo.lines(.waiting).map(\.title) == ["Choisir la couleur du bandeau"])
    #expect(todo.lines(.next).map(\.key) == ["c1", "c2", "c3"])
    let now = try #require(todo.lines(.now).first)
    #expect(now.tick == "p:b2") // la case d'un chantier vaut pour son étape
    #expect(now.stepLine == "Étape 2 sur 3 : Colonne")
    #expect(todo.asleep.first?.since == "Chantier de 3 étapes · en sommeil depuis le 30/12")
    let none = try JSONDecoder().decode(TodoList.self, from: Data(#"{"presente":false}"#.utf8))
    #expect(!none.present && none.lines.isEmpty)
    // Un état qu'une version plus récente inventerait ne fait pas disparaître la liste.
    let later = try JSONDecoder().decode(TodoList.self, from: Data(#"{"presente":true,"lignes":[{"cle":"z","s":"nouveau","c":" ","t":"Z","d":"","fin":""}]}"#.utf8))
    #expect(later.lines(.next).map(\.key) == ["z"])
}

@Test func laListeDeLaSessionDonneLesEtapesDeMaintenant() throws {
    let todo = try JSONDecoder().decode(TodoList.self, from: Data(todoJSON.utf8))
    let plan = [AgentTask(title: "Lire", status: "completed"), AgentTask(title: "Coder", status: "in_progress")]
    #expect(todo.with(plan).lines(.now).first?.stepLine == "Étape 2 sur 2 : Coder")
    #expect(todo.with([AgentTask(title: "Lire", status: "completed")]) == todo)
    let bare = TodoList().with(plan)
    #expect(bare.lines(.now).first?.title == "Coder")
    #expect(bare.lines(.now).first?.fixed == true)
}

@Test func uneTacheDeplaceeDitDevantLaquelleElleSePose() {
    let keys = ["a", "b", "c", "d"]
    // Les rangs d'une liste iOS : `to` se compte avant le retrait.
    #expect(TodoGesture.move(keys, from: 0, to: 3) == .move(key: "a", before: "d"))
    #expect(TodoGesture.move(keys, from: 3, to: 0) == .move(key: "d", before: "a"))
    #expect(TodoGesture.move(keys, from: 1, to: 4) == .move(key: "b", before: nil))
    #expect(TodoGesture.move(keys, from: 1, to: 1) == nil)
    #expect(TodoGesture.move(keys, from: 1, to: 2) == nil)
}

@Test func unGesteSEcritCommeLeServiceLAttend() throws {
    func json(_ g: TodoGesture) throws -> NSDictionary { try #require(JSONSerialization.jsonObject(with: JSONEncoder().encode(g)) as? NSDictionary) }
    #expect(try json(.check(key: "a", done: true)) == ["type": "cocher", "cle": "a", "fait": true])
    #expect(try json(.add("x")) == ["type": "ajouter", "texte": "x"])
    #expect(try json(.move(key: "a", before: nil)) == ["type": "deplacer", "cle": "a", "avant": NSNull()])
    #expect(try json(.first(key: "a")) == ["type": "premier", "cle": "a"])
    #expect(try json(.now(key: "a")) == ["type": "maintenant", "cle": "a"])
    #expect(try json(.remove(key: "a")) == ["type": "retirer", "cle": "a"])
    #expect(try json(.wake(key: "a")) == ["type": "reprendre", "cle": "a"])
}

@Test func lesQuestionsSeRangentParUrgenceEtLesDelaisseesALaFin() {
    var t = Timeline()
    t.apply(events([
        ("question_request", #"{"requestId":"vieille","questions":[{"question":"Vieille ?","options":[]}]}"#),
        ("turn_complete", #"{"stopReason":"end_turn"}"#),
        ("question_request", #"{"requestId":"cote","questions":[{"question":"De côté ?","options":[]}]}"#),
        ("question_deferred", #"{"requestId":"cote","afterMs":300000}"#),
        ("question_request", #"{"requestId":"libre","questions":[{"question":"Libre ?","options":[]}]}"#),
        ("question_request", #"{"requestId":"presse","deferAfterMs":300000,"questions":[{"question":"Pressée ?","options":[]}]}"#),
    ]))
    #expect(t.asks.byUrgency.map(\.requestId) == ["presse", "libre", "vieille", "cote"])
    #expect(t.asks.filter(\.awaited).map(\.requestId) == ["libre", "presse"])
    #expect(t.asks.first { $0.requestId == "presse" }?.askedAt == 5000)
    #expect(t.asks.first { $0.requestId == "cote" }?.deferredAt == 3000)
}

@Test func leSuiviGardeLaQuestionEntiereMemeAncienne() {
    var log = SessionLog()
    log.apply(events([("question_request", #"{"requestId":"q","questions":[{"question":"Quelle couleur ?","multiSelect":true,"options":[{"label":"Bleu"}]}]}"#)]))
    #expect(log.asks.first?.questions.first?.options.map(\.label) == ["Bleu"])
    log.apply(events([("x", "{}"), ("question_resolved", #"{"requestId":"q","outcome":"dismissed"}"#)]))
    #expect(log.asks.isEmpty)
}

@Test func uneTacheQuiPoseLaMemeQuestionNeSeMontreQuUneFois() {
    let ask = HudKit.Ask(requestId: "q", questions: [Question(question: "Choisir la couleur du bandeau ?", header: nil, multiSelect: false, options: [])])
    #expect([ask].same(as: "Choisir la couleur du bandeau")?.requestId == "q")
    #expect([ask].same(as: "Décider : choisir la couleur du bandeau")?.requestId == "q")
    #expect([ask].same(as: "couleur") == nil) // trop court pour en être sûr
    #expect([ask].same(as: "") == nil)
}

@Test func redemarrerDitPourquoiIlNePeutPasEtCeQuIlArrete() {
    #expect(Restart.blocked(session("a", "running", 1)) == "Il travaille : attends la fin de son tour.")
    #expect(Restart.blocked(session("a", "waiting_question", 1)) == "Il attend ta réponse : réponds d'abord.")
    #expect(Restart.blocked(session("a", "idle", 1, extra: #","sousAgents":2"#)) == "Ses sous-agents travaillent encore.")
    #expect(Restart.blocked(session("a", "idle", 1, extra: #","outside":true"#)) == "Il est ouvert dans un terminal : redémarre-le là-bas.")
    #expect(Restart.blocked(session("a", "idle", 1)) == nil)
    let tasks = #","tasks":[{"id":"1","kind":"shell","title":"un","since":0},{"id":"2","kind":"shell","title":"deux","since":0},{"id":"3","kind":"serve","title":"trois","since":0}]"#
    #expect(Restart.stops(session("a", "idle", 1, extra: tasks)) == "Arrête ce qui tourne en arrière-plan : un, deux et 1 autre.")
    #expect(Restart.said("web", .init(reprise: true, eteint: nil)) == "web a redémarré, sa conversation reprend.")
    #expect(Restart.said("web", .init(reprise: true, eteint: true)) == "web est éteint : il prendra tout à son prochain message.")
    #expect(Restart.said("web", .init(reprise: false, eteint: nil)) == "web a redémarré, mais sa conversation n'a pas pu être rouverte : il repart d'une neuve.")
}

@Test func openCodeSeProposeQuandLeServiceLeSert() {
    #expect(Engines.name("opencode") == "OpenCode")
    #expect(Engines.others(than: "claude", ready: ["claude", "antigravity", "opencode"]) == ["antigravity", "opencode"])
    #expect(Engines.others(than: "opencode", ready: ["claude", "antigravity"]) == ["claude", "antigravity"])
    // Un service d'avant ne dit rien : les deux d'origine.
    #expect(Engines.others(than: "claude", ready: []) == ["antigravity"])
    #expect(SessionLog().markdown({ var s = session("a", "idle", 1); s.provider = "opencode"; return s }()).contains("OpenCode"))
}

@Test func unDetailCoupeAuRetourDeLiaisonGardeSesComptesEtSaPage() {
    var t = Timeline()
    t.apply(events([
        ("tool_use_start", #"{"toolCallId":"e","title":"Edit","kind":"edit","status":"pending"}"#),
        ("tool_use_update", #"{"toolCallId":"e","status":"completed","diff":{"path":"/x/a.js","oldText":null,"newText":"","compte":{"plus":12,"moins":3}},"coupe":{"diff":2}}"#),
        ("tool_use_start", #"{"toolCallId":"p","title":"Artifact","kind":"other","status":"pending","input":{"title":"Maquette"}}"#),
        ("tool_use_update", #"{"toolCallId":"p","status":"completed","coupe":{"output":4}}"#),
    ]))
    guard case .tools(let tools) = t.items.first?.content else { Issue.record("outils absents"); return }
    #expect(tools[0].added == 12 && tools[0].removed == 3)
    #expect(tools[1].artifact == nil)
    #expect(t.trimmed == ["p": 4])
    t.fill("p", output: "En ligne : https://claude.ai/artifact/abc")
    guard case .tools(let after) = t.items.first?.content else { return }
    #expect(after[1].artifact?.title == "Maquette")
    #expect(t.trimmed.isEmpty)
}

@Test func leCompteDUnAgentEtSesJauges() throws {
    let session = try JSONDecoder().decode(Session.self, from: Data(#"{"id":"a","provider":"claude","title":"T","cwd":"/t","status":"idle","updatedAt":1,"lastSeq":0,"account":"Perso","accountId":"claude-default","accountNext":{"id":"claude-pro","nom":"Pro"}}"#.utf8))
    let profiles = try JSONDecoder().decode([AccountProfile].self, from: Data(#"[{"id":"claude-default","provider":"claude","label":"Compte principal","nom":"Perso"},{"id":"claude-pro","provider":"claude","label":"Pro"}]"#.utf8))
    #expect(Accounts.seen(session, among: profiles) == SeenAccount(id: "claude-default", name: "Perso", next: "Pro", several: true))
    #expect(Accounts.seen(session, among: [profiles[0]])?.several == false)
    let usage = try JSONDecoder().decode(PlanUsage.self, from: Data(#"{"available":true,"limits":[{"name":"Tous les modèles","window":"week","used":65.3,"resetsAt":null},{"name":"Session en cours","window":"session","used":6.6,"resetsAt":null},{"name":"Fable","window":"week","used":90,"resetsAt":null}],"bloque":{"jusqua":null}}"#.utf8))
    #expect(Accounts.gauges(usage).map(\.name) == ["Session", "Semaine"])
    #expect(Accounts.gauges(usage).map(\.used) == [7, 65])
    #expect(Accounts.blocked(usage) == "Bloqué")
    #expect(Accounts.blocked(nil) == nil)
    let message = try JSONDecoder().decode(ServerMessage.self, from: Data(#"{"type":"alerte_conso","alerte":{"cle":"k","accountId":"claude-default","compte":"Perso","seuil":70,"utilise":72,"resetsAt":null,"agents":[{"sessionId":null,"titre":"OPS","neufs":1200}]}}"#.utf8))
    guard case .usageAlert(let alert) = message else { Issue.record("avis non lu"); return }
    #expect(alert.seuil == 70 && alert.agents.first?.titre == "OPS")
}

@Test func ceQuiTourneEnParallele() throws {
    func event(_ seq: Int, _ type: String, _ payload: String) throws -> HudEvent {
        try JSONDecoder().decode(HudEvent.self, from: Data(#"{"seq":\#(seq),"sessionId":"s","timestamp":1000,"type":"\#(type)","payload":\#(payload)}"#.utf8))
    }
    var t = Timeline()
    t.apply([
        try event(1, "subagent", #"{"id":"a","title":"Étude","kind":"Explore","state":"running","startedAt":1000}"#),
        try event(2, "subagent_step", #"{"id":"a","n":0,"toolCallId":"f","title":"Lit offres.html","kind":"read","status":"completed"}"#),
        try event(3, "background_command", #"{"id":"c","toolCallId":"b","title":"Serveur","command":"npm run dev","state":"running","suivie":false,"startedAt":2000}"#),
    ])
    #expect(t.parallel.map(\.says) == ["Lit offres.html", "Commande en arrière-plan"])
    #expect(t.parallel.map(\.state) == [.working, .unknown])
    #expect(t.parallel[0].stateLine(now: 181_000, kind: "Explore") == "Au travail depuis 3 min, recherche")
    t.apply([
        try event(4, "subagent", #"{"id":"a","title":"Étude","state":"done","startedAt":1000,"endedAt":46000,"result":"**Offre B**"}"#),
    ])
    #expect(t.parallel[0].says == "Offre B")
    #expect(t.agents[0].steps.count == 1)
    t.apply([try event(5, "user_message", #"{"text":"merci"}"#)])
    #expect(t.parallel.map(\.name) == ["Serveur"])
}

@Test func leBandeauDeLaCopie() throws {
    func banner(_ json: String) throws -> BackupState.Banner { try JSONDecoder().decode(BackupState.self, from: Data(json.utf8)).banner(chosen: 1) }
    #expect(try banner(#"{"choix":[],"fenetre":"impossible"}"#).button == nil)
    #expect(try banner(#"{"choix":[],"fenetre":"fermee"}"#).title == "Pas encore de copie")
    let linked = #""choix":["A"],"fenetre":"fermee","relie":{"depot":{"full_name":"moi/copie"}}"#
    #expect(try banner("{\(linked)}").title == "Jamais envoyé")
    let blocked = try banner(#"{\#(linked),"preparation":{"ok":false,"quand":"2026-12-31T01:00:00","preparation":{"bloque":[{"chemin":"atelier/A/x.md","liste":"secret"}]},"error":null}}"#)
    #expect(blocked.tone == .bad && blocked.detail.hasPrefix("Un secret est dans atelier/A/x.md"))
}
