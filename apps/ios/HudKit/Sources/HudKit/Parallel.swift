// Ce qui travaille à côté du fil : les sous-agents et les commandes en arrière-plan (mêmes mots que l'écran web).
import Foundation

public struct SubAgent: Sendable, Equatable, Identifiable {
    public var id: String
    public var title: String
    public var kind: String?
    public var model: String?
    public var effort: String?
    public var state: String
    public var startedAt: Double
    public var endedAt: Double?
    public var request: String?
    public var result: String?
    public var error: String?
    public var byYou = false
    public var steps: [Tool] = []
    /// Fini et déjà vu : le message suivant de l'humain l'a retiré de la liste.
    public var cleared = false
}

public struct BackCommand: Sendable, Equatable, Identifiable {
    public var id: String
    public var title: String
    public var command: String
    public var state: String
    /// Faux : personne ne dira sa fin, on ne prétend pas qu'elle tourne.
    public var followed: Bool
    public var startedAt: Double
    public var endedAt: Double?
    public var code: Double?
    public var stoppable = false
    public var byYou = false
    public var cleared = false
}

public struct CommandOutput: Decodable, Sendable {
    public var texte: String
    public var coupee: Bool
}

public struct ParallelLine: Sendable, Identifiable, Equatable {
    public enum State: Sendable { case working, failed, stopped, done, unknown }
    public var id: String
    public var isCommand: Bool
    public var name: String
    public var model: String
    public var state: State
    public var says: String
    /// Il attend un accord : sa ligne se lit en ambre.
    public var asks = false
    public var start: Double
    public var end: Double?
    public var stoppable: Bool

    /// « 45 s », « 3 min », « 1 h 05 ».
    public static func duration(_ ms: Double) -> String {
        let s = max(0, Int((ms / 1000).rounded()))
        if s < 60 { return "\(s) s" }
        let m = s / 60
        return m < 60 ? "\(m) min" : "\(m / 60) h \(String(format: "%02d", m % 60))"
    }

    /// « Au travail depuis 3 min, recherche ».
    public func stateLine(now: Double, kind: String? = nil) -> String {
        let d = Self.duration((end ?? now) - start)
        if state == .stopped { return "\(says) après \(d)" }
        let e = isCommand ? "e" : ""
        let text = switch state {
        case .working: isCommand ? "En cours depuis \(d)" : "Au travail depuis \(d)"
        case .unknown: "Lancée il y a \(d)"
        case .done: "Fini\(e) en \(d)"
        default: "Arrêté\(e) après \(d)"
        }
        guard let kind, !kind.isEmpty, !kind.lowercased().hasPrefix("general") else { return text }
        let named = kind.lowercased() == "explore" ? "recherche" : kind.lowercased() == "plan" ? "plan" : kind
        return "\(text), \(named)"
    }

