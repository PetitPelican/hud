// Les formes du protocole de HUD (packages/protocol), lues avec indulgence : un champ inconnu ne casse rien.
import Foundation

public enum JSONValue: Decodable, Sendable, Equatable {
    case null, bool(Bool), number(Double), string(String), array([JSONValue]), object([String: JSONValue])

    public init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let v = try? c.decode(Bool.self) { self = .bool(v) }
        else if let v = try? c.decode(Double.self) { self = .number(v) }
        else if let v = try? c.decode(String.self) { self = .string(v) }
        else if let v = try? c.decode([JSONValue].self) { self = .array(v) }
        else { self = .object(try c.decode([String: JSONValue].self)) }
    }

    public subscript(_ key: String) -> JSONValue? { if case .object(let o) = self { return o[key] }; return nil }
    public var string: String? { if case .string(let s) = self { return s }; return nil }
    public var number: Double? { if case .number(let n) = self { return n }; return nil }
    public var bool: Bool? { if case .bool(let b) = self { return b }; return nil }
    public var array: [JSONValue] { if case .array(let a) = self { return a }; return [] }
    /// Pour renvoyer au service ce qu'il a donné (« Annuler »).
    public var plain: Any {
        switch self {
        case .null: NSNull()
        case .bool(let b): b
        case .number(let n): n == n.rounded() && abs(n) < 1e15 ? Int(n) as Any : n
        case .string(let s): s
        case .array(let a): a.map(\.plain)
        case .object(let o): o.mapValues(\.plain)
        }
    }
}

public struct Session: Codable, Identifiable, Sendable, Hashable {
    public var id: String
    public var provider: String
    public var title: String
    public var titleFixed: Bool?
    public var cwd: String
    public var model: String?
    public var mode: String?
    public var status: String
    public var updatedAt: Double
    public var lastSeq: Int
    public var archived: Bool?
    public var pinned: Bool?
    public var preview: String?
    public var sectionId: String?
    public var kind: String?
    public var createdAt: Double?
    public var parentId: String?
    public var worktree: Worktree?
    public var models: [Named]?
    public var modes: [Named]?
    public var options: [Setting]?
    public var commands: [Command]?
    /** L'agent vit dans un terminal, hors de HUD : on le suit et on lui écrit, ses questions se règlent dans l'app Claude. */
    /// L'abonnement qui paie cet agent.
    public var account: String?
    public var accountId: String?
    public var accountNext: AccountNext?
    /** "choisi" : réglé à part ; "reste" : il garde l'ancien compte. */
    public var accountFixe: String?
    public var outside: Bool?
    /** Des messages attendent dans sa file, en pause : rien ne partira sans toi. */
    public var queuePaused: Bool?
    /** Son dernier tour s'est arrêté : "error", ou "limit" pour la limite du forfait. */
    public var halted: String?
    /** Le dernier événement lu, sur n'importe quel écran. */
    public var readSeq: Int?
    /** Au travail : ce qu'il fait ("think", "execute", "read"…). */
    public var doing: String?
    /** « running » pour un compactage lancé par HUD : au repos dans la liste. */
    public var compactage: Bool?
    /** Ses sous-agents au travail. */
    public var sousAgents: Int?
    /** Ce qu'il laisse tourner en fond, même son tour fini. */
    public var tasks: [Running]?
    public struct Running: Codable, Sendable, Hashable, Identifiable {
        public var id: String
        /** "shell" pour un programme, "agent" pour un sous-agent, "serve" pour une page servie. */
        public var kind: String
        public var title: String
        public var since: Double
    }
    /** Une vraie tâche active en fond (hors page servie) : fait remonter l'agent dans « À suivre ». */
    public var inBackground: Bool { (tasks ?? []).contains { $0.kind != "serve" } }
    /** Au moins une page servie en attente (serveur local, page d'installation). */
    public var serving: Bool { (tasks ?? []).contains { $0.kind == "serve" } }

    public var waits: Bool { status == "waiting_permission" || status == "waiting_question" }
    public var working: Bool { status == "running" }
    /** Au travail pour quelqu'un : un compactage lancé par HUD ne compte pas. */
    public var busy: Bool { working && compactage != true }
    /** Au repos dans la liste. */
    public var resting: Bool { status == "idle" || (working && !busy) }
}

/** Un choix annoncé par l'agent : modèle, mode, valeur d'un réglage. */
public struct Named: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var name: String
    public var description: String?
}

