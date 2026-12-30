// Ce qu'on consulte d'une session depuis son fil : les formes et les routes du service, et les calculs
// de l'écran web (suivi, git, fichiers, contexte, export). Lecture indulgente : le service peut être plus ancien.
import Foundation

// ── l'environnement : les agents disponibles, la machine, le plafond de contexte ──

public struct SessionWorld: Decodable, Sendable {
    public struct Provider: Decodable, Sendable, Identifiable {
        public var id: String
        public var name: String
        public var available: Bool
        public var reason: String?
    }

    public struct Profile: Decodable, Sendable {
        public var path: String
        public var key: String
        public var profileClass: String?
        public var maxContextTokens: Double?
        public var autoCompact: Bool?
    }

    public struct Policy: Decodable, Sendable { public var agents: [Profile]? }
    public struct Preferences: Decodable, Sendable { public var allowBypassMode: Bool? }

    public var providers: [Provider]?
    public var contextPolicy: Policy?
    public var agentPrefs: Preferences?
    public var machine: String?

    public func profile(cwd: String) -> Profile? {
        func norm(_ p: String) -> String {
            var s = p.replacingOccurrences(of: "\\", with: "/")
            while s.hasSuffix("/") { s.removeLast() }
            return s.lowercased()
        }
        let here = norm(cwd)
        return contextPolicy?.agents?.first { $0.key.lowercased() == here || norm($0.path) == here }
    }
}

// ── la copie isolée et les modifications ──

/// Ce que le service dit de la copie isolée d'une session, au-delà de la branche.
public struct SessionCopy: Decodable, Sendable {
    public var branch: String
    public var dir: String?
    public var base: String?
}

public struct SessionGit: Decodable, Sendable {
    public struct File: Decodable, Sendable, Identifiable {
        public var path: String
        public var status: String
        public var added: Int
        public var removed: Int
        public var id: String { path }
    }

    public struct Standing: Decodable, Sendable {
        public var dirty: Int
        public var ahead: Int?
        public var remote: String?
        public var unpushed: Int?

        /// Le geste suivant sur une copie isolée.
        public var step: Step {
            if dirty > 0 { return .commit }
            if ahead == 0 { return .nothing }
            if (remote ?? "").isEmpty { return .local }
            return unpushed == 0 ? .published : .publish
        }

        /// Où en est la copie, en une ligne.
        public func text(base: String?) -> String {
            func n(_ count: Int, _ one: String, _ many: String) -> String { "\(count) \(count > 1 ? many : one)" }
            let from = base ?? "le départ"
            var parts: [String] = []
            if dirty > 0 { parts.append(n(dirty, "fichier à valider", "fichiers à valider")) }
            if let ahead, ahead > 0 { parts.append(n(ahead, "commit", "commits") + " de plus que " + from) }
            if ahead == 0 && dirty == 0 { parts.append("rien de plus que " + from) }
            if !(remote ?? "").isEmpty && ahead != 0 {
                parts.append(unpushed.map { $0 == 0 ? "poussée" : n($0, "commit à pousser", "commits à pousser") } ?? "jamais poussée")
            }
            return parts.joined(separator: " · ")
        }
    }

    public enum Step: Sendable { case commit, publish, published, local, nothing }

    public var repo: Bool
    public var branch: String?
    public var files: [File]
    public var added: Int
    public var removed: Int
    public var diff: String
    public var worktree: Standing?

    public struct Patch: Sendable, Identifiable, Equatable {
        public var id: Int
        public var path: String
        public var lines: [String]
    }

    /// Le diff coupé fichier par fichier, sans les lignes d'en-tête de git.
    public static func split(_ diff: String) -> [Patch] {
        let noise = ["index ", "--- ", "+++ ", "new file", "deleted file", "similarity", "rename ", "old mode", "new mode"]
        var out: [Patch] = []
        for line in diff.split(separator: "\n", omittingEmptySubsequences: false).map(String.init) {
            if line.hasPrefix("diff --git ") {
                let path = line.range(of: " b/").map { String(line[$0.upperBound...]) } ?? String(line.dropFirst(11))
                out.append(Patch(id: out.count, path: path, lines: []))
            } else if !out.isEmpty, !noise.contains(where: line.hasPrefix) {
                out[out.count - 1].lines.append(line)
            }
        }
        for i in out.indices where out[i].lines.last == "" { out[i].lines.removeLast() }
        return out
    }

