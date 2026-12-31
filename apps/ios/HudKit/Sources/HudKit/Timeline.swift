// Du flux d'événements au fil affiché : le pendant de apps/web/src/lib/timeline.ts.
import Foundation

public struct Tool: Identifiable, Sendable, Equatable {
    public var id: String
    public var title: String
    public var kind: String
    public var status: String
    public var output: String?
    /** Le fichier touché. */
    public var path: String?
    /** Les lignes ajoutées et retirées par la modification. */
    public var added = 0
    public var removed = 0
    /** La page claude.ai ou l'artefact natif Antigravity produit par ce geste. */
    public var artifact: Artifact?
    /** Le titre annoncé d'une publication, avant qu'on sache son adresse. */
    var publishing: String?
    /** L'artefact natif Antigravity en cours d'écriture, affiché dès la fin du geste. */
    var pendingArtifact: Artifact?
    /** Une image que l'agent regarde : elle se montre dans le fil. */
    public var showsImage: Bool {
        kind == "read" && status == "completed" && ["png", "jpg", "jpeg", "gif", "webp"].contains(((path ?? "") as NSString).pathExtension.lowercased())
    }
    /** Une page écrite par l'agent : elle s'ouvre depuis le fil. */
    public var isPage: Bool { kind == "edit" && status == "completed" && path.map(SessionFile.looksLike) == "page" }
}

public struct Artifact: Sendable, Equatable, Hashable {
    public var title: String
    public var url: URL
}

/// La réponse en cours d'écriture à une question de l'agent : on choisit, puis on valide, question par question.
public struct AskDraft: Sendable, Equatable {
    public private(set) var page = 0
    private let multi: [Bool]
    private let labels: [[String]]
    private var picks: [Set<String>]
    private var others: [String]

    public init(_ ask: Ask) {
        multi = ask.questions.map(\.multiSelect)
        labels = ask.questions.map { $0.options.map(\.label) }
        picks = multi.map { _ in [] }
        others = multi.map { _ in "" }
    }

    public func picked(_ i: Int) -> Set<String> { picks.indices.contains(i) ? picks[i] : [] }
    public func other(_ i: Int) -> String { others.indices.contains(i) ? others[i] : "" }
    public func answered(_ i: Int) -> Bool { !picked(i).isEmpty || !other(i).trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    public var last: Bool { page == labels.count - 1 }

    public mutating func toggle(_ label: String) {
        guard picks.indices.contains(page) else { return }
        if multi[page] { picks[page].formSymmetricDifference([label]) }
        else {
            picks[page] = [label]
            others[page] = ""
        }
    }

    /// La réponse écrite à la main ; à un seul choix, elle remplace l'option touchée.
    public mutating func write(_ text: String) {
        guard others.indices.contains(page) else { return }
        others[page] = text
        if !multi[page], !text.isEmpty { picks[page] = [] }
    }

    public mutating func go(_ to: Int) { page = max(0, min(labels.count - 1, to)) }

    /// Valide la question à l'écran : la suivante sans réponse, ou toutes les réponses quand il n'en manque plus.
    public mutating func next() -> [HudClient.Answer]? {
        guard answered(page) else { return nil }
        let left = labels.indices.filter { !answered($0) }
        if let open = left.first(where: { $0 > page }) ?? left.first {
            page = open
            return nil
        }
        return labels.indices.map { i in
            let other = others[i].trimmingCharacters(in: .whitespacesAndNewlines)
            return HudClient.Answer(selected: labels[i].filter(picks[i].contains), other: other.isEmpty ? nil : other)
        }
    }
}

public struct Choice: Sendable, Equatable {
    public var id: String
    public var name: String
    public var kind: String

    /// Les agents nomment leurs choix en anglais : on les dit comme l'écran web.
    public var label: String { label(onScreen: false) }

