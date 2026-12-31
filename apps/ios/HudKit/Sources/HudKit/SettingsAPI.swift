// Les réglages de l'app Mac : comptes et forfaits, import, dépôts, autres postes, agents, contexte.
// Lecture indulgente : le service peut être un peu plus ancien que l'app.
import Foundation

private extension KeyedDecodingContainer {
    /// La valeur si elle est là et lisible, sinon celle par défaut.
    func soft<T: Decodable>(_ key: Key, _ fallback: T) -> T { (try? decodeIfPresent(T.self, forKey: key)) ?? fallback }
}

// ── la machine, ses agents, ses dossiers ──

public struct EngineInfo: Decodable, Sendable, Hashable, Identifiable {
    public var id: String
    public var name: String
    public var available: Bool
    public var reason: String?
}

public struct FolderInfo: Decodable, Sendable, Hashable, Identifiable {
    public var name: String
    public var path: String
    public var git: Bool?
    public var id: String { path }
}

public struct ServiceInfo: Decodable, Sendable {
    public var providers: [EngineInfo]?
    public var projects: [FolderInfo]?
    public var machine: String?
}

// ── les préférences des agents ──

public struct AgentPreferences: Codable, Sendable, Equatable {
    public var outputStyle = "default"
    public var transcriptView = "normal"
    public var branchPrefix = "hud/"
    public var statusBadges = true
    public var dynamicWorkflows = true
    public var promptSuggestions = true
    public var turnSummary = false
    public var autoOpenFiles = false
    public var allowBypassMode = false
    public var autoArchiveDays: Int?

    private enum K: String, CodingKey {
        case outputStyle, transcriptView, branchPrefix, statusBadges, dynamicWorkflows, promptSuggestions, turnSummary, autoOpenFiles, allowBypassMode, autoArchiveDays
    }

    public init() {}

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        outputStyle = c.soft(.outputStyle, "default")
        transcriptView = c.soft(.transcriptView, "normal")
        branchPrefix = c.soft(.branchPrefix, "hud/")
        statusBadges = c.soft(.statusBadges, true)
        dynamicWorkflows = c.soft(.dynamicWorkflows, true)
        promptSuggestions = c.soft(.promptSuggestions, true)
        turnSummary = c.soft(.turnSummary, false)
        autoOpenFiles = c.soft(.autoOpenFiles, false)
        allowBypassMode = c.soft(.allowBypassMode, false)
        autoArchiveDays = try? c.decodeIfPresent(Int.self, forKey: .autoArchiveDays)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: K.self)
        try c.encode(outputStyle, forKey: .outputStyle)
        try c.encode(transcriptView, forKey: .transcriptView)
        try c.encode(branchPrefix, forKey: .branchPrefix)
        try c.encode(statusBadges, forKey: .statusBadges)
        try c.encode(dynamicWorkflows, forKey: .dynamicWorkflows)
        try c.encode(promptSuggestions, forKey: .promptSuggestions)
        try c.encode(turnSummary, forKey: .turnSummary)
        try c.encode(autoOpenFiles, forKey: .autoOpenFiles)
        try c.encode(allowBypassMode, forKey: .allowBypassMode)
        try c.encode(autoArchiveDays, forKey: .autoArchiveDays) // « null » : jamais
    }
}

// ── la politique de contexte ──

public struct ContextCategoryPolicy: Codable, Sendable, Equatable {
    /// `nil` : le plafond du modèle.
    public var maxContextTokens: Int?
    public var autoCompact: Bool
    /// `nil` : pas d'auto-compactage après inactivité.
    public var idleCompactMinutes: Int?

    private enum K: String, CodingKey { case maxContextTokens, autoCompact, idleCompactMinutes }

    public init(maxContextTokens: Int?, autoCompact: Bool, idleCompactMinutes: Int?) {
        self.maxContextTokens = maxContextTokens
        self.autoCompact = autoCompact
        self.idleCompactMinutes = idleCompactMinutes
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        maxContextTokens = try c.decodeIfPresent(Int.self, forKey: .maxContextTokens)
        autoCompact = c.soft(.autoCompact, true)
        idleCompactMinutes = try c.decodeIfPresent(Int.self, forKey: .idleCompactMinutes)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: K.self)
        try c.encode(maxContextTokens, forKey: .maxContextTokens)
        try c.encode(autoCompact, forKey: .autoCompact)
        try c.encode(idleCompactMinutes, forKey: .idleCompactMinutes)
    }
}