    /// Le message proposé pour valider : le titre de la session, sur une ligne.
    public static func commitHint(_ title: String) -> String {
        String(title.split(whereSeparator: \.isWhitespace).joined(separator: " ").prefix(72))
    }
}

public struct SessionPublished: Decodable, Sendable {
    public var remote: String
    public var url: String?
}

// ── les fichiers ──

public struct SessionEntry: Decodable, Sendable, Identifiable, Hashable {
    public var name: String
    public var path: String
    public var kind: String
    public var dimmed: Bool?
    public var id: String { path }
    public var isDirectory: Bool { kind == "dir" }

    public init(file path: String) { (name, self.path, kind) = (SessionFile.baseName(path), path, "file") }
}

public struct SessionFile: Decodable, Sendable {
    public var path: String
    public var name: String
    public var size: Double
    /// html, markdown, image, pdf, text ou binary.
    public var kind: String
    public var text: String?
    public var truncated: Bool?
    public var raw: String

    public static func size(_ bytes: Double) -> String {
        if bytes < 1024 { return "\(Int(bytes)) o" }
        let fr = Locale(identifier: "fr_FR")
        if bytes < 1024 * 1024 { return (bytes / 1024).formatted(.number.precision(.fractionLength(0...1)).locale(fr)) + " Ko" }
        return (bytes / 1024 / 1024).formatted(.number.precision(.fractionLength(0...1)).locale(fr)) + " Mo"
    }

    /// page, image ou fichier : d'après son nom.
    public static func looksLike(_ path: String) -> String {
        let ext = path.split(separator: ".").last.map { $0.lowercased() } ?? ""
        if ["html", "htm"].contains(ext) { return "page" }
        return ["png", "jpg", "jpeg", "gif", "webp", "svg", "avif", "bmp", "ico"].contains(ext) ? "image" : "file"
    }

    public static func baseName(_ path: String) -> String {
        path.split(whereSeparator: { $0 == "/" || $0 == "\\" }).last.map(String.init) ?? path
    }

    /// Le chemin entier sur la machine du service, avec ses barres à elle.
    public static func absolute(cwd: String, _ rel: String) -> String {
        let windows = cwd.contains("\\") || cwd.dropFirst().hasPrefix(":/")
        func native(_ p: String) -> String { windows ? p.replacingOccurrences(of: "/", with: "\\") : p }
        if rel.hasPrefix("/") || rel.hasPrefix("\\\\") || rel.dropFirst().hasPrefix(":") { return native(rel) }
        var root = cwd
        while root.hasSuffix("/") || root.hasSuffix("\\") { root.removeLast() }
        return root + (windows ? "\\" : "/") + native(rel)
    }

    /// La citation d'un fichier dans la saisie : « @chemin ».
    public static func mention(_ path: String, after draft: String) -> String {
        let cited = "@" + (path.contains(where: \.isWhitespace) ? "\"\(path)\"" : path) + " "
        return draft + (!draft.isEmpty && draft.last?.isWhitespace != true ? " " : "") + cited
    }

    public struct Heading: Sendable, Identifiable, Equatable {
        public var level: Int
        public var title: String
        /// Le numéro de la ligne, à partir de 1.
        public var line: Int
        public var id: Int { line }
    }

