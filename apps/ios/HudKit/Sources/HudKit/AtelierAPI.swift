// L'atelier : harnais, mémoire des agents, création d'agent et bancs d'essai.
// Les formes du service, lues avec indulgence : un champ absent d'une version plus ancienne vaut « vide ».
import Foundation

// ── l'indulgence ──

public protocol AtelierBlank { static var blank: Self { get } }
extension String: AtelierBlank { public static var blank: String { "" } }
extension Int: AtelierBlank { public static var blank: Int { 0 } }
extension Bool: AtelierBlank { public static var blank: Bool { false } }
extension Array: AtelierBlank { public static var blank: [Element] { [] } }

/// Un champ absent, nul ou d'une autre forme prend sa valeur vide au lieu de faire échouer toute la lecture.
@propertyWrapper
public struct Lax<T: Decodable & AtelierBlank & Sendable & Hashable>: Decodable, Sendable, Hashable {
    public var wrappedValue: T
    public init(wrappedValue: T) { self.wrappedValue = wrappedValue }
    public init(from decoder: Decoder) throws { wrappedValue = (try? decoder.singleValueContainer().decode(T.self)) ?? T.blank }
}

extension KeyedDecodingContainer {
    public func decode<T>(_ type: Lax<T>.Type, forKey key: Key) throws -> Lax<T> {
        try decodeIfPresent(type, forKey: key) ?? Lax(wrappedValue: T.blank)
    }
}

// ── le harnais ──

public struct AtelierTool: Decodable, Sendable, Hashable, Identifiable {
    @Lax public var id: String
    @Lax public var name: String
    @Lax public var category: String
    @Lax public var command: String
    @Lax public var summary: String
}

public struct AtelierSkill: Decodable, Sendable, Hashable, Identifiable {
    @Lax public var id: String
    @Lax public var name: String
    @Lax public var command: String
    @Lax public var description: String
}

public struct AtelierToolType: Decodable, Sendable, Hashable, Identifiable {
    @Lax public var id: String
    @Lax public var label: String
    @Lax public var description: String
    @Lax public var tools: [String]
    @Lax public var estimatedTokens: Int
}

public struct AtelierWorkflow: Decodable, Sendable, Hashable, Identifiable {
    @Lax public var id: String
    @Lax public var name: String
    @Lax public var tagline: String
    @Lax public var command: String
}

public struct AtelierProfile: Decodable, Sendable, Hashable, Identifiable {
    @Lax public var id: String
    @Lax public var name: String
    @Lax public var tagline: String
    public var path: String?
    @Lax public var summary: String
    @Lax public var profileClass: String
    @Lax public var harnaisProfil: String
    public var contextWindow: Int?
    @Lax public var skillsCount: Int
    @Lax public var recommendedTools: [String]
}

public struct AtelierParcours: Decodable, Sendable, Hashable {
    @Lax public var title: String
    public var current: String?
    @Lax public var done: Int
    @Lax public var total: Int

    /// Toutes les étapes faites et aucune en cours : le chantier est fini, on le dit.
    public var finished: Bool { (current ?? "").isEmpty && total > 0 && done >= total }
    public var badge: String { finished ? "Parcours fini \(done)/\(total)" : "Parcours \(done)/\(total)" }
    public var text: String {
        if finished { return "\(title) — plus rien en cours : à fermer, ou ouvrir le chantier suivant" }
        return current ?? title
    }
}

public struct AtelierAgent: Decodable, Sendable, Hashable, Identifiable {
    @Lax public var name: String
    @Lax public var cwd: String
    @Lax public var hasMemory: Bool
    @Lax public var hasClaudeMd: Bool
    @Lax public var hasAgentsMd: Bool
    @Lax public var harnaisDeclared: Bool
    public var harnaisVersion: String?
    public var upToDate: Bool?
    public var profileName: String?
    @Lax public var profileClass: String
    @Lax public var harnaisProfil: String
    public var parcours: AtelierParcours?
    @Lax public var deniedTools: [String]
    @Lax public var savedTokensEstimate: Int
    public var id: String { cwd }