    /// Lu à l'écran d'un terminal, un choix « toujours » porte déjà son nom en français.
    public func label(onScreen: Bool) -> String {
        if onScreen, kind == "allow_always" { return name }
        return ["allow_once": "Autoriser", "allow_always": "Toujours autoriser pour cette session", "reject_once": "Refuser", "reject_always": "Toujours refuser"][kind] ?? name
    }
}

public struct Permission: Identifiable, Sendable, Equatable {
    public var requestId: String
    public var title: String
    public var detail: String?
    public var plan: String?
    public var options: [Choice]
    /** Le motif de la garde qui a forcé la demande : pas de « toujours » alors. */
    public var guardReason: String?
    /** La nature du geste : lancer, modifier, supprimer… */
    public var kind: String?
    public var id: String { requestId }

    public var heading: String {
        if !plain { return title } // la fenêtre d'un plan porte sa propre question
        return guardReason ?? [
            "execute": "Lancer cette commande ?", "edit": "Modifier ce fichier ?", "delete": "Supprimer ?",
            "move": "Déplacer ce fichier ?", "fetch": "Ouvrir cette page ?", "read": "Lire ce fichier ?",
        ][kind ?? ""] ?? "Autoriser cette action ?"
    }

    /** Sous une garde : son motif dit comme une question, sans « GARDE : ». */
    public var guardQuestion: String? {
        guard var reason = guardReason else { return nil }
        if let cut = reason.range(of: #"^GARDE\s*:\s*"#, options: .regularExpression) { reason.removeSubrange(cut) }
        reason = reason.prefix(1).uppercased() + reason.dropFirst()
        return reason.hasSuffix("?") ? reason : reason + " ?"
    }

    public var allow: Choice? { options.first { $0.kind == "allow_once" } ?? options.first { $0.kind.hasPrefix("allow") } }
    public var reject: Choice? { options.first { $0.kind.hasPrefix("reject") } }
    public var always: Choice? { guardReason == nil && !onScreen ? options.first { $0.kind == "allow_always" } : nil }
    /** Lue à l'écran d'un agent ouvert dans un terminal : ses choix « toujours » font chacun autre chose. */
    public var onScreen: Bool { requestId.hasPrefix("tty_") }
    /** « Autoriser » et « Refuser » disent ce qu'ils font. La validation d'un plan lue à l'écran a ses propres noms. */
    public var plain: Bool { !onScreen || allow?.name == "Autoriser" }
    /** Ces choix-là se montrent tous, sous leur vrai nom. */
    public var standing: [Choice] { onScreen ? options.filter { $0.kind == "allow_always" } : [] }
}

public struct Question: Sendable, Equatable {
    public struct Option: Sendable, Equatable { public var label: String; public var description: String? }
    public var question: String
    public var header: String?
    public var multiSelect: Bool
    public var options: [Option]
}

public struct Ask: Identifiable, Sendable, Equatable {
    public var requestId: String
    public var questions: [Question]
    /// Mise de côté après ce délai (ms) sans réponse : l'agent a continué, la réponse partira en message.
    public var deferredMs: Double?
    public var deferredAt: Double?
    public var askedAt: Double?
    /// Le délai réglé avant la mise de côté ; absent : jamais, ou pas connu.
    public var deferAfterMs: Double?
    /// Le tour s'est fini sans réponse : plus aucun agent ne l'attend.
    public var abandoned = false
    public var id: String { requestId }
    /// L'agent attend encore la réponse.
    public var awaited: Bool { deferredMs == nil && !abandoned }
    /// L'heure (ms) où elle sera mise de côté.
    public var deadline: Double? { awaited ? askedAt.flatMap { at in deferAfterMs.map { at + $0 } } : nil }
    public init(requestId: String, questions: [Question], deferredMs: Double? = nil) {
        self.requestId = requestId
        self.questions = questions
        self.deferredMs = deferredMs
    }

