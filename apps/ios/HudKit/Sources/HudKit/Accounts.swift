// Le compte Claude où un agent tourne vraiment : le pendant de apps/web/src/lib/comptes.ts.
import Foundation

/// Le compte qui attend l'agent : il y passe à son redémarrage.
public struct AccountNext: Codable, Sendable, Hashable {
    public var id: String
    public var nom: String
}

public struct SeenAccount: Sendable, Equatable {
    public var id: String
    public var name: String
    public var next: String?
    /// Plusieurs comptes Claude : hors d'une conversation, la marque ne sert qu'alors.
    public var several: Bool
}

public struct AccountGauge: Sendable, Equatable {
    public var name: String
    public var used: Int
    public var resetsAt: Double?
}

/// L'avis à 70 % puis 90 % de la limite de 5 h d'un compte.
public struct UsageAlert: Decodable, Sendable, Identifiable, Equatable {
    public struct Agent: Decodable, Sendable, Equatable {
        public var sessionId: String?
        public var titre: String
        public var neufs: Double
    }
    public var cle: String
    public var accountId: String
    public var compte: String
    public var seuil: Int
    public var utilise: Double
    public var resetsAt: Double?
    public var agents: [Agent]
    public var id: String { cle }
}

public enum Accounts {
    /// `nil` : pas un agent Claude, ou un service d'avant qui ne dit pas le compte.
    public static func seen(_ s: Session, among profiles: [AccountProfile]) -> SeenAccount? {
        guard s.provider == "claude", let id = s.accountId, let name = s.account else { return nil }
        return SeenAccount(id: id, name: name, next: s.accountNext?.nom, several: profiles.filter { $0.provider == "claude" }.count > 1)
    }

    /// « Bloqué jusqu'à 15:40 » quand la limite a refusé un agent de ce compte.
    public static func blocked(_ u: PlanUsage?, now: Date = .now, calendar: Calendar = .current) -> String? {
        guard let b = u?.bloque else { return nil }
        guard let until = b.jusqua else { return "Bloqué" }
        let date = Date(timeIntervalSince1970: until / 1000)
        guard date > now else { return nil }
        let format = DateFormatter()
        format.locale = Locale(identifier: "fr_FR")
        format.timeZone = calendar.timeZone
        format.dateFormat = calendar.isDate(date, inSameDayAs: now) ? "HH:mm" : "EEEE HH:mm"
        return "Bloqué jusqu'à " + format.string(from: date)
    }

    /// La session puis la semaine (« tous les modèles » s'il existe, sinon la plus entamée).
    public static func gauges(_ u: PlanUsage?) -> [AccountGauge] {
        guard let u, u.available else { return [] }
        func top(_ window: String) -> [UsageLimit] { u.limits.filter { $0.window == window }.sorted { $0.used > $1.used } }
        let weeks = top("week")
        let week = weeks.first { $0.name.localizedCaseInsensitiveContains("tous les mod") || $0.name.localizedCaseInsensitiveContains("all") } ?? weeks.first
        func gauge(_ l: UsageLimit, _ name: String) -> AccountGauge { AccountGauge(name: name, used: Int(min(100, max(0, l.used)).rounded()), resetsAt: l.resetsAt) }
        return [top("session").first.map { gauge($0, "Session") }, week.map { gauge($0, "Semaine") }].compactMap { $0 }
    }
}

extension HudClient {
    /// `nil` : l'agent suit de nouveau le compte actif.
    public func chooseAccount(_ sessionId: String, _ account: String?) async throws {
        struct Body: Encodable {
            var compte: String?
            func encode(to encoder: Encoder) throws {
                var c = encoder.container(keyedBy: K.self)
                try c.encode(compte, forKey: .compte) // « null » s'écrit : le service l'attend
            }
            enum K: String, CodingKey { case compte }
        }
        try await send("api/sessions/\(sessionId)/compte", json: Body(compte: account))
    }

    public func renameAccountProfile(_ id: String, _ name: String) async throws {
        try await send("api/account-profiles/\(id)/nom", json: ["nom": name])
    }

    public func usageAlerts() async throws -> [UsageAlert] {
        struct R: Decodable { var alertes: [UsageAlert] }
        let r: R = try await get("api/consommation/alertes")
        return r.alertes
    }
}
