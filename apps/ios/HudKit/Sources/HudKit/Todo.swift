// « À faire » : la todo d'un agent telle que le service la lit, et les gestes de l'humain dessus. Le fichier de l'agent
// reste la seule source : on n'envoie que des clés, et chaque réponse rend la liste relue.
import Foundation

public struct TodoLine: Decodable, Sendable, Equatable {
    public enum State: String, Decodable, Sendable {
        case waiting = "attend", now = "cours", next = "suite", started = "comm", done = "fini"
        public init(from decoder: Decoder) throws {
            self = State(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .next
        }
    }

    public struct Step: Decodable, Sendable, Equatable {
        public enum State: String, Decodable, Sendable { case done = "fait", here = "ici", todo = "a-faire" }
        public var title: String
        public var state: State
        private enum CodingKeys: String, CodingKey { case title = "titre", state = "etat" }
    }

    /** L'empreinte du bloc : elle change dès que son texte change. */
    public var key: String
    public var state: State
    public var title: String
    public var detail: String
    public var doneWhen: String
    /** Un chantier : ses étapes, le rang de celle où il en est, et la clé de celle qu'on coche. */
    public var steps: [Step]?
    public var rank: Int?
    public var stepKey: String?
    private enum CodingKeys: String, CodingKey { case key = "cle", state = "s", title = "t", detail = "d", doneWhen = "fin", steps = "etapes", rank = "n", stepKey = "etape" }

    /** Tirée de la liste que l'agent tient dans la session : elle se lit, elle ne se coche pas. */
    public var fixed: Bool { key == Self.fromSession }
    static let fromSession = "session"
    /** Un chantier se coche étape par étape : sa case vaut pour celle où il en est. */
    public var tick: String { stepKey ?? key }

    public var stepLine: String? {
        guard let steps, let rank, steps.indices.contains(rank - 1) else { return nil }
        return "Étape \(rank) sur \(steps.count) : \(steps[rank - 1].title)"
    }
}

/// Un bloc rangé en sommeil, faute de mouvement.
public struct TodoAsleep: Decodable, Sendable, Equatable {
    public var key: String
    public var title: String
    var day: String
    var steps: Int?
    private enum CodingKeys: String, CodingKey { case key = "cle", title = "t", day = "le", steps = "etapes" }

    public var since: String {
        let d = day.split(separator: "-")
        let when = d.count == 3 ? "en sommeil depuis le \(d[2])/\(d[1])" : "en sommeil"
        return (steps.map { "Chantier de \($0) étape\($0 > 1 ? "s" : "") · " } ?? "") + when
    }
}

public struct TodoList: Decodable, Sendable, Equatable {
    public var present = false
    public var lines: [TodoLine] = []
    public var asleep: [TodoAsleep] = []
    public var asleepProblem: String?
    private enum CodingKeys: String, CodingKey { case present = "presente", lines = "lignes", asleep = "sommeil", asleepProblem = "sommeilErreur" }

    public init() {}
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        present = try c.decode(Bool.self, forKey: .present)
        lines = try c.decodeIfPresent([TodoLine].self, forKey: .lines) ?? []
        asleep = try c.decodeIfPresent([TodoAsleep].self, forKey: .asleep) ?? []
        asleepProblem = try c.decodeIfPresent(String.self, forKey: .asleepProblem)
    }

    public func lines(_ state: TodoLine.State) -> [TodoLine] { lines.filter { $0.state == state } }

    /// La liste que l'agent tient dans la session, tant qu'il lui reste une ligne, donne les étapes de « Maintenant ».
    public func with(_ tasks: [AgentTask]) -> TodoList {
        guard let at = tasks.firstIndex(where: { $0.status == "in_progress" }) ?? tasks.firstIndex(where: { $0.status != "completed" }) else { return self }
        let steps = tasks.enumerated().map { i, t in TodoLine.Step(title: t.title, state: t.status == "completed" ? .done : i == at ? .here : .todo) }
        var out = self
        for i in out.lines.indices where out.lines[i].state == .now {
            out.lines[i].steps = steps
            out.lines[i].rank = at + 1
        }
        if out.lines(.now).isEmpty {
            out.lines.append(TodoLine(key: TodoLine.fromSession, state: .now, title: tasks[at].title, detail: "", doneWhen: "", steps: steps, rank: at + 1))
        }
        return out
    }
}