    /// Une question posée, telle que le service l'écrit au journal.
    init(asked e: HudEvent) {
        let p = e.payload
        self.init(requestId: p["requestId"]?.string ?? "", questions: (p["questions"]?.array ?? []).map { q in
            Question(question: q["question"]?.string ?? "", header: q["header"]?.string, multiSelect: q["multiSelect"]?.bool ?? false,
                     options: (q["options"]?.array ?? []).compactMap { o in o["label"]?.string.map { Question.Option(label: $0, description: o["description"]?.string) } })
        })
        askedAt = e.timestamp
        deferAfterMs = p["deferAfterMs"]?.number
    }

    mutating func setAside(_ e: HudEvent) {
        deferredMs = e.payload["afterMs"]?.number ?? 300_000
        deferredAt = e.timestamp
    }
}

/** Une question à laquelle on a répondu : elle reste dans le fil, repliée. */
public struct Answered: Sendable, Equatable {
    public var question: String
    public var answer: String
}

public struct Item: Identifiable, Sendable, Equatable {
    public enum Content: Sendable, Equatable {
        case answered([Answered])
        case user(String, attachments: [String])
        case assistant(String)
        case thinking(String)
        case tools([Tool])
        case notice(String)
        /** Un repère de HUD au milieu du fil : conversation vidée, état du harnais du CTO. */
        case mark(String)
        case error(String)
    }
    public var id: Int
    public var content: Content
}

public struct Queued: Identifiable, Sendable, Equatable {
    public var id: String
    public var text: String
    /** Les images jointes, par leur nom au service. */
    public var images: [String] = []
    /** Celles qu'on vient d'ajouter sur cet appareil, pas encore reçues. */
    public var added: [Picture] = []
    public var from: String?
}

public struct AgentTask: Sendable, Equatable {
    public var title: String
    public var status: String
}

/// Le fil n'affiche que sa fin : `shown` lignes. `pinned` : la première montrée quand on lit plus haut,
/// pour que rien ne disparaisse sous le doigt pendant que la réponse arrive.
public func windowStart(_ ids: [Int], shown: Int, pinned: Int?) -> Int {
    let tail = max(0, ids.count - shown)
    guard let pinned, let at = ids.firstIndex(where: { $0 >= pinned }) else { return tail }
    return min(at, tail)
}

public struct Timeline: Sendable {
    public var items: [Item] = []
    public var pending: [Permission] = []
    public var asks: [Ask] = []
    public var queued: [Queued] = []
    public var queuePaused = false
    public var suggestion: String?
    public var agents: [SubAgent] = []
    public var commands: [BackCommand] = []
    public var tasks: [AgentTask] = []
    /** La part de la fenêtre de contexte prise, de 0 à 1. */
    public var context: Double?
    public var lastSeq = 0
    /** L'heure du dernier message envoyé, en millisecondes : depuis quand l'agent travaille. */
    public var turnStart: Double?
    /** Les publications dont la sortie est arrivée coupée : le numéro où la lire entière. */
    public private(set) var trimmed: [String: Int] = [:]
    private var hidden: Set<String> = []
    /** Les questions dont la réponse se lit déjà à leur ligne. */
    private var answered: Set<String> = []
    /** La carte du harnais du CTO : une seule, à son dernier état. */
    private var harness: Int?

    public init() {}

    public mutating func apply(_ events: [HudEvent]) {
        for e in events where e.seq > lastSeq {
            lastSeq = e.seq
            apply(e)
        }
    }

    /// La sortie relue d'un geste arrivé coupé.
    public mutating func fill(_ id: String, output: String?) {
        trimmed[id] = nil
        _ = editTool(id) {
            $0.output = output
            if let title = $0.publishing, let url = output.flatMap(Self.link) { $0.artifact = Artifact(title: title, url: url) }
        }
    }

    private mutating func push(_ e: HudEvent, _ content: Item.Content) { items.append(Item(id: e.seq, content: content)) }