/** Un réglage que l'agent laisse changer en route (effort, mode rapide…). */
public struct Setting: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var name: String
    public var value: String
    public var choices: [Named]
}

public struct Command: Codable, Sendable, Hashable, Identifiable {
    public var name: String
    public var description: String?
    public var id: String { name }
}

public struct Worktree: Codable, Sendable, Hashable {
    public var origin: String
    public var branch: String
}

public struct ListSection: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var name: String
    public var position: Double
}

public struct Project: Codable, Sendable, Hashable, Identifiable {
    public var name: String
    public var path: String
    public init(name: String, path: String) { self.name = name; self.path = path }
    public var id: String { path }
}

extension Array where Element == PageEntry {
    /// La page dont `url` est le lien claude.ai : celle que HUD sait montrer lui-même, sans compte.
    public func published(_ url: URL) -> PageEntry? {
        guard url.host() == "claude.ai", url.pathComponents.contains("artifact") else { return nil }
        return first { $0.url.flatMap(URL.init(string:))?.lastPathComponent == url.lastPathComponent }
    }
}

public struct PageEntry: Codable, Sendable, Hashable, Identifiable {
    public var sessionId: String
    public var path: String
    public var name: String
    public var title: String?
    public var updatedAt: Double
    /** Le lien claude.ai, quand l'agent a publié la page en artefact. */
    public var url: String?
    public var id: String { sessionId + "/" + path }

    public init(sessionId: String, path: String, name: String, title: String? = nil, updatedAt: Double = 0, url: String? = nil) {
        self.sessionId = sessionId
        self.path = path
        self.name = name
        self.title = title
        self.updatedAt = updatedAt
        self.url = url
    }
}

public struct UsageLimit: Codable, Sendable, Hashable {
    public var name: String
    public var window: String
    public var used: Double
    public var resetsAt: Double?
}

public struct Usage: Codable, Sendable {
    public var available: Bool
    public var reason: String?
    public var limits: [UsageLimit]
}

public struct SearchHit: Codable, Sendable, Hashable {
    public var sessionId: String
    public var seq: Int
    public var excerpt: String
}

public struct HudEvent: Decodable, Sendable {
    public var seq: Int
    public var sessionId: String
    public var timestamp: Double
    public var type: String
    public var payload: JSONValue
}

/// Ce que le service pousse sur le fil ; ce que l'app n'affiche pas est ignoré.
public enum ServerMessage: Decodable, Sendable {
    case event(HudEvent)
    case events(sessionId: String, [HudEvent])
    case replayDone(sessionId: String, lastSeq: Int)
    case sessions([Session])
    case session(Session)
    case sections([ListSection])
    case usageAlert(UsageAlert)
    case ack(clientId: String)
    case failure(message: String, sessionId: String?, clientId: String?)
    case other

    private enum K: String, CodingKey { case type, event, events, sessionId, lastSeq, sessions, session, sections, clientId, message, alerte }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        switch try c.decode(String.self, forKey: .type) {
        case "event": self = .event(try c.decode(HudEvent.self, forKey: .event))
        case "events": self = .events(sessionId: try c.decode(String.self, forKey: .sessionId), try c.decode([HudEvent].self, forKey: .events))
        case "replay_done": self = .replayDone(sessionId: try c.decode(String.self, forKey: .sessionId), lastSeq: try c.decodeIfPresent(Int.self, forKey: .lastSeq) ?? 0)
        case "sessions": self = .sessions(try c.decode([Session].self, forKey: .sessions))
        case "session": self = .session(try c.decode(Session.self, forKey: .session))
        case "sections": self = .sections(try c.decode([ListSection].self, forKey: .sections))
        case "alerte_conso": self = .usageAlert(try c.decode(UsageAlert.self, forKey: .alerte))
        case "ack": self = .ack(clientId: try c.decode(String.self, forKey: .clientId))
        case "error": self = .failure(message: try c.decode(String.self, forKey: .message), sessionId: try c.decodeIfPresent(String.self, forKey: .sessionId), clientId: try c.decodeIfPresent(String.self, forKey: .clientId))
        default: self = .other
        }
    }
}

/// L'attente avant de se rebrancher : tout de suite, puis de plus en plus espacée.
public enum Backoff {
    public static func delay(attempt: Int) -> Double { attempt <= 0 ? 0 : min(15, pow(2, Double(min(attempt, 8) - 1))) }
}