public enum TodoGesture: Encodable, Sendable, Equatable {
    case check(key: String, done: Bool), add(String), move(key: String, before: String?)
    case first(key: String), now(key: String), remove(key: String), wake(key: String)

    private enum K: String, CodingKey { case type, cle, fait, texte, avant }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: K.self)
        func plain(_ type: String, _ key: String) throws {
            try c.encode(type, forKey: .type)
            try c.encode(key, forKey: .cle)
        }
        switch self {
        case .check(let key, let done):
            try plain("cocher", key)
            try c.encode(done, forKey: .fait)
        case .add(let text):
            try c.encode("ajouter", forKey: .type)
            try c.encode(text, forKey: .texte)
        case .move(let key, let before):
            try plain("deplacer", key)
            try c.encode(before, forKey: .avant) // « null » : à la fin
        case .first(let key): try plain("premier", key)
        case .now(let key): try plain("maintenant", key)
        case .remove(let key): try plain("retirer", key)
        case .wake(let key): try plain("reprendre", key)
        }
    }

    /// Une ligne d'« Ensuite » tirée dans une liste iOS, où `to` se compte avant le retrait. `nil` : elle ne bouge pas.
    public static func move(_ keys: [String], from: Int, to: Int) -> TodoGesture? {
        guard keys.indices.contains(from), to >= 0, to <= keys.count, to != from, to != from + 1 else { return nil }
        return .move(key: keys[from], before: to < keys.count ? keys[to] : nil)
    }
}

public struct TodoReply: Decodable, Sendable {
    public var list: TodoList
    /** Ce que le geste a fait, en une phrase. */
    public var said: String
    /** De quoi l'annuler. */
    public var undo: String?
    private enum CodingKeys: String, CodingKey { case list = "vue", said = "dit", undo = "annule" }
}

/// Ce que l'archivage ferait, mesuré à blanc.
public struct TodoArchive: Decodable, Sendable, Equatable {
    public var tasks: Int
    public var journeys: Int
    private enum CodingKeys: String, CodingKey { case tasks = "taches", journeys = "chantiers" }

    public var nothing: Bool { tasks + journeys == 0 }
    public var text: String {
        if nothing { return "Rien à archiver : l'outil garde celles-ci (étapes d'un chantier ouvert, constats à rejouer)." }
        let parts = [tasks > 0 ? Labels.pluriel(tasks, "tâche finie", "tâches finies") : "", journeys > 0 ? Labels.pluriel(journeys, "chantier fini", "chantiers finis") : ""]
        return parts.filter { !$0.isEmpty }.joined(separator: " et ") + (tasks + journeys > 1 ? " partent" : " part") + " aux archives. Le reste ne bouge pas."
    }
}

extension HudClient {
    private func todoPath(_ id: String) -> String { "api/sessions/\(id)/todo" }
    public func todo(_ id: String) async throws -> TodoList { try await get(todoPath(id)) }
    public func todoDo(_ id: String, _ gesture: TodoGesture) async throws -> TodoReply {
        try JSONDecoder().decode(TodoReply.self, from: await send(todoPath(id) + "/gestes", json: gesture))
    }
    public func todoUndo(_ id: String, _ gesture: String) async throws -> TodoList {
        struct R: Decodable { var vue: TodoList }
        return try JSONDecoder().decode(R.self, from: await send(todoPath(id) + "/annuler", json: ["geste": gesture])).vue
    }
    public func todoArchivePreview(_ id: String) async throws -> TodoArchive { try await get(todoPath(id) + "/archive") }
    public func todoArchive(_ id: String) async throws -> TodoReply {
        try JSONDecoder().decode(TodoReply.self, from: await send(todoPath(id) + "/archive", json: [String: String]()))
    }