    private mutating func editTool(_ id: String, _ change: (inout Tool) -> Void) -> Bool {
        for i in items.indices.reversed() {
            guard case .tools(var tools) = items[i].content, let j = tools.firstIndex(where: { $0.id == id }) else { continue }
            change(&tools[j])
            items[i].content = .tools(tools)
            return true
        }
        return false
    }

    private static func path(_ p: JSONValue) -> String? {
        p["diff"]?["path"]?.string
            ?? p["paths"]?.array.first?.string
            ?? p["input"]?["Path"]?.string
            ?? p["input"]?["path"]?.string
            ?? p["input"]?["file_path"]?.string
    }

    /// Convertit un chemin `~/.gemini/antigravity-cli/brain/<convId>/<rel>` en chemin virtuel `@artifact/<rel>` (hors dossiers internes).
    public static func antigravityArtifactPath(_ raw: String) -> String? {
        let normalized = raw.replacing("\\", with: "/")
        let marker = "/.gemini/antigravity-cli/brain/"
        guard let r = normalized.range(of: marker) else { return nil }
        let rest = String(normalized[r.upperBound...])
        guard let slash = rest.firstIndex(of: "/") else { return nil }
        let rel = String(rest[rest.index(after: slash)...])
        guard !rel.isEmpty,
              !rel.hasPrefix(".system_generated/"),
              !rel.hasPrefix("scratch/"),
              !rel.contains("/.system_generated/"),
              !rel.contains("/scratch/") else { return nil }
        let ext = (rel as NSString).pathExtension.lowercased()
        guard ext == "md" || ext == "markdown" else { return nil }
        return "@artifact/" + rel
    }

    /// Détecte un artefact natif Antigravity / Gemini (write_file / edit_file avec `ArtifactMetadata` ou `.md` dans `brain/`).
    private static func nativeArtifact(path: String?, input: JSONValue?) -> Artifact? {
        guard let path, !path.isEmpty else { return nil }
        if let meta = input?["ArtifactMetadata"] {
            if meta["UserFacing"]?.bool == false { return nil }
        } else if antigravityArtifactPath(path) == nil {
            return nil
        }
        let url = URL(fileURLWithPath: path)
        let base = SessionFile.baseName(path)
        let title = (base as NSString).deletingPathExtension
            .replacing("-", with: " ")
            .replacing("_", with: " ")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let label = title.isEmpty ? base : title.prefix(1).uppercased() + title.dropFirst()
        return Artifact(title: label, url: url)
    }

    /// Le titre d'un geste qui met une page en ligne ; `nil` pour les autres.
    private static func publication(_ title: String, _ input: JSONValue?) -> String? {
        let lower = title.lowercased()
        guard title == "Artifact" || (lower.hasPrefix("mcp__") && lower.hasSuffix("__publish_files") && lower.contains("artifact")) else { return nil }
        let page = title == "Artifact" ? input?["file_path"]?.string : input?["files"]?.array.first { $0["as"]?.string == "index.html" }?["path"]?.string
        return input?["title"]?.string ?? page.map(SessionFile.baseName) ?? "Page"
    }