/// La surcharge d'un agent. Pour les deux nombres : absent = hériter, `.some(nil)` = « null » (natif, ou coupé).
public struct ContextOverride: Codable, Sendable, Equatable {
    public var profileClass: String?
    public var maxContextTokens: Int??
    public var autoCompact: Bool?
    public var idleCompactMinutes: Int??

    private enum K: String, CodingKey { case profileClass, maxContextTokens, autoCompact, idleCompactMinutes }

    public init() {}

    public var isEmpty: Bool { profileClass == nil && maxContextTokens == nil && autoCompact == nil && idleCompactMinutes == nil }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        profileClass = try c.decodeIfPresent(String.self, forKey: .profileClass)
        autoCompact = try c.decodeIfPresent(Bool.self, forKey: .autoCompact)
        if c.contains(.maxContextTokens) { maxContextTokens = .some(try c.decode(Int?.self, forKey: .maxContextTokens)) }
        if c.contains(.idleCompactMinutes) { idleCompactMinutes = .some(try c.decode(Int?.self, forKey: .idleCompactMinutes)) }
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: K.self)
        try c.encodeIfPresent(profileClass, forKey: .profileClass)
        try c.encodeIfPresent(autoCompact, forKey: .autoCompact)
        if let value = maxContextTokens { try c.encode(value, forKey: .maxContextTokens) }
        if let value = idleCompactMinutes { try c.encode(value, forKey: .idleCompactMinutes) }
    }
}

public struct ContextPolicy: Codable, Sendable, Equatable {
    /// « conseiller », « executant », « autre ».
    public var categories: [String: ContextCategoryPolicy]
    public var agents: [String: ContextOverride]
}

public struct ContextAgent: Decodable, Sendable, Identifiable {
    public var name: String
    public var path: String
    public var key: String
    public var detectedClass: String
    public var profileClass: String
    public var maxContextTokens: Int?
    public var autoCompact: Bool
    public var idleCompactMinutes: Int?
    public var override: ContextOverride?
    public var id: String { key + "\n" + path }
}

public struct ContextPolicyState: Decodable, Sendable {
    public var policy: ContextPolicy
    public var agents: [ContextAgent]
}

// ── les forfaits ──

public struct PlanUsage: Decodable, Sendable {
    public var available: Bool
    public var reason: String?
    public var plan: String?
    public var limits: [UsageLimit]
    public var checkedAt: Double?
    public var providers: [String: PlanUsage]?
    public struct Blocked: Decodable, Sendable, Equatable { public var jusqua: Double? }
    /** La limite a refusé un agent de ce compte. */
    public var bloque: Blocked?

    private enum K: String, CodingKey { case available, reason, plan, limits, checkedAt, providers, bloque }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: K.self)
        available = c.soft(.available, false)
        reason = try? c.decodeIfPresent(String.self, forKey: .reason)
        plan = try? c.decodeIfPresent(String.self, forKey: .plan)
        limits = c.soft(.limits, [])
        checkedAt = try? c.decodeIfPresent(Double.self, forKey: .checkedAt)
        providers = try? c.decodeIfPresent([String: PlanUsage].self, forKey: .providers)
        bloque = try? c.decodeIfPresent(Blocked.self, forKey: .bloque)
    }

    public func quotaWarning(now: Date = Date()) -> String? { limits.quotaWarning(now: now) }
}

extension Array where Element == UsageLimit {
    /// La phrase d'alerte : la limite atteinte, ou celle de la semaine qui le sera avant sa remise à zéro.
    public func quotaWarning(now: Date = Date()) -> String? {
        let limits = self
        if let full = limits.first(where: { $0.used >= 100 }) { return "Limite « \(full.quotaName) » atteinte." }
        for limit in limits {
            guard let out = limit.quotaRunsOut(now: now), let reset = limit.resetsAt else { continue }
            let hour = Calendar.current.component(.hour, from: out)
            let part = hour < 12 ? "matin" : hour < 18 ? "après-midi" : "soir"
            let today = Calendar.current.isDate(out, inSameDayAs: now)
            let when = today ? (hour < 12 ? "ce matin" : hour < 18 ? "cet après-midi" : "ce soir") : "\(UsageLimit.french(out, .dateTime.weekday(.wide))) \(part)"
            let back = UsageLimit.french(Date(timeIntervalSince1970: reset / 1000), .dateTime.weekday(.wide))
            return "Attention : à ce rythme, la limite « \(limit.quotaName) » sera atteinte \(when), avant sa remise à zéro de \(back)."
        }
        return nil
    }
}