    /// Les titres d'un texte mis en forme, hors des blocs de code.
    public static func outline(_ text: String) -> [Heading] {
        var out: [Heading] = []
        var fence: (mark: Character, count: Int)?
        for (i, raw) in text.split(separator: "\n", omittingEmptySubsequences: false).enumerated() {
            let line = raw.hasSuffix("\r") ? raw.dropLast() : raw
            let indent = line.prefix { $0 == " " }.count
            guard indent <= 3 else { continue }
            let body = line.dropFirst(indent)
            let mark = body.first
            let run = body.prefix { $0 == mark }.count
            if let open = fence {
                if mark == open.mark, run >= open.count, body.dropFirst(run).allSatisfy(\.isWhitespace) { fence = nil }
                continue
            }
            if let mark, mark == "`" || mark == "~", run >= 3 {
                fence = (mark, run)
                continue
            }
            guard mark == "#", run <= 6 else { continue }
            var title = String(body.dropFirst(run))
            guard title.isEmpty || title.first == " " || title.first == "\t" else { continue }
            title = title.trimmingCharacters(in: .whitespaces)
            while title.hasSuffix("#") { title.removeLast() }
            title = title.replacingOccurrences(of: #"\[([^\]]*)\]\([^)]*\)"#, with: "$1", options: .regularExpression)
                .replacingOccurrences(of: #"\*\*|__|`|\*"#, with: "", options: .regularExpression)
                .trimmingCharacters(in: .whitespaces)
            if !title.isEmpty { out.append(Heading(level: run, title: title, line: i + 1)) }
        }
        return out
    }
}

// ── le contexte ──

public struct SessionContext: Decodable, Sendable {
    public struct Category: Decodable, Sendable, Identifiable {
        public var id: String
        public var label: String
        public var tokens: Double
        public var percent: Double?
        /// used, buffer, free ou deferred.
        public var role: String
    }

    public struct Group: Decodable, Sendable, Identifiable {
        public struct Item: Decodable, Sendable {
            public var name: String
            public var detail: String?
            public var tokens: Double
        }
        public var id: String
        public var label: String
        public var count: Int
        public var items: [Item]
    }

    public var detailed: Bool?
    public var model: String?
    public var used: Double
    public var size: Double
    public var percent: Double?
    public var tokensBeforeCompact: Double?
    public var categories: [Category]?
    public var groups: [Group]?
    public var canCompact: Bool?
    public var note: String?

    /// « 150,9 k », « 1,2 M », « 982 ».
    public static func tokens(_ n: Double) -> String {
        guard n.isFinite, n >= 0 else { return "0" }
        func fr(_ v: Double) -> String { v.formatted(.number.precision(.fractionLength(0...1)).locale(Locale(identifier: "fr_FR"))) }
        if n >= 1_000_000 { return fr(n / 1_000_000) + " M" }
        if n >= 1000 { return fr(n / 1000) + " k" }
        return String(Int(n.rounded()))
    }

    public static func percent(_ p: Double?) -> String {
        guard let p else { return "—" }
        return p.formatted(.number.precision(.fractionLength(0...1)).locale(Locale(identifier: "fr_FR"))) + " %"
    }
}

// ── les terminaux ──

public struct SessionTerminal: Decodable, Sendable, Identifiable, Hashable {
    public var id: String
    public var title: String
    public var cwd: String?
    public var alive: Bool
    public var exitCode: Int?
}

/// Ce que le service dit sur la liaison d'un terminal.
public enum TerminalMessage: Decodable, Sendable {
    case data(termId: String, String, reset: Bool)
    case list(sessionId: String, [SessionTerminal])
    case failure(String)
    case other

    private enum K: String, CodingKey { case type, termId, data, reset, sessionId, terminals, message }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        switch try c.decode(String.self, forKey: .type) {
        case "term_data": self = .data(termId: try c.decode(String.self, forKey: .termId), try c.decode(String.self, forKey: .data), reset: (try? c.decode(Bool.self, forKey: .reset)) ?? false)
        case "terminals": self = .list(sessionId: try c.decode(String.self, forKey: .sessionId), try c.decode([SessionTerminal].self, forKey: .terminals))
        case "error": self = .failure(try c.decode(String.self, forKey: .message))
        default: self = .other
        }
    }

    public static func attach(_ id: String) -> String { frame(["type": "term_attach", "termId": id]) }
    public static func detach(_ id: String) -> String { frame(["type": "term_detach", "termId": id]) }
    public static func input(_ id: String, _ data: String) -> String { frame(["type": "term_input", "termId": id, "data": data]) }
    public static func resize(_ id: String, cols: Int, rows: Int) -> String {
        frame(["type": "term_resize", "termId": id, "cols": min(1000, max(2, cols)), "rows": min(1000, max(2, rows))])
    }

    private static func frame(_ o: [String: Any]) -> String {
        String(decoding: (try? JSONSerialization.data(withJSONObject: o)) ?? Data(), as: UTF8.self)
    }
}

// ── le harnais et le parcours ──

public struct SessionHarness: Decodable, Sendable {
    public struct Journey: Decodable, Sendable {
        public var title: String
        public var current: String?
        public var done: Int
        public var total: Int
        public var finished: Bool { total > 0 && done >= total }
    }