    /// La première ligne de ce qu'il a rendu, sans ses marques de mise en forme.
    static func firstLine(_ md: String?) -> String {
        for line in (md ?? "").split(separator: "\n") {
            let bare = String(line).replacingOccurrences(of: #"^[\s>#*-]+|^\d+\.\s+|\*\*|__|`"#, with: "", options: .regularExpression).trimmingCharacters(in: .whitespaces)
            if !bare.isEmpty, bare.contains(where: { !"|=:- ".contains($0) }) { return bare }
        }
        return ""
    }

    static func alive(_ state: String) -> Bool { state == "running" || state == "waiting" }
    static func of(_ state: String) -> State { alive(state) ? .working : state == "done" ? .done : state == "failed" ? .failed : .stopped }

    public init(_ a: SubAgent) {
        id = a.id
        isCommand = false
        name = a.title
        model = [a.model, a.effort].compactMap(\.self).joined(separator: " ")
        state = Self.of(a.state)
        start = a.startedAt
        end = a.endedAt
        stoppable = Self.alive(a.state)
        asks = a.state == "waiting"
        says = switch a.state {
        case "waiting": "Attend ton accord"
        case "running": a.steps.last?.title ?? "Démarre"
        case "failed": Self.firstLine(a.error).isEmpty ? "Arrêté sur une erreur" : Self.firstLine(a.error)
        case "cancelled": a.byYou ? "Arrêté par toi" : "Arrêté"
        case "lost": "Arrêté avec l'agent"
        default: Self.firstLine(a.result).isEmpty ? "Fini" : Self.firstLine(a.result)
        }
    }

    public init(_ c: BackCommand) {
        id = c.id
        isCommand = true
        name = c.title
        model = ""
        state = Self.alive(c.state) && !c.followed ? .unknown : Self.of(c.state)
        start = c.startedAt
        end = c.endedAt
        stoppable = c.stoppable && Self.alive(c.state)
        says = switch (state, c.state) {
        case (.failed, _): c.code.map { "Échec, code \(Int($0))" } ?? "Échec"
        case (_, "cancelled"): c.byYou ? "Arrêtée par toi" : "Commande arrêtée"
        case (_, "lost"): "Arrêtée avec l'agent"
        default: "Commande en arrière-plan"
        }
    }
}

extension Timeline {
    /// Une ligne par sous-agent et par commande, dans l'ordre de lancement.
    public var parallel: [ParallelLine] {
        (agents.filter { !$0.cleared }.map { ParallelLine($0) } + commands.filter { !$0.cleared }.map { ParallelLine($0) }).sorted { $0.start < $1.start }
    }

    mutating func clearSeen() {
        for i in agents.indices where !ParallelLine.alive(agents[i].state) { agents[i].cleared = true }
        for i in commands.indices where !ParallelLine.alive(commands[i].state) { commands[i].cleared = true }
    }

    mutating func applyParallel(_ e: HudEvent) {
        let p = e.payload
        guard let id = p["id"]?.string else { return }
        switch e.type {
        case "subagent":
            var a = SubAgent(id: id, title: p["title"]?.string ?? "", kind: p["kind"]?.string, model: p["model"]?.string, effort: p["effort"]?.string,
                             state: p["state"]?.string ?? "lost", startedAt: p["startedAt"]?.number ?? e.timestamp, endedAt: p["endedAt"]?.number,
                             request: p["request"]?.string, result: p["result"]?.string, error: p["error"]?.string, byYou: p["parToi"]?.bool == true)
            if let i = agents.firstIndex(where: { $0.id == id }) {
                // Relancé après avoir fini : ses gestes d'avant ne sont plus les siens.
                if agents[i].startedAt == a.startedAt { (a.steps, a.cleared) = (agents[i].steps, agents[i].cleared && !ParallelLine.alive(a.state)) }
                agents[i] = a
            } else { agents.append(a) }
        case "subagent_step":
            guard let i = agents.firstIndex(where: { $0.id == id }), let call = p["toolCallId"]?.string else { return }
            let step = Tool(id: call, title: p["title"]?.string ?? "", kind: p["kind"]?.string ?? "other", status: p["status"]?.string ?? "pending")
            if let j = agents[i].steps.firstIndex(where: { $0.id == call }) { agents[i].steps[j] = step } else { agents[i].steps.append(step) }
        case "background_command":
            var c = BackCommand(id: id, title: p["title"]?.string ?? "", command: p["command"]?.string ?? "", state: p["state"]?.string ?? "lost",
                                followed: p["suivie"]?.bool == true, startedAt: p["startedAt"]?.number ?? e.timestamp, endedAt: p["endedAt"]?.number,
                                code: p["code"]?.number, stoppable: p["arretable"]?.bool == true, byYou: p["parToi"]?.bool == true)
            if let i = commands.firstIndex(where: { $0.id == id }) {
                c.cleared = commands[i].cleared
                commands[i] = c
            } else { commands.append(c) }
        default: break
        }
    }
}

extension HudClient {
    public func commandOutput(_ sessionId: String, _ commandId: String) async throws -> CommandOutput {
        try await get("api/sessions/\(sessionId)/commandes/\(commandId.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? commandId)")
    }
}