extension UsageLimit {
    fileprivate static func french(_ date: Date, _ style: Date.FormatStyle) -> String { date.formatted(style.locale(Locale(identifier: "fr_FR"))) }

    public var quotaName: String { window == "week" && !name.localizedCaseInsensitiveContains("semaine") ? "\(name) · Semaine" : name }

    public func quotaReset(now: Date = Date()) -> String? {
        guard let resetsAt else { return nil }
        let at = Date(timeIntervalSince1970: resetsAt / 1000)
        let calendar = Calendar.current
        let days = calendar.dateComponents([.day], from: calendar.startOfDay(for: now), to: calendar.startOfDay(for: at)).day ?? 0
        let time = Self.french(at, .dateTime.hour().minute())
        if days <= 0 { return "Remise à zéro à \(time)" }
        if days == 1 { return "Remise à zéro demain à \(time)" }
        if days < 7 { return "Remise à zéro \(Self.french(at, .dateTime.weekday(.wide))) à \(time)" }
        return "Remise à zéro le \(Self.french(at, .dateTime.day().month(.wide)))"
    }

    /// Quand la limite de la semaine sera pleine au rythme actuel, si c'est avant sa remise à zéro.
    public func quotaRunsOut(now: Date = Date()) -> Date? {
        guard window == "week", let resetsAt, used > 0 else { return nil }
        let reset = Date(timeIntervalSince1970: resetsAt / 1000)
        let start = reset.addingTimeInterval(-7 * 86_400)
        let elapsed = now.timeIntervalSince(start)
        guard elapsed >= 86_400, now < reset else { return nil }
        if used >= 100 { return now }
        let out = start.addingTimeInterval(elapsed * 100 / used)
        return out < reset ? out : nil
    }
}

/// La semaine dite en une phrase, et ce qui la justifie.
public struct QuotaVerdict: Equatable, Sendable {
    public var title: String
    public var detail: String

    public init(title: String, detail: String) {
        self.title = title
        self.detail = detail
    }
}

extension UsageLimit {
    /// La durée de la période, en secondes.
    public var span: TimeInterval { window == "session" ? 5 * 3600 : 7 * 86_400 }

    /// La part de la période déjà passée, de 0 à 1.
    public func elapsed(now: Date = Date()) -> Double? {
        guard let resetsAt, window != "other" else { return nil }
        return min(1, max(0, 1 - (resetsAt / 1000 - now.timeIntervalSince1970) / span))
    }
}

extension Array where Element == UsageLimit {
    /// La limite qui mène le rond : la plus remplie, comme sur le Mac.
    public var headline: UsageLimit? { self.max { $0.used < $1.used } }

    /// La limite qui parle pour la semaine : tous modèles confondus, sinon la première.
    public var mainWeek: UsageLimit? {
        let weeks = filter { $0.window == "week" }
        return weeks.first { $0.name.localizedCaseInsensitiveContains("tous les mod") || $0.name.localizedCaseInsensitiveContains("all") } ?? weeks.first
    }