    public var hasMemory: Bool?
    public var harnaisDeclared: Bool?
    public var harnaisVersion: String?
    public var upToDate: Bool?
    public var profileName: String?
    public var profileClass: String?
    public var harnaisProfil: String?
    public var parcours: Journey?
    public var deniedTools: [String]?

    public var shown: Bool { hasMemory == true || harnaisDeclared == true || parcours != nil }
}

public struct SessionToolRun: Decodable, Sendable {
    public var ok: Bool
    public var output: String?
    public var error: String?
}

// ── le journal d'une session : résultats, sous-agents, plan, questions, export ──

public struct SessionLog: Sendable {
    public struct Tool: Sendable, Identifiable, Equatable {
        public var id: String
        public var title: String
        public var kind: String
        public var status: String
        public var paths: [String]
        public var diffPath: String?
        public var subagent: String?
        public var live: Bool { status == "pending" || status == "in_progress" }
    }

    public struct Ask: Sendable, Equatable {
        public struct Answer: Sendable, Equatable { public var selected: [String]; public var other: String? }
        public var requestId: String
        public var questions: [String]
        public var outcome: String?
        public var answers: [Answer] = []
        /// Mise de côté faute de réponse à temps : l'agent a continué.
        public var setAside = false
    }

    public enum Entry: Sendable, Equatable {
        case user(String, images: Int, from: String?, lost: Bool)
        case assistant(String)
        case tools([Tool])
        case question(Ask)
        case notice(String)
        case error(String)
        case refused(String, title: String)
        case end(String)
    }

    public struct Plan: Sendable, Equatable {
        public var requestId: String
        public var title: String
        public var path: String?
        /// proposed, approved ou rejected.
        public var state: String
    }

    public struct Made: Sendable, Identifiable, Equatable {
        public var path: String
        public var id: String { path }
        public var name: String { SessionFile.baseName(path) }
    }

    public private(set) var entries: [Entry] = []
    public private(set) var plan: Plan?
    /// Les questions encore ouvertes, avec leurs choix : même celles d'avant ce que le fil a chargé.
    public private(set) var asks: [HudKit.Ask] = []
    public private(set) var lastSeq = 0
    private var rejecting: [String: Set<String>] = [:]
    private var queued: [String: (text: String, images: Int, from: String?)] = [:]
    private var hidden: Set<String> = []

    public init() {}

    public mutating func apply(_ events: [HudEvent]) {
        for e in events where e.seq > lastSeq {
            lastSeq = e.seq
            apply(e)
        }
    }

    public var tools: [Tool] {
        entries.flatMap { entry -> [Tool] in
            if case .tools(let list) = entry { return list }
            return []
        }
    }
    public var subagents: [Tool] { tools.filter { $0.live && $0.subagent != nil } }
    public var waiting: [Ask] {
        entries.compactMap { entry -> Ask? in
            if case .question(let ask) = entry, ask.outcome == nil { return ask }
            return nil
        }
    }

    /// Les fichiers écrits ou modifiés par un geste fini, le plus récent d'abord, chacun une fois.
    public var results: [Made] {
        var seen: Set<String> = []
        var out: [Made] = []
        for t in tools.reversed() where t.kind == "edit" && t.status == "completed" {
            guard var path = t.diffPath ?? t.paths.first, !path.isEmpty else { continue }
            var key = path.replacingOccurrences(of: "\\", with: "/")
            if key.hasPrefix("/"), key.dropFirst(2).hasPrefix(":") { key.removeFirst(); path.removeFirst() }
            if seen.insert(key.lowercased()).inserted { out.append(Made(path: path)) }
        }
        return out
    }

    private static func images(_ p: JSONValue) -> Int { p["attachments"]?.array.count ?? 0 }
    private static func sender(_ p: JSONValue) -> String? {
        guard let f = p["from"], let title = f["title"]?.string, let kind = f["kind"]?.string else { return nil }
        return (kind == "report" ? "Rapport de " : "Message de ") + title
    }