    /// Une session neuve du moteur dans la même fiche. Rend vrai quand la conversation était déjà vide.
    public func sessionClear(_ id: String) async throws -> Bool {
        struct R: Decodable { var deja: Bool? }
        return try JSONDecoder().decode(R.self, from: await send("api/sessions/\(id)/vider", json: [String: String]())).deja == true
    }
    public func sessionRestart(_ id: String) async throws -> Restart.Reply {
        try JSONDecoder().decode(Restart.Reply.self, from: await send("api/sessions/\(id)/redemarrer", json: [String: String]()))
    }

    /// La sortie entière d'un geste que le service avait coupée en renvoyant l'historique.
    public func toolOutput(_ id: String, seq: Int) async throws -> String? {
        struct R: Decodable { var output: String? }
        let r: R = try await get("api/sessions/\(id)/details-outil", ["output": String(seq)])
        return r.output
    }
}

/// « Redémarrer » un agent : quand le geste est offert, ce qu'il arrête, et ce qu'on en dit après.
public enum Restart {
    public struct Reply: Decodable, Sendable {
        public var reprise: Bool
        public var eteint: Bool?
    }

    public static func blocked(_ s: Session) -> String? {
        if s.waits { return "Il attend ta réponse : réponds d'abord." }
        if s.working { return "Il travaille : attends la fin de son tour." }
        if (s.sousAgents ?? 0) > 0 { return "Ses sous-agents travaillent encore." }
        if s.outside == true { return "Il est ouvert dans un terminal : redémarre-le là-bas." }
        return nil
    }

    public static func stops(_ s: Session) -> String? {
        let titles = (s.tasks ?? []).map(\.title)
        guard !titles.isEmpty else { return nil }
        let left = titles.count - 2
        return "Arrête ce qui tourne en arrière-plan : " + titles.prefix(2).joined(separator: ", ") + (left > 0 ? " et \(left) autre\(left > 1 ? "s" : "")" : "") + "."
    }

    public static func said(_ name: String, _ r: Reply) -> String {
        if r.eteint == true { return "\(name) est éteint : il prendra tout à son prochain message." }
        if !r.reprise { return "\(name) a redémarré, mais sa conversation n'a pas pu être rouverte : il repart d'une neuve." }
        return "\(name) a redémarré, sa conversation reprend."
    }
}

/// Les moteurs d'agent que HUD sait mener, dans l'ordre où ils se montrent partout.
public enum Engines {
    public static let all = ["claude", "antigravity", "opencode"]

    public static func name(_ id: String) -> String { ["claude": "Claude", "antigravity": "Antigravity", "opencode": "OpenCode"][id] ?? id }

    /// Ceux qu'on propose. Un service d'avant OpenCode n'en dit rien : les deux d'origine.
    public static func offered(_ ready: [String]) -> [String] { all.filter { $0 != "opencode" || ready.contains($0) } }

    public static func others(than id: String, ready: [String]) -> [String] { offered(ready).filter { $0 != id } }
}

extension Array where Element == Ask {
    /// Le décompte le plus court d'abord, puis celles que l'agent attend sans délai, puis celles qu'il n'attend plus.
    public var byUrgency: [Ask] {
        func rank(_ a: Ask) -> Int { !a.awaited ? 2 : a.deadline != nil ? 0 : 1 }
        return enumerated().sorted { a, b in
            let (x, y) = (rank(a.element), rank(b.element))
            if x != y { return x < y }
            if x == 0, a.element.deadline != b.element.deadline { return a.element.deadline! < b.element.deadline! }
            return a.offset < b.offset
        }.map(\.element)
    }

    /// La question qui dit la même chose qu'une tâche « attend ta réponse » : elle ne se montre qu'une fois.
    public func same(as title: String) -> Ask? {
        func words(_ t: String) -> String {
            t.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "fr_FR"))
                .split { !($0.isASCII && ($0.isLetter || $0.isNumber)) }.joined(separator: " ")
        }
        let mine = words(title)
        guard !mine.isEmpty else { return nil }
        return first { ask in
            ask.questions.contains { q in
                let theirs = words(q.question)
                return theirs == mine || (Swift.min(theirs.count, mine.count) >= 15 && (theirs.contains(mine) || mine.contains(theirs)))
            }
        }
    }
}