    /// Jamais de prévision sur 5 heures, ni avant qu'un jour de la semaine soit passé.
    public func quotaVerdict(now: Date = Date()) -> QuotaVerdict? {
        if let full = first(where: { $0.used >= 100 }) {
            return QuotaVerdict(title: "Limite « \(full.quotaName) » atteinte.", detail: full.quotaReset(now: now).map { $0 + "." } ?? "")
        }
        for limit in self {
            guard let out = limit.quotaRunsOut(now: now), let reset = limit.resetsAt else { continue }
            let hour = Calendar.current.component(.hour, from: out)
            let part = hour < 12 ? "matin" : hour < 18 ? "après-midi" : "soir"
            let day = Calendar.current.isDate(out, inSameDayAs: now)
                ? (hour < 12 ? "ce matin" : hour < 18 ? "cet après-midi" : "ce soir")
                : "\(UsageLimit.french(out, .dateTime.weekday(.wide))) \(part)"
            let back = UsageLimit.french(Date(timeIntervalSince1970: reset / 1000), .dateTime.weekday(.wide))
            return QuotaVerdict(title: "La semaine sera pleine \(day).", detail: "À ce rythme, la limite « \(limit.quotaName) » sera atteinte avant sa remise à zéro de \(back).")
        }
        guard let week = mainWeek, let passed = week.elapsed(now: now) else { return nil }
        if passed * week.span < 86_400 { return QuotaVerdict(title: "Trop tôt pour prévoir.", detail: "La semaine vient de commencer.") }
        return QuotaVerdict(title: "Tu as de la marge.", detail: "À ce rythme, tu finis la semaine vers \(Int((week.used / passed).rounded())) %.")
    }
}

// ── les comptes ──

public struct AgentAccount: Decodable, Sendable, Identifiable {
    public struct Login: Decodable, Sendable {
        /// « waiting », « done », « failed ».
        public var status: String
        public var url: String?
        public var message: String?
        public var acceptsCode: Bool?
        /// Le code que la page de connexion doit montrer (OpenCode).
        public var code: String?
    }

    public var provider: String
    public var name: String
    public var installed: Bool
    public var connected: Bool?
    public var method: String?
    public var email: String?
    public var organization: String?
    public var version: String?
    public var detail: String?
    public var login: Login?
    public var id: String { provider }
    public var waiting: Bool { login?.status == "waiting" }
}

public struct AccountProfile: Decodable, Sendable, Identifiable {
    public var id: String
    public var provider: String
    public var label: String
    public var agyAccount: String?
    /** Le nom court donné à ce compte. */
    public var nom: String?
    public var discovered: Bool?
    public var email: String?
    /// Le compte principal ne se retire pas.
    public var isMain: Bool { id.hasSuffix("-default") }
}

public struct AccountProfiles: Decodable, Sendable {
    public var active: [String: String?]?
    public var profiles: [AccountProfile]
    public var usages: [String: PlanUsage]?
    public func isActive(_ p: AccountProfile) -> Bool { active?[p.provider] == p.id }
}

// ── les connecteurs et leurs règles ──

public struct PermissionRules: Decodable, Sendable {
    public var allowCount: Int
    public var denyCount: Int
    public var allow: [String]?
    public var deny: [String]?
}

/// Les mêmes connecteurs et plug-ins que le « + » de la saisie, avec en plus les règles d'autorisation.
public struct ExtrasDetail: Decodable, Sendable {
    public var extras: Extras
    public var permissions: PermissionRules?
    private enum K: String, CodingKey { case permissions }
    public init(from decoder: Decoder) throws {
        extras = try Extras(from: decoder)
        permissions = try? decoder.container(keyedBy: K.self).decodeIfPresent(PermissionRules.self, forKey: .permissions)
    }
}

// ── l'accès distant ──

public struct RemoteStatus: Decodable, Sendable {
    public struct Link: Decodable, Sendable, Hashable {
        public var label: String
        public var url: String
    }
    public struct PrivateNetwork: Decodable, Sendable {
        public var installed: Bool
        public var ip: String?
        public var dnsName: String?
    }
    public struct Tunnel: Decodable, Sendable {
        public var installed: Bool
        public var running: Bool
        public var hostname: String?
    }
    public struct Hud: Decodable, Sendable {
        public var host: String
        public var port: Int
        public var exposed: Bool
        public var urls: [Link]?
        public var tailscale: PrivateNetwork?
        public var tunnel: Tunnel?
    }
    public struct Antigravity: Decodable, Sendable {
        public var available: Bool
        public var running: Bool
        public var statusText: String?
        public var instanceName: String?
        public var serverActive: Bool?
    }
    public struct Claude: Decodable, Sendable {
        public var available: Bool
        public var autoEnable: Bool
    }
    public var hud: Hud?
    public var antigravity: Antigravity?
    public var claude: Claude?
}

public struct RemoteHost: Decodable, Sendable, Identifiable {
    public var id: String
    public var name: String
    public var url: String
    public var hasCfAccess: Bool?
}