    private mutating func editTool(_ id: String, _ change: (inout Tool) -> Void) -> Bool {
        for i in entries.indices.reversed() {
            guard case .tools(var tools) = entries[i], let j = tools.firstIndex(where: { $0.id == id }) else { continue }
            change(&tools[j])
            entries[i] = .tools(tools)
            return true
        }
        return false
    }

    private mutating func editAsk(_ id: String, _ change: (inout Ask) -> Void) {
        for i in entries.indices.reversed() {
            guard case .question(var ask) = entries[i], ask.requestId == id else { continue }
            change(&ask)
            entries[i] = .question(ask)
            return
        }
    }

    private mutating func apply(_ e: HudEvent) {
        let p = e.payload
        let text = p["text"]?.string ?? ""
        let requestId = p["requestId"]?.string ?? ""
        switch e.type {
        case "user_message":
            entries.append(.user(text, images: Self.images(p), from: Self.sender(p), lost: false))
        case "assistant_text_delta":
            if case .assistant(let t) = entries.last { entries[entries.count - 1] = .assistant(t + text) }
            else { entries.append(.assistant(text)) }
        case "tool_use_start":
            guard let id = p["toolCallId"]?.string, !hidden.contains(id) else { break }
            let tool = Tool(id: id, title: p["title"]?.string ?? "", kind: p["kind"]?.string ?? "other", status: p["status"]?.string ?? "pending",
                            paths: (p["paths"]?.array ?? []).compactMap(\.string), diffPath: p["diff"]?["path"]?.string, subagent: p["input"]?["subagent_type"]?.string)
            if editTool(id, { old in
                var new = tool
                new.diffPath = tool.diffPath ?? old.diffPath
                old = new
            }) { break }
            if case .tools(let tools) = entries.last { entries[entries.count - 1] = .tools(tools + [tool]) }
            else { entries.append(.tools([tool])) }
        case "tool_use_update":
            guard let id = p["toolCallId"]?.string else { break }
            _ = editTool(id) {
                if let s = p["status"]?.string { $0.status = s }
                if let t = p["title"]?.string { $0.title = t }
                if let d = p["diff"]?["path"]?.string { $0.diffPath = d }
            }
        case "permission_request":
            if let why = p["refused"]?.string {
                entries.append(.refused(why, title: p["detail"]?.string ?? p["title"]?.string ?? ""))
                break
            }
            rejecting[requestId] = Set((p["options"]?.array ?? []).compactMap { o in
                (o["kind"]?.string ?? "").hasPrefix("reject") ? o["optionId"]?.string : nil
            })
            if let doc = p["plan"], let title = doc["title"]?.string {
                plan = Plan(requestId: requestId, title: title, path: doc["path"]?.string, state: "proposed")
            }
        case "permission_resolved":
            if plan?.requestId == requestId {
                let option = p["optionId"]?.string ?? "reject"
                let yes = p["outcome"]?.string == "selected" && option != "reject" && rejecting[requestId]?.contains(option) != true
                plan?.state = yes ? "approved" : "rejected"
            }
        case "question_request":
            if let id = p["toolCallId"]?.string {
                hidden.insert(id)
                for i in entries.indices.reversed() {
                    guard case .tools(var tools) = entries[i], tools.contains(where: { $0.id == id }) else { continue }
                    tools.removeAll { $0.id == id }
                    if tools.isEmpty { entries.remove(at: i) } else { entries[i] = .tools(tools) }
                }
            }
            asks.append(HudKit.Ask(asked: e))
            entries.append(.question(Ask(requestId: requestId, questions: (p["questions"]?.array ?? []).map { $0["question"]?.string ?? "" })))
        case "question_deferred":
            editAsk(requestId) { $0.setAside = true }
            if let i = asks.firstIndex(where: { $0.requestId == requestId }) { asks[i].setAside(e) }
        case "question_resolved":
            asks.removeAll { $0.requestId == requestId }
            editAsk(requestId) {
                $0.outcome = p["outcome"]?.string ?? "dismissed"
                $0.answers = (p["answers"]?.array ?? []).map { Ask.Answer(selected: ($0["selected"]?.array ?? []).compactMap(\.string), other: $0["other"]?.string) }
            }
        case "turn_complete":
            entries.append(.end(p["stopReason"]?.string ?? ""))
            for i in asks.indices where asks[i].awaited { asks[i].abandoned = true }
        case "error":
            entries.append(.error(p["message"]?.string ?? "erreur"))
        case "message_queued":
            if let id = p["queueId"]?.string { queued[id] = (text, Self.images(p), Self.sender(p)) }
        case "queue_updated":
            for q in p["queued"]?.array ?? [] {
                if let id = q["queueId"]?.string { queued[id] = (q["text"]?.string ?? "", Self.images(q), Self.sender(q)) }
            }
        case "message_unqueued":
            if let id = p["queueId"]?.string, let q = queued.removeValue(forKey: id), p["reason"]?.string == "lost" {
                entries.append(.user(q.text, images: q.images, from: q.from, lost: true))
            }
        case "history":
            guard !text.isEmpty else { break }
            let role = p["role"]?.string
            let trimmed = text.drop { $0.isWhitespace }
            if role != "assistant", trimmed.hasPrefix("<system-reminder") || trimmed.hasPrefix("<local-command-caveat") { break }
            if role == "notice" || (role != "assistant" && trimmed.hasPrefix("<")) {
                entries.append(.notice(Self.noticeLabel(String(trimmed))))
            } else if role == "user" {
                entries.append(.user(text, images: 0, from: nil, lost: false))
            } else {
                entries.append(.assistant(text))
            }
        default:
            break
        }
    }