    public var classLabel: String { profileClass == "conseiller" ? "Conseiller" : "Exécutant" }
}

public struct AtelierHook: Decodable, Sendable, Hashable, Identifiable {
    @Lax public var id: String
    @Lax public var name: String
    @Lax public var event: String
    public var matcher: String?
    @Lax public var source: String
    @Lax public var scope: String
    @Lax public var engines: String
    @Lax public var kind: String
    @Lax public var summary: String
    @Lax public var command: String
    public var path: String?

    /// Un script local se lit ; une garde du paquet, non.
    public var script: String? {
        guard let path, ["py", "sh", "ps1", "mjs", "js", "ts"].contains((path as NSString).pathExtension.lowercased()) else { return nil }
        return path
    }
}

public struct AtelierInstruction: Decodable, Sendable, Hashable, Identifiable {
    @Lax public var id: String
    @Lax public var level: String
    @Lax public var label: String
    @Lax public var appliesTo: String
    @Lax public var path: String
    @Lax public var lines: Int
    @Lax public var sizeBytes: Int
    @Lax public var estimatedTokens: Int
    @Lax public var headings: [String]
    @Lax public var summary: String
    public var parentProject: String?

    public var isGlobal: Bool { level == "global_user" || level == "global_atelier" }
    public var fileName: String { path.split(whereSeparator: { $0 == "/" || $0 == "\\" }).last.map(String.init) ?? "CLAUDE.md" }
}

public struct AtelierOverview: Decodable, Sendable, Hashable {
    @Lax public var available: Bool
    public var version: String?
    @Lax public var pythonAvailable: Bool
    public var atelierRoot: String?
    @Lax public var tools: [AtelierTool]
    @Lax public var skills: [AtelierSkill]
    @Lax public var toolTypes: [AtelierToolType]
    @Lax public var workflows: [AtelierWorkflow]
    @Lax public var profiles: [AtelierProfile]
    @Lax public var agents: [AtelierAgent]
    @Lax public var hooks: [AtelierHook]
    @Lax public var instructions: [AtelierInstruction]

    public var outdated: [AtelierAgent] { agents.filter { $0.upToDate == false } }
    public var catalogTokens: Int {
        let sum = toolTypes.reduce(0) { $0 + $1.estimatedTokens }
        return sum > 0 ? sum : 45000
    }
}

public struct AtelierRepetition: Decodable, Sendable, Hashable {
    @Lax public var family: String
    @Lax public var target: String
    @Lax public var label: String
    @Lax public var count: Int
    @Lax public var sessions: Int
    @Lax public var estimatedTokens: Int
    public var folder: String?
}

public struct AtelierRepetitions: Decodable, Sendable, Hashable {
    @Lax public var items: [AtelierRepetition]
    public var rawSummary: String?
    public var error: String?
}

public struct AtelierRun: Decodable, Sendable, Hashable {
    @Lax public var ok: Bool
    @Lax public var tool: String
    @Lax public var dryRun: Bool
    @Lax public var output: String
    public var error: String?
}

public struct AtelierToolsUpdate: Decodable, Sendable {
    @Lax public var ok: Bool
    @Lax public var savedTokensEstimate: Int
    public var error: String?
}

public struct AtelierDoc: Decodable, Sendable, Hashable {
    @Lax public var ok: Bool
    @Lax public var path: String
    @Lax public var content: String
    @Lax public var truncated: Bool
    public var error: String?
}

public struct AtelierMemoryFile: Decodable, Sendable, Hashable, Identifiable {
    @Lax public var path: String
    @Lax public var relPath: String
    @Lax public var name: String
    @Lax public var group: String
    @Lax public var shared: Bool
    @Lax public var lines: Int
    @Lax public var sizeBytes: Int
    @Lax public var summary: String
    public var id: String { path }
}

public struct AtelierMemory: Decodable, Sendable, Hashable {
    @Lax public var ok: Bool
    @Lax public var files: [AtelierMemoryFile]
    public var error: String?
}

// ── créer un agent ou une équipe ──