public struct RemoteHostTest: Decodable, Sendable {
    public var ok: Bool
    public var machine: String?
    public var sessionsCount: Int?
    public var error: String?
}

// ── les dépôts git ──

public struct GitRepo: Decodable, Sendable, Identifiable {
    public struct Remote: Decodable, Sendable, Hashable {
        public var name: String
        public var url: String
    }
    public struct Agent: Decodable, Sendable, Identifiable {
        public var id: String
        public var title: String
        public var provider: String
        public var archived: Bool?
    }
    public var name: String
    public var path: String
    public var branch: String?
    public var dirty: Int?
    public var forge: String
    public var remotes: [Remote]?
    public var agents: [Agent]?
    public var id: String { path }
}

// ── l'import ──

public struct ClaudeImportPreview: Decodable, Sendable {
    public var sections: [String]?
    public var sessions: Int
    public var linked: Int?
    public var cliSessions: Int?
}

public struct ImportOutcome: Decodable, Sendable {
    public struct Skipped: Decodable, Sendable {
        public var title: String
        public var reason: String
    }
    public var sections: Int?
    public var created: Int
    public var updated: Int
    public var linked: Int?
    public var skipped: [Skipped]?
}

public struct AntigravityItem: Decodable, Sendable, Identifiable {
    public struct Target: Decodable, Sendable, Identifiable, Hashable {
        public var id: String
        public var title: String
        public var provider: String
        public var alreadyLinked: Bool?
    }
    public var id: String
    public var title: String
    public var preview: String?
    public var cwd: String
    public var updatedAt: Double?
    public var stepCount: Int?
    /// « app » ou « cli ».
    public var source: String?
    public var imported: Bool?
    public var linkedTo: Target?
    public var matches: [Target]?
}

public struct AntigravityList: Decodable, Sendable {
    public var available: Bool?
    public var conversations: [AntigravityItem]?
}

// ── les appels ──

extension HudClient {
    private func read<T: Decodable>(_ data: Data) throws -> T { try JSONDecoder().decode(T.self, from: data) }
    private func post<T: Decodable>(_ path: String) async throws -> T { try read(try await send(path, json: [String: String]())) }
    private func remove(_ path: String) async throws { _ = try await data(request(path, method: "DELETE")) }

    public func serviceInfo() async throws -> ServiceInfo { try await get("api/bootstrap") }

    public func agentPreferences() async throws -> AgentPreferences { try await get("api/agent-prefs") }
    public func saveAgentPreferences(_ p: AgentPreferences) async throws -> AgentPreferences {
        try read(try await send("api/agent-prefs", method: "PUT", json: p))
    }

    public func contextPolicy() async throws -> ContextPolicyState { try await get("api/context-policy") }
    public func saveContextPolicy(_ p: ContextPolicy) async throws { try await send("api/context-policy", method: "PUT", json: p) }

    // Les comptes et les forfaits.
    public func planUsage(fresh: Bool = false) async throws -> PlanUsage { try await get("api/usage", fresh ? ["fresh": "1"] : [:]) }
    /** La consommation du compte sur lequel tourne cette session. */
    public func planUsage(session: String) async throws -> PlanUsage { try await get("api/usage", ["session": session]) }
    public func accounts(fresh: Bool = false) async throws -> [AgentAccount] {
        struct R: Decodable { var accounts: [AgentAccount] }
        let r: R = try await get("api/accounts", fresh ? ["fresh": "1"] : [:])
        return r.accounts
    }
    /// « login », « cancel » ou « logout ».
    public func accountAction(_ provider: String, _ action: String) async throws -> AgentAccount { try await post("api/accounts/\(provider)/\(action)") }
    public func accountCode(_ provider: String, code: String) async throws -> AgentAccount {
        try read(try await send("api/accounts/\(provider)/code", json: ["code": code]))
    }