    private static func noticeLabel(_ text: String) -> String {
        let tag = text.hasPrefix("<") ? String(text.dropFirst().prefix { $0.isLetter || $0.isNumber || $0 == "-" }) : "avis"
        if tag.hasPrefix("command-") {
            guard let a = text.range(of: "<command-name>"), let b = text.range(of: "</command-name>"), a.upperBound <= b.lowerBound else { return "Commande" }
            let name = text[a.upperBound..<b.lowerBound].trimmingCharacters(in: .whitespacesAndNewlines)
            return "Commande " + (name.hasPrefix("/") ? name : "/" + name)
        }
        // L'avis de l'agent porte son titre, sur sa première ligne.
        if tag == "avis-agent" {
            let titre = text.dropFirst("<avis-agent>".count).prefix { $0 != "\n" && $0 != "<" }
            return titre.isEmpty ? "Avis de l'agent" : String(titre)
        }
        let known = [
            "side-sessions-event": "Avis de l'app sur les sessions liées", "ci-monitor-event": "Avis du suivi de la CI",
            "local-command-stdout": "Sortie d'une commande", "local-command-stderr": "Erreur d'une commande",
            "user-prompt-submit-hook": "Hook à l'envoi du message", "task-notification": "Avis d'une tâche de fond",
            "handoff-agent": "Changement d'agent", "auto-compact": "Auto-compactage HUD",
            "conversation-videe": "Conversation vidée", "harnais-cto": "Harnais du CTO",
        ]
        return known[tag] ?? "Avis de l'app · \(tag)"
    }

    /// Un nom de fichier tiré d'un titre, sans rien qu'un système de fichiers refuse.
    public static func fileName(_ title: String) -> String {
        let plain = title.folding(options: .diacriticInsensitive, locale: Locale(identifier: "fr_FR"))
        let base = plain.split(whereSeparator: { !($0.isASCII && ($0.isLetter || $0.isNumber)) }).joined(separator: "-").prefix(60)
        let clean = base.hasSuffix("-") ? String(base.dropLast()) : String(base)
        return (clean.isEmpty ? "conversation" : clean.lowercased()) + ".md"
    }