public struct AtelierMember: Codable, Sendable, Hashable, Identifiable {
    public var name: String
    public var role: String
    public var id: String { role }
    public init(name: String, role: String) { self.name = name; self.role = role }
    public static let trio = [AtelierMember(name: "PO", role: "po"), AtelierMember(name: "QA", role: "qa"), AtelierMember(name: "OPS", role: "ops")]
}

public struct AtelierCreateRequest: Encodable, Sendable, Hashable {
    public var name: String
    public var parentDir: String
    public var mode: String
    public var teamMembers: [AtelierMember]?
    public var harnaisProfil: String
    public var profileSheet: String?
    public var cap: String?
    public var provider: String
    public var enabledToolTypes: [String]
    public var enabledWorkflows: [String]
    public var createAgentsMd: Bool
    public var dryRun: Bool

    public init(name: String, parentDir: String, mode: String, teamMembers: [AtelierMember]?, harnaisProfil: String, profileSheet: String?, cap: String?, provider: String, enabledToolTypes: [String], enabledWorkflows: [String], createAgentsMd: Bool, dryRun: Bool) {
        self.name = name
        self.parentDir = parentDir
        self.mode = mode
        self.teamMembers = teamMembers
        self.harnaisProfil = harnaisProfil
        self.profileSheet = profileSheet
        self.cap = cap
        self.provider = provider
        self.enabledToolTypes = enabledToolTypes
        self.enabledWorkflows = enabledWorkflows
        self.createAgentsMd = createAgentsMd
        self.dryRun = dryRun
    }
}

public struct AtelierCreated: Decodable, Sendable, Hashable {
    @Lax public var name: String
    @Lax public var cwd: String
    public var role: String?

    /// « Boutique · QA » → « QA ».
    public var short: String {
        (name.range(of: " · ", options: .backwards).map { String(name[$0.upperBound...]) } ?? name).trimmingCharacters(in: .whitespaces)
    }
    public var isQa: Bool { role?.lowercased() == "qa" || short.uppercased() == "QA" }
    /// L'ordre d'équipe : QA en tête, puis PO, puis OPS, puis le reste.
    public var rank: Int {
        if isQa { return 0 }
        if role?.lowercased() == "po" || short.uppercased() == "PO" { return 1 }
        if role?.lowercased() == "ops" || short.uppercased() == "OPS" { return 2 }
        return 3
    }
}

public struct AtelierCreateResult: Decodable, Sendable, Hashable {
    public struct File: Decodable, Sendable, Hashable {
        @Lax public var path: String
        @Lax public var action: String
    }

    @Lax public var ok: Bool
    @Lax public var cwd: String
    @Lax public var alreadyExists: Bool
    @Lax public var files: [File]
    @Lax public var createdAgents: [AtelierCreated]
    public var error: String?
}

public struct AtelierSetup: Decodable, Sendable {
    public struct Provider: Decodable, Sendable, Hashable {
        @Lax public var id: String
        @Lax public var name: String
        @Lax public var available: Bool
        public var reason: String?
    }

    @Lax public var providers: [Provider]
    @Lax public var projects: [Project]
}

extension Project: AtelierBlank { public static var blank: Project { Project(name: "", path: "") } }

// ── les bancs d'essai ──

public struct AtelierBenchmark: Decodable, Sendable, Hashable, Identifiable {
    @Lax public var id: String
    @Lax public var provider: String
    @Lax public var model: String
    public var effort: String?
    public var aaIndex: Double?
    public var costPerTaskUsd: Double?
    public var priceInPerM: Double?
    public var priceOutPerM: Double?
    public var speedTps: Double?

    public var effortKey: String { effort ?? "none" }
}

public struct AtelierBenchmarks: Decodable, Sendable, Hashable {
    public var indexVersion: String?
    public var updatedAt: Double?
    public var note: String?
    @Lax public var keyConfigured: Bool
    @Lax public var entries: [AtelierBenchmark]
}

public struct AtelierKeyStatus: Decodable, Sendable {
    @Lax public var configured: Bool
    @Lax public var fromEnv: Bool
}