    public func accountProfiles() async throws -> AccountProfiles { try await get("api/account-profiles") }
    public func addAccountProfile(provider: String, label: String, agyAccount: String?) async throws {
        struct Body: Encodable { var provider: String; var label: String; var agyAccount: String? }
        try await send("api/account-profiles", json: Body(provider: provider, label: label, agyAccount: agyAccount))
    }
    public func profileAccount(_ id: String, fresh: Bool = false) async throws -> AgentAccount {
        try await get("api/account-profiles/\(id)/account", fresh ? ["fresh": "1"] : [:])
    }
    /// « login » ou « cancel ».
    public func profileAction(_ id: String, _ action: String) async throws -> AgentAccount { try await post("api/account-profiles/\(id)/\(action)") }
    public func profileCode(_ id: String, code: String) async throws -> AgentAccount {
        try read(try await send("api/account-profiles/\(id)/code", json: ["code": code]))
    }
    public func activateProfile(_ id: String) async throws { try await send("api/account-profiles/\(id)/activate", json: [String: String]()) }
    public func refreshProfileUsage(_ id: String) async throws { try await send("api/account-profiles/\(id)/usage", json: [String: String]()) }
    public func removeAccountProfile(_ id: String) async throws { try await remove("api/account-profiles/\(id)") }

    public func extrasDetail(cwd: String?) async throws -> ExtrasDetail { try await get("api/extras", cwd.map { ["cwd": $0] } ?? [:]) }

    // Les sections : renommer, déplacer, supprimer.
    public func renameSection(_ id: String, name: String) async throws { try await send("api/sections/\(id)", method: "PATCH", json: ["name": name]) }
    public func moveSection(_ id: String, position: Double) async throws { try await send("api/sections/\(id)", method: "PATCH", json: ["position": position]) }
    public func removeSection(_ id: String) async throws { try await remove("api/sections/\(id)") }
    public func listSections() async throws -> [ListSection] {
        struct R: Decodable { var sections: [ListSection] }
        let r: R = try await get("api/sections")
        return r.sections
    }

    // L'import.
    public func claudeImportPreview(includeCli: Bool) async throws -> ClaudeImportPreview {
        try read(try await send("api/import/claude-app", json: ["look": true, "includeCli": includeCli]))
    }
    public func importClaude(includeCli: Bool) async throws -> ImportOutcome {
        try read(try await send("api/import/claude-app", json: ["includeCli": includeCli]))
    }
    public func antigravityConversations() async throws -> AntigravityList { try await get("api/import/antigravity") }
    public func importAntigravity(ids: [String], mergeInto: [String: String]) async throws -> ImportOutcome {
        struct Body: Encodable { var ids: [String]; var mergeInto: [String: String] }
        return try read(try await send("api/import/antigravity", json: Body(ids: ids, mergeInto: mergeInto)))
    }

    // L'accès distant et les autres postes.
    public func remoteStatus() async throws -> RemoteStatus { try await get("api/remote") }
    /// « start » ou « stop » ; le nom ne compte qu'au démarrage.
    public func antigravityRemote(_ action: String, name: String?) async throws -> (state: RemoteStatus, output: String) {
        struct Body: Encodable { var action: String; var name: String? }
        struct R: Decodable { var state: RemoteStatus; var output: String? }
        let r: R = try read(try await send("api/remote/antigravity", json: Body(action: action, name: name)))
        return (r.state, r.output ?? "")
    }
    public func claudeRemote(autoEnable: Bool) async throws -> RemoteStatus {
        struct R: Decodable { var state: RemoteStatus }
        let r: R = try read(try await send("api/remote/claude", json: ["autoEnable": autoEnable]))
        return r.state
    }
    public func remoteHosts() async throws -> [RemoteHost] {
        struct R: Decodable { var hosts: [RemoteHost] }
        let r: R = try await get("api/hosts")
        return r.hosts
    }
    public func addRemoteHost(name: String, url: String, token: String, accessId: String?, accessSecret: String?) async throws {
        struct Body: Encodable { var name: String; var url: String; var token: String; var cfClientId: String?; var cfClientSecret: String? }
        try await send("api/hosts", json: Body(name: name, url: url, token: token, cfClientId: accessId, cfClientSecret: accessSecret))
    }
    public func testRemoteHost(_ id: String) async throws -> RemoteHostTest { try await post("api/hosts/\(id)/test") }
    public func removeRemoteHost(_ id: String) async throws { try await remove("api/hosts/\(id)") }

    public func gitRepos() async throws -> [GitRepo] {
        struct R: Decodable { var repos: [GitRepo] }
        let r: R = try await get("api/git-repos")
        return r.repos
    }
}