    private static func link(_ output: String) -> URL? {
        output.range(of: #"https://claude\.ai/(code/)?artifact/[A-Za-z0-9_-]+"#, options: .regularExpression).flatMap { URL(string: String(output[$0])) }
    }

    private static func lines(_ old: String, _ new: String) -> (Int, Int) {
        func split(_ s: String) -> [Substring] {
            var out = s.split(separator: "\n", omittingEmptySubsequences: false)
            if out.last?.isEmpty == true { out.removeLast() }
            return out
        }
        let a = split(old), b = split(new)
        // Sur de très gros fichiers, éviter un Myers quadratique sur le fil principal : borner par préfixe/suffixe commun.
        if a.count > 250 || b.count > 250 {
            var p = 0
            let minLen = min(a.count, b.count)
            while p < minLen && a[p] == b[p] { p += 1 }
            var s = 0
            while s < minLen - p && a[a.count - 1 - s] == b[b.count - 1 - s] { s += 1 }
            return (b.count - p - s, a.count - p - s)
        }
        let change = b.difference(from: a)
        return (change.insertions.count, change.removals.count)
    }

    /// Les lignes ajoutées et retirées par un travail ; `nil` quand rien n'a été modifié.
    public static func changes(_ tools: [Tool]) -> (added: Int, removed: Int)? {
        let done = tools.filter { $0.status != "failed" }
        let added = done.reduce(0) { $0 + $1.added }, removed = done.reduce(0) { $0 + $1.removed }
        return added + removed > 0 ? (added, removed) : nil
    }

    private mutating func apply(_ e: HudEvent) {
        let p = e.payload
        let text = p["text"]?.string ?? ""
        let requestId = p["requestId"]?.string ?? ""
        switch e.type {
        case "user_message":
            let images = (p["attachments"]?.array ?? []).compactMap { $0["id"]?.string }
            // La réponse à une question se lit déjà à sa ligne : seules ses images s'y ajoutent.
            if let ask = p["repond"]?.string, answered.contains(ask) {
                if !images.isEmpty { push(e, .user("", attachments: images)) }
            } else { push(e, .user(text, attachments: images)) }
            suggestion = nil
            turnStart = e.timestamp
            if p["from"] == nil { clearSeen() }
        case "subagent", "subagent_step", "background_command":
            applyParallel(e)
        case "assistant_text_delta":
            if case .assistant(let t) = items.last?.content { items[items.count - 1].content = .assistant(t + text) }
            else { push(e, .assistant(text)) }
        case "thinking_delta":
            if case .thinking(let t) = items.last?.content { items[items.count - 1].content = .thinking(t + text) }
            else { push(e, .thinking(text)) }
        case "tool_use_start":
            guard let id = p["toolCallId"]?.string, !hidden.contains(id) else { break }
            var tool = Tool(id: id, title: p["title"]?.string ?? "", kind: p["kind"]?.string ?? "other", status: p["status"]?.string ?? "pending", path: Self.path(p))
            tool.publishing = Self.publication(tool.title, p["input"])
            if tool.kind == "edit", let art = Self.nativeArtifact(path: tool.path, input: p["input"]) {
                tool.pendingArtifact = art
                if tool.status == "completed" { tool.artifact = art }
            }
            if editTool(id, { old in
                let path = tool.path ?? old.path
                let pendingArt = tool.pendingArtifact ?? old.pendingArtifact
                let existingArt = tool.artifact ?? old.artifact
                old = tool
                old.path = path
                old.pendingArtifact = pendingArt
                old.artifact = existingArt
            }) { break }
            if case .tools(let tools) = items.last?.content { items[items.count - 1].content = .tools(tools + [tool]) }
            else { push(e, .tools([tool])) }
        case "tool_use_update":
            guard let id = p["toolCallId"]?.string else { break }
            var missing: Int?
            _ = editTool(id) {
                if let s = p["status"]?.string { $0.status = s }
                if let t = p["title"]?.string { $0.title = t }
                if let o = p["output"]?.string { $0.output = o }
                if let f = Self.path(p) { $0.path = f }
                if let n = p["diff"]?["compte"], let plus = n["plus"]?.number, let minus = n["moins"]?.number { ($0.added, $0.removed) = (Int(plus), Int(minus)) }
                else if let d = p["diff"], let new = d["newText"]?.string { ($0.added, $0.removed) = Self.lines(d["oldText"]?.string ?? "", new) }
                // Au retour d'une liaison, une longue sortie arrive coupée : l'adresse de la page se relit à part.
                if $0.publishing != nil, $0.output == nil, let seq = p["coupe"]?["output"]?.number { missing = Int(seq) }
                if let title = $0.publishing, $0.status == "completed", let url = $0.output.flatMap(Self.link) { $0.artifact = Artifact(title: title, url: url) }
                if $0.artifact == nil, $0.status == "completed", let art = $0.pendingArtifact ?? ($0.kind == "edit" ? Self.nativeArtifact(path: $0.path, input: nil) : nil) {
                    $0.artifact = art
                }
            }
            if let missing { trimmed[id] = missing }
        case "permission_request":
            if let why = p["refused"]?.string { push(e, .notice(why)); break }
            let options = (p["options"]?.array ?? []).compactMap { o -> Choice? in
                guard let id = o["optionId"]?.string, let name = o["name"]?.string else { return nil }
                return Choice(id: id, name: name, kind: o["kind"]?.string ?? "")
            }
            pending.append(Permission(requestId: requestId, title: p["title"]?.string ?? "", detail: p["detail"]?.string, plan: p["plan"]?["content"]?.string, options: options, guardReason: p["guard"]?.string, kind: p["kind"]?.string))
        case "plan":
            tasks = (p["entries"]?.array ?? []).compactMap { t in t["title"]?.string.map { AgentTask(title: $0, status: t["status"]?.string ?? "pending") } }
        case "context_usage":
            if let used = p["used"]?.number, let size = p["size"]?.number, size > 0 { context = min(1, used / size) }
        case "permission_resolved":
            pending.removeAll { $0.requestId == requestId }
        case "question_request":
            // La carte de la question remplace l'appel d'outil qui l'a posée.
            if let id = p["toolCallId"]?.string {
                hidden.insert(id)
                for i in items.indices.reversed() {
                    guard case .tools(var tools) = items[i].content, tools.contains(where: { $0.id == id }) else { continue }
                    tools.removeAll { $0.id == id }
                    if tools.isEmpty { items.remove(at: i) } else { items[i].content = .tools(tools) }
                }
            }
            asks.append(Ask(asked: e))
        case "question_deferred":
            if let i = asks.firstIndex(where: { $0.requestId == requestId }) {
                asks[i].setAside(e)
            }
        case "question_resolved":
            if p["outcome"]?.string == "answered", let ask = asks.first(where: { $0.requestId == requestId }) {
                answered.insert(requestId)
                let given = p["answers"]?.array ?? []
                // Répondu dans le terminal ou l'app Claude : la réponse n'arrive pas jusqu'ici.
                push(e, .answered(ask.questions.enumerated().map { i, q in
                    guard i < given.count else { return Answered(question: q.question, answer: "Répondu hors de HUD") }
                    let chosen = (given[i]["selected"]?.array ?? []).compactMap(\.string)
                    return Answered(question: q.question, answer: (chosen + [given[i]["other"]?.string ?? ""]).filter { !$0.isEmpty }.joined(separator: ", "))
                }))
            }
            asks.removeAll { $0.requestId == requestId }
        case "turn_complete":
            pending = []
            for i in asks.indices where asks[i].awaited { asks[i].abandoned = true }
        case "error":
            push(e, .error(p["message"]?.string ?? "erreur"))
            // Un avertissement en route ne finit rien : l'agent travaille toujours.
            if p["enCours"]?.bool != true { pending = [] }
        case "message_queued":
            if let id = p["queueId"]?.string { queued.append(Queued(id: id, text: text, images: (p["attachments"]?.array ?? []).compactMap { $0["id"]?.string }, from: p["from"]?["title"]?.string)) }
        case "message_unqueued":
            queued.removeAll { $0.id == p["queueId"]?.string }
        case "queue_updated":
            queued = (p["queued"]?.array ?? []).compactMap { q in q["queueId"]?.string.map { Queued(id: $0, text: q["text"]?.string ?? "", images: (q["attachments"]?.array ?? []).compactMap { $0["id"]?.string }, from: q["from"]?["title"]?.string) } }
            queuePaused = p["paused"]?.bool ?? false
        case "suggestion":
            suggestion = text.isEmpty ? nil : text
        case "history":
            if text.isEmpty { break }
            if let said = Self.inside("conversation-videe", text) {
                push(e, .mark(said))
                context = nil
                tasks = []
                break
            }
            if let said = Self.inside("harnais-cto", text) {
                if let i = items.firstIndex(where: { $0.id == harness }) { items[i].content = .mark(said) }
                else {
                    push(e, .mark(said))
                    harness = e.seq
                }
                break
            }
            // Les avis glissés comme messages (« <system-reminder>… ») ne sont pas des paroles.
            switch p["role"]?.string {
            case "user" where !text.hasPrefix("<"): push(e, .user(text, attachments: []))
            case "assistant": push(e, .assistant(text))
            default: break
            }
        default:
            break
        }
    }

    /// Ce que dit un repère de HUD, sans sa balise ; `nil` pour un autre texte.
    static func inside(_ tag: String, _ text: String) -> String? {
        let open = "<\(tag)>", close = "</\(tag)>"
        guard text.hasPrefix(open), text.hasSuffix(close), text.count >= open.count + close.count else { return nil }
        return String(text.dropFirst(open.count).dropLast(close.count))
    }

    /// Le travail d'un tour en une ligne : « Réflexion, 2 fichiers lus, 1 modifié ».
    public static func recap(thinking: Bool, tools: [Tool]) -> String {
        var parts = thinking ? ["Réflexion"] : []
        var named = false
        func plural(_ n: Int, _ one: String) -> String { "\(n) \(one)\(n > 1 ? "s" : "")" }
        for (kind, done) in [("read", "lu"), ("edit", "modifié"), ("move", "déplacé"), ("delete", "supprimé")] {
            let n = tools.count { $0.kind == kind }
            guard n > 0 else { continue }
            parts.append(named ? plural(n, done) : plural(n, "fichier") + " " + done + (n > 1 ? "s" : ""))
            named = true
        }
        for (kind, one) in [("search", "recherche"), ("execute", "commande"), ("think", "réflexion")] {
            let n = tools.count { $0.kind == kind }
            if n > 0 { parts.append(plural(n, one)) }
        }
        let pages = tools.count { $0.kind == "fetch" }
        if pages > 0 { parts.append(pages > 1 ? "\(pages) pages consultées" : "1 page consultée") }
        let known: Set = ["read", "edit", "move", "delete", "search", "execute", "think", "fetch"]
        let other = tools.count { !known.contains($0.kind) }
        if other > 0 { parts.append(plural(other, "action")) }
        let failed = tools.count { $0.status == "failed" }
        if failed > 0 { parts.append(plural(failed, "échec")) }
        return parts.joined(separator: ", ")
    }

    /// « 5 fichiers lus · 1 commande exécutée (en cours…) »
    public static func summary(_ tools: [Tool]) -> String {
        let labels: [(String, String, String)] = [
            ("read", "fichier lu", "fichiers lus"), ("search", "recherche", "recherches"), ("fetch", "page consultée", "pages consultées"),
            ("edit", "fichier modifié", "fichiers modifiés"), ("move", "fichier déplacé", "fichiers déplacés"),
            ("delete", "fichier supprimé", "fichiers supprimés"), ("execute", "commande exécutée", "commandes exécutées"),
            ("think", "réflexion", "réflexions"), ("other", "action", "actions"),
        ]
        var parts = labels.compactMap { kind, one, many -> String? in
            let n = tools.count { $0.kind == kind }
            return n == 0 ? nil : "\(n) \(n > 1 ? many : one)"
        }
        let failed = tools.count { $0.status == "failed" }
        if failed > 0 { parts.append("\(failed) échec\(failed > 1 ? "s" : "")") }
        let running = tools.contains { $0.status == "pending" || $0.status == "in_progress" }
        return parts.joined(separator: " · ") + (running ? " (en cours…)" : "")
    }
}