// ── les règles, sans écran ──

public enum Atelier {
    /// 950 → « 950 », 15000 → « 15 k », 2400 → « 2,4 k ».
    public static func tokens(_ n: Int) -> String {
        func short(_ v: Double) -> String {
            let s = String(format: "%.1f", v)
            return (s.hasSuffix(".0") ? String(s.dropLast(2)) : s).replacingOccurrences(of: ".", with: ",")
        }
        if n >= 1_000_000 { return short(Double(n) / 1_000_000) + " M" }
        if n >= 1000 { return short(Double(n) / 1000) + " k" }
        return String(n)
    }

    public static func fileSize(_ bytes: Int) -> String {
        func fr(_ v: Double) -> String {
            if v >= 100 { return String(Int(v.rounded())) }
            let s = String(format: "%.1f", v).replacingOccurrences(of: ".", with: ",")
            return s.hasSuffix(",0") ? String(s.dropLast(2)) : s
        }
        if bytes < 1024 { return "\(bytes) o" }
        if bytes < 1024 * 1024 { return "\(fr(Double(bytes) / 1024)) Ko" }
        return "\(fr(Double(bytes) / (1024 * 1024))) Mo"
    }

    /// Chaque mot cherché doit se trouver quelque part dans le texte.
    public static func matches(_ query: String, _ fields: [String]) -> Bool {
        let text = fields.joined(separator: " ")
        return query.split(whereSeparator: \.isWhitespace).allSatisfy { text.localizedStandardContains($0) }
    }

    /// Le nom d'équipe d'un dossier « équipe/agents/nom » ; rien pour un agent seul.
    public static func team(_ cwd: String) -> String? {
        let parts = cwd.replacingOccurrences(of: "\\", with: "/").split(separator: "/")
        guard parts.count >= 3, parts[parts.count - 2].lowercased() == "agents" else { return nil }
        return String(parts[parts.count - 3])
    }

    public static func samePlace(_ a: String, _ b: String) -> Bool {
        func norm(_ p: String) -> String {
            var s = p.replacingOccurrences(of: "\\", with: "/").lowercased()
            while s.hasSuffix("/") { s.removeLast() }
            return s
        }
        return norm(a) == norm(b)
    }

    public static func folderName(_ raw: String) -> String {
        let forbidden = CharacterSet(charactersIn: "<>:\"/\\|?*").union(CharacterSet(charactersIn: Unicode.Scalar(0)...Unicode.Scalar(31)))
        var kept = String.UnicodeScalarView()
        kept.append(contentsOf: raw.trimmingCharacters(in: .whitespacesAndNewlines).unicodeScalars.filter { !forbidden.contains($0) })
        var s = String(kept).split(whereSeparator: \.isWhitespace).joined(separator: "-")
        while s.hasPrefix(".") { s.removeFirst() }
        return String(s.prefix(64))
    }

    /// « Test » → « TEST- » : le préfixe proposé aux sessions d'une équipe.
    public static func teamPrefix(_ name: String) -> String {
        let clean = name.filter { $0.isASCII && ($0.isLetter || $0.isNumber) }.uppercased()
        return clean.isEmpty ? "" : "\(clean.prefix(8))-"
    }

    private static func join(_ base: String, _ parts: String...) -> String {
        let sep = base.contains("\\") ? "\\" : "/"
        var out = base
        while out.hasSuffix("/") || out.hasSuffix("\\") { out.removeLast() }
        for p in parts { out += sep + p }
        return out
    }

    /// Le dossier parent réel : pas de double « Test/Test » quand le sous-dossier porte le nom du projet.
    public static func parentDir(mode: String, atRoot: Bool, atelierRoot: String, chosen: String, subFolder: String, name: String) -> String {
        let base = mode != "team_member" && atRoot ? (atelierRoot.isEmpty ? chosen : atelierRoot) : chosen
        let sub = folderName(subFolder)
        let project = folderName(name)
        if base.isEmpty { return "" }
        if sub.isEmpty || mode == "team_member" { return base }
        if !project.isEmpty, sub.lowercased() == project.lowercased() { return base }
        return join(base, sub)
    }