    /// La conversation en un fichier lisible : qui a dit quoi, et ce que l'agent a fait entre deux.
    public func markdown(_ session: Session) -> String {
        let agent = Engines.name(session.provider)
        let ends = ["cancelled": "interrompu", "max_tokens": "limite de longueur atteinte", "refusal": "refus du modèle", "max_turn_requests": "limite d'étapes atteinte"]
        let verbs = ["read": "Lire", "edit": "Modifier", "delete": "Supprimer", "move": "Déplacer"]
        func quote(_ t: String) -> String { t.split(separator: "\n", omittingEmptySubsequences: false).map { $0.isEmpty ? ">" : "> " + $0 }.joined(separator: "\n") }
        let body = entries.compactMap { entry -> String? in
            switch entry {
            case .user(let text, let n, let from, let lost):
                let head = from.map { "## " + $0 } ?? (lost ? "## Toi (jamais parti)" : "## Toi")
                let images = n > 0 ? "*(\(n) image\(n > 1 ? "s" : "") jointe\(n > 1 ? "s" : ""))*" : ""
                return [head, text, images].filter { !$0.isEmpty }.joined(separator: "\n\n")
            case .assistant(let text):
                let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
                return t.isEmpty ? nil : "## \(agent)\n\n\(t)"
            case .tools(let tools):
                return tools.map { t in
                    let label = verbs[t.kind].flatMap { verb in t.paths.first.map { verb + " " + SessionFile.baseName($0) } } ?? t.title
                    return "- " + label + (t.status == "failed" ? " (échec)" : "")
                }.joined(separator: "\n")
            case .question(let ask):
                return ask.questions.enumerated().map { i, q in
                    let answer = i < ask.answers.count ? ask.answers[i] : nil
                    let said = answer.map { ($0.selected + [$0.other].compactMap { $0 }).joined(separator: " · ") }
                        ?? (ask.outcome == nil ? "sans réponse" : ask.outcome == "cancelled" ? "annulée" : "écartée")
                    return "- **\(q)** \(said)"
                }.joined(separator: "\n")
            case .notice(let label): return "*(\(label))*"
            case .error(let message): return quote("Erreur : " + message)
            case .refused(let message, let title): return quote("Refusé par HUD : \(message) (\(title))")
            case .end(let reason): return ends[reason].map { "*(\($0))*" }
            }
        }
        let day = session.createdAt.map { Date(timeIntervalSince1970: $0 / 1000).formatted(.iso8601.year().month().day()) } ?? ""
        let origin = [agent, session.worktree?.origin ?? session.cwd, day].filter { !$0.isEmpty }.joined(separator: " · ")
        return (["# \(session.title)", "", origin, "", body.joined(separator: "\n\n")].joined(separator: "\n")).trimmingCharacters(in: .whitespacesAndNewlines) + "\n"
    }
}

// ── les routes ──

extension HudClient {
    private func sessionRead<T: Decodable>(_ data: Data) throws -> T { try JSONDecoder().decode(T.self, from: data) }

    public func sessionWorld() async throws -> SessionWorld { try await get("api/bootstrap") }

    public func sessionCopy(_ id: String) async throws -> SessionCopy? {
        struct R: Decodable { var id: String; var worktree: SessionCopy? }
        let all: [R] = try await get("api/sessions")
        return all.first { $0.id == id }?.worktree
    }

    public func sessionGit(_ id: String) async throws -> SessionGit { try await get("api/sessions/\(id)/git") }

    public func sessionCommit(_ id: String, message: String) async throws {
        try await send("api/sessions/\(id)/commit", json: ["message": message])
    }

    public func sessionPublish(_ id: String) async throws -> SessionPublished {
        try sessionRead(await send("api/sessions/\(id)/publish", json: [String: String]()))
    }

    public func sessionTree(_ id: String, path: String = "", q: String = "") async throws -> [SessionEntry] {
        struct R: Decodable { var entries: [SessionEntry] }
        var query: [String: String] = [:]
        if !path.isEmpty { query["path"] = path }
        if !q.isEmpty { query["q"] = q }
        let r: R = try await get("api/sessions/\(id)/tree", query)
        return r.entries
    }

    public func sessionFile(_ id: String, path: String) async throws -> SessionFile {
        try await get("api/sessions/\(id)/file", ["path": path])
    }

    /// L'adresse à jeton d'où le fichier se charge tel quel.
    public func sessionRawURL(_ file: SessionFile) -> URL? { previewURL(file.raw) }