    public static func targetPath(parent: String, name: String, mode: String) -> String {
        guard !parent.isEmpty else { return "" }
        let folder = folderName(name).isEmpty ? "<nom>" : folderName(name)
        return mode == "team_member" ? join(parent, "agents", folder) : join(parent, folder)
    }

    public static let efforts = ["none", "minimal", "low", "medium", "high", "xhigh", "max"]
    public static func effortRank(_ e: String?) -> Int { efforts.firstIndex(of: e ?? "none") ?? efforts.count }
    public static func effortLabel(_ e: String?) -> String {
        guard let e, e != "none" else { return "—" }
        return e == "xhigh" ? "XHigh" : e.prefix(1).uppercased() + e.dropFirst()
    }

    /// Un long document coupé en morceaux aux lignes vides (jamais au milieu d'un bloc de code) : l'écran n'affiche que ce qu'on voit.
    public static func chunks(_ text: String, size: Int = 30) -> [String] {
        var out: [String] = []
        var current: [Substring] = []
        var fenced = false
        for line in text.split(separator: "\n", omittingEmptySubsequences: false) {
            if line.drop(while: { $0 == " " }).hasPrefix("```") { fenced.toggle() }
            current.append(line)
            let blank = line.allSatisfy(\.isWhitespace)
            // Un document sans ligne vide se coupe quand même, pour ne pas faire un seul texte géant.
            if (!fenced && blank && current.count >= size) || current.count >= size * 4 {
                out.append(current.joined(separator: "\n"))
                current = []
            }
        }
        if !current.isEmpty { out.append(current.joined(separator: "\n")) }
        return out
    }
}

// ── les appels ──

private struct AtelierRefusal: Decodable { var error: String }

extension HudClient {
    /// Comme `get` et `send`, mais un refus qui porte son compte rendu (400, 403) est lu au lieu d'être jeté,
    /// et une route que le service en marche ne connaît pas encore est dite en clair.
    private func atelier<T: Decodable>(_ path: String, method: String = "GET", query: [String: String] = [:], body: Data? = nil, refusals: Bool = false) async throws -> T {
        var r = request(path, method: method, body: body)
        if !query.isEmpty {
            // « + » compris : sans cela le service le lit comme une espace.
            let allowed = CharacterSet.urlQueryAllowed.subtracting(CharacterSet(charactersIn: "+&=?#"))
            var c = URLComponents(url: r.url!, resolvingAgainstBaseURL: false)!
            c.percentEncodedQuery = query.map { "\($0.key)=\($0.value.addingPercentEncoding(withAllowedCharacters: allowed) ?? "")" }.joined(separator: "&")
            r.url = c.url
        }
        r.timeoutInterval = 120
        let (data, response) = try await URLSession.shared.data(for: r)
        guard let http = response as? HTTPURLResponse else { throw HudError("Réponse réseau inattendue.") }
        let status = http.statusCode
        if status == 200 { return try JSONDecoder().decode(T.self, from: data) }
        if status == 404 { throw HudError("Le service en marche ne connaît pas encore cette fonction. Elle viendra à la prochaine relance de HUD.", status: 404) }
        if refusals, status == 400 || status == 403, let reply = try? JSONDecoder().decode(T.self, from: data) { return reply }
        throw HudError((try? JSONDecoder().decode(AtelierRefusal.self, from: data))?.error ?? "HUD a répondu \(status).", status: status)
    }

    public func atelierOverview() async throws -> AtelierOverview { try await atelier("api/harnais") }

    public func atelierRepetitions(cwd: String?, days: Int) async throws -> AtelierRepetitions {
        var q = ["days": String(days)]
        q["cwd"] = cwd
        return try await atelier("api/harnais/repetitions", query: q)
    }

    public func atelierRun(_ tool: String, cwd: String? = nil, query: String? = nil, apply: Bool = false) async throws -> AtelierRun {
        struct Body: Encodable { var tool: String; var cwd: String?; var query: String?; var apply: Bool }
        let body = try JSONEncoder().encode(Body(tool: tool, cwd: cwd, query: query, apply: apply))
        return try await atelier("api/harnais/run", method: "POST", body: body, refusals: true)
    }