    /// Le fichier entier. L'adresse porte son jeton : rien de la connexion à HUD ne part avec.
    public func sessionRaw(_ file: SessionFile) async throws -> Data {
        guard let url = sessionRawURL(file) else { throw HudError("Lecture du fichier impossible.") }
        let (data, response) = try await URLSession.shared.data(from: url)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 413 { throw HudError("Fichier trop gros pour être chargé en entier.", status: status) }
        guard status == 200 else { throw HudError("Lecture du fichier impossible.", status: status) }
        return data
    }

    public func sessionOpenInEditor(_ id: String, path: String) async throws {
        try await send("api/sessions/\(id)/open-in", json: ["path": path, "app": "vscode"])
    }

    public func sessionReveal(_ id: String, path: String) async throws {
        try await send("api/sessions/\(id)/reveal", json: ["path": path])
    }

    public func sessionContext(_ id: String, fresh: Bool = false) async throws -> SessionContext {
        try await get("api/sessions/\(id)/context", fresh ? ["fresh": "1"] : [:])
    }

    public func sessionCompact(_ id: String) async throws { try await send("api/sessions/\(id)/compact", json: [String: String]()) }

    public func sessionClose(_ id: String) async throws { try await send("api/sessions/\(id)/close", json: [String: String]()) }

    public func sessionSwitch(_ id: String, provider: String, force: Bool = false) async throws {
        struct Body: Encodable { let provider: String; let force: Bool? }
        try await send("api/sessions/\(id)/provider", json: Body(provider: provider, force: force ? true : nil))
    }

    public func sessionTerminals(_ id: String) async throws -> [SessionTerminal] {
        struct R: Decodable { var terminals: [SessionTerminal] }
        let r: R = try await get("api/sessions/\(id)/terminals")
        return r.terminals
    }

    public func sessionOpenTerminal(_ id: String, cols: Int, rows: Int) async throws -> SessionTerminal {
        try sessionRead(await send("api/sessions/\(id)/terminals", json: ["cols": cols, "rows": rows]))
    }

    public func sessionCloseTerminal(_ termId: String) async throws {
        _ = try await data(request("api/terminals/\(termId)", method: "DELETE"))
    }

    public func sessionHarness(cwd: String) async throws -> SessionHarness { try await get("api/harnais/agent", ["cwd": cwd]) }

    /// Ranger la todo : sans `apply`, un aperçu seulement.
    public func sessionTidy(cwd: String, apply: Bool) async throws -> SessionToolRun {
        struct Body: Encodable { var tool: String; var cwd: String; var apply: Bool }
        return try sessionRead(await send("api/harnais/run", json: Body(tool: "parcours_range", cwd: cwd, apply: apply)))
    }

    /// Le journal d'une session, rejoué après `after` puis suivi en direct, sur une liaison à part.
    /// `replayed` : tout le passé est arrivé ; sans `live`, le flux s'arrête là et la liaison avec lui.
    public func sessionEvents(_ id: String, after: Int = 0, live: Bool = true) -> AsyncThrowingStream<(events: [HudEvent], replayed: Bool), Error> {
        AsyncThrowingStream { out in
            let socket = self.socket()
            socket.resume()
            let reader = Task {
                struct Kind: Decodable { var type: String; var sessionId: String? }
                do {
                    let ask = try JSONSerialization.data(withJSONObject: ["type": "subscribe", "sessionId": id, "lastSeq": after, "batch": true] as [String: Any])
                    try await socket.send(.string(String(decoding: ask, as: UTF8.self)))
                    while !Task.isCancelled {
                        guard case .string(let s) = try await socket.receive() else { continue }
                        let data = Data(s.utf8)
                        guard let kind = try? JSONDecoder().decode(Kind.self, from: data) else { continue }
                        if kind.type == "replay_done", kind.sessionId == id {
                            out.yield(([], true))
                            if !live { break }
                        }
                        guard kind.type == "event" || kind.type == "events", let message = try? JSONDecoder().decode(ServerMessage.self, from: data) else { continue }
                        switch message {
                        case .event(let e) where e.sessionId == id: out.yield(([e], false))
                        case .events(let session, let list) where session == id: out.yield((list, false))
                        default: break
                        }
                    }
                    out.finish()
                } catch { out.finish(throwing: error) }
            }
            out.onTermination = { _ in
                reader.cancel()
                socket.cancel(with: .goingAway, reason: nil)
            }
        }
    }
}