    public func atelierUpdateTools(cwd: String, enabled: [String]) async throws -> AtelierToolsUpdate {
        struct Body: Encodable { var cwd: String; var enabledToolTypes: [String] }
        let body = try JSONEncoder().encode(Body(cwd: cwd, enabledToolTypes: enabled))
        return try await atelier("api/harnais/agent/tools", method: "PUT", body: body, refusals: true)
    }

    public func atelierDoc(path: String) async throws -> AtelierDoc { try await atelier("api/harnais/doc", query: ["path": path], refusals: true) }

    public func atelierMemory(cwd: String) async throws -> AtelierMemory { try await atelier("api/harnais/agent-memory", query: ["cwd": cwd], refusals: true) }

    public func atelierCreate(_ request: AtelierCreateRequest) async throws -> AtelierCreateResult {
        try await atelier("api/harnais/agents", method: "POST", body: try JSONEncoder().encode(request), refusals: true)
    }

    public func atelierSetup() async throws -> AtelierSetup { try await atelier("api/bootstrap") }

    /// Ouvre une session dans un dossier, sous un nom choisi.
    public func atelierSession(provider: String, cwd: String, title: String) async throws -> Session {
        struct Body: Encodable { var provider: String; var cwd: String; var title: String }
        return try await atelier("api/sessions", method: "POST", body: try JSONEncoder().encode(Body(provider: provider, cwd: cwd, title: title)))
    }

    public func atelierBenchmarks() async throws -> AtelierBenchmarks { try await atelier("api/benchmarks") }

    public func atelierRefreshBenchmarks() async throws -> AtelierBenchmarks {
        try await atelier("api/benchmarks/refresh", method: "POST", body: Data("{}".utf8))
    }

    public func atelierSaveBenchmarkKey(_ key: String) async throws -> AtelierBenchmarks {
        try await atelier("api/benchmarks/key", method: "PUT", body: try JSONEncoder().encode(["key": key]))
    }

    public func atelierBenchmarkKey() async throws -> AtelierKeyStatus { try await atelier("api/benchmarks/key") }

    public func atelierRemoveBenchmarkKey() async throws {
        let _: AtelierKeyStatus = try await atelier("api/benchmarks/key", method: "DELETE")
    }

    public func atelierTokenStats(period: String = "24h", provider: String = "all") async throws -> AtelierTokenStats {
        try await atelier("api/harnais/token-stats", query: ["period": period, "provider": provider])
    }
}

public struct AtelierTokenBucket: Decodable, Sendable, Hashable {
    @Lax public var freshTokens: Int
    @Lax public var totalTokens: Int
    @Lax public var inputTokens: Int
    @Lax public var outputTokens: Int
    @Lax public var cachedReadTokens: Int
    @Lax public var cachedWriteTokens: Int
    @Lax public var thoughtTokens: Int
    @Lax public var turns: Int
}

public struct AtelierAgentTokenStat: Decodable, Sendable, Hashable, Identifiable {
    @Lax public var key: String
    @Lax public var name: String
    @Lax public var provider: String
    @Lax public var freshTokens: Int
    @Lax public var totalTokens: Int
    @Lax public var inputTokens: Int
    @Lax public var outputTokens: Int
    @Lax public var cachedReadTokens: Int
    @Lax public var cachedWriteTokens: Int
    @Lax public var thoughtTokens: Int
    @Lax public var turns: Int
    public var id: String { key }
}

public struct AtelierTokenStats: Decodable, Sendable, Hashable {
    public struct ByProvider: Decodable, Sendable, Hashable {
        public var claude: AtelierTokenBucket
        public var antigravity: AtelierTokenBucket
    }
    @Lax public var period: String
    @Lax public var provider: String
    public var since: Double
    public var totals: AtelierTokenBucket
    public var byProvider: ByProvider
    @Lax public var agents: [AtelierAgentTokenStat]
}
