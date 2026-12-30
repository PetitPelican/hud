// Parler au service : se connecter avec le jeton une fois, puis ne garder que la connexion de cet appareil.
import CryptoKit
import Foundation
import Security

public struct SealedAlert: Codable, Sendable {
    public var title: String
    public var body: String
    public var sessionId: String
    public var requestId: String?
    public var allow: String?
    public var reject: String?
    /** Les réponses possibles d'une question à choix unique : les boutons de l'alerte. */
    public var choices: [String]?

    public static func open(_ sealed: String, key: Data) throws -> SealedAlert {
        guard let data = Data(base64Encoded: sealed) else { throw HudError("alerte illisible") }
        let plain = try AES.GCM.open(AES.GCM.SealedBox(combined: data), using: SymmetricKey(data: key))
        return try JSONDecoder().decode(SealedAlert.self, from: plain)
    }
}

public struct HudError: LocalizedError, Sendable {
    public var errorDescription: String?
    public var status: Int
    public init(_ message: String, status: Int = 0) { errorDescription = message; self.status = status }
}

public struct Picture: Codable, Sendable, Equatable {
    public var mimeType: String
    public var data: String
    public var name: String?
    public init(mimeType: String, data: String, name: String? = nil) { self.mimeType = mimeType; self.data = data; self.name = name }
}

public struct HudClient: Sendable {
    public var base: URL
    public var ticket: String
    /// Le poste distant piloté, relayé par le service ; rien : la machine du service elle-même.
    public var host: String?
    public init(base: URL, ticket: String) { self.base = base; self.ticket = ticket }

    /// L'adresse saisie : « https » d'office ; en clair seulement vers cette machine même (essais au simulateur).
    public static func url(_ typed: String) -> URL? {
        var s = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        while s.hasSuffix("/") { s.removeLast() }
        if !s.contains("://") { s = "https://" + s }
        guard let u = URL(string: s), let host = u.host(), !host.isEmpty else { return nil }
        if u.scheme == "https" { return u }
        return u.scheme == "http" && (host == "127.0.0.1" || host == "localhost") ? u : nil
    }

    public static func connect(base: URL, token: String) async throws -> HudClient {
        var r = URLRequest(url: base.appending(path: "api/login"))
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "content-type")
        r.httpBody = try JSONEncoder().encode(["token": token.trimmingCharacters(in: .whitespacesAndNewlines)])
        r.httpShouldHandleCookies = false
        let (_, response) = try await URLSession.shared.data(for: r)
        guard let http = response as? HTTPURLResponse else { throw HudError("Réponse réseau inattendue.") }
        guard http.statusCode == 200,
              let cookie = http.value(forHTTPHeaderField: "set-cookie")?.split(separator: ";").first,
              let value = cookie.split(separator: "=", maxSplits: 1).last?.removingPercentEncoding
        else { throw HudError(http.statusCode == 401 ? "Jeton refusé." : "HUD ne répond pas (\(http.statusCode)).", status: http.statusCode) }
        return HudClient(base: base, ticket: value)
    }

    /// La route vue depuis le poste piloté. Les postes, la connexion et les alertes restent sur le service.
    public func route(_ path: String) -> String {
        guard let host else { return path }
        if path == "ws" { return "ws/host/" + host }
        let local = ["api/hosts", "api/login", "api/logout", "api/push", "api/health"]
        guard path.hasPrefix("api/"), !local.contains(where: { path == $0 || path.hasPrefix($0 + "/") }) else { return path }
        return "api/host/" + host + "/" + path.dropFirst(4)
    }

    /// L'adresse à jeton d'un aperçu, relayée elle aussi.
    public func previewURL(_ raw: String) -> URL? {
        var raw = raw
        if let host, raw.hasPrefix("/preview/") { raw = "/host-preview/" + host + "/" + raw.dropFirst(9) }
        return URL(string: raw, relativeTo: base)?.absoluteURL
    }

    public func request(_ path: String, method: String = "GET", body: Data? = nil) -> URLRequest {
        var r = URLRequest(url: base.appending(path: route(path)))
        r.httpMethod = method
        r.httpBody = body
        r.httpShouldHandleCookies = false
        r.setValue("Bearer " + ticket, forHTTPHeaderField: "authorization")
        if body != nil { r.setValue("application/json", forHTTPHeaderField: "content-type") }
        return r
    }

    /// Le fil en direct.
    public func socket() -> URLSessionWebSocketTask {
        var r = request("ws")
        var c = URLComponents(url: r.url!, resolvingAgainstBaseURL: false)!
        c.scheme = c.scheme == "http" ? "ws" : "wss"
        r.url = c.url
        let task = URLSession.shared.webSocketTask(with: r)
        task.maximumMessageSize = 32 * 1024 * 1024
        return task
    }

    @discardableResult
    public func send(_ path: String, method: String = "POST", json: some Encodable & Sendable) async throws -> Data {
        try await data(request(path, method: method, body: try JSONEncoder().encode(json)))
    }

    public func data(_ r: URLRequest) async throws -> Data {
        let (data, response) = try await URLSession.shared.data(for: r)
        guard let http = response as? HTTPURLResponse else { throw HudError("Réponse réseau inattendue.") }
        let status = http.statusCode
        guard status == 200 else {
            struct E: Decodable { var error: String }
            throw HudError((try? JSONDecoder().decode(E.self, from: data))?.error ?? "HUD a répondu \(status).", status: status)
        }
        return data
    }

    public func sessions() async throws -> [Session] {
        try JSONDecoder().decode([Session].self, from: await data(request("api/sessions")))
    }

    public func prompt(_ sessionId: String, text: String, images: [Picture] = []) async throws {
        struct Body: Encodable { var text: String; var images: [Picture]; var clientId: String }
        try await send("api/sessions/\(sessionId)/prompt", json: Body(text: text, images: images, clientId: UUID().uuidString))
    }

    public func permission(_ sessionId: String, requestId: String, optionId: String) async throws {
        try await send("api/sessions/\(sessionId)/permission", json: ["requestId": requestId, "optionId": optionId])
    }

    public struct Answer: Codable, Sendable, Equatable {
        public var selected: [String]
        public var other: String?
        public init(selected: [String], other: String? = nil) { self.selected = selected; self.other = other }
    }

    public func get<T: Decodable>(_ path: String, _ query: [String: String] = [:]) async throws -> T {
        var r = request(path)
        if !query.isEmpty { r.url = r.url!.appending(queryItems: query.map { URLQueryItem(name: $0.key, value: $0.value) }) }
        return try JSONDecoder().decode(T.self, from: await data(r))
    }

    public struct Bootstrap: Decodable, Sendable {
        public var projects: [Project]
        public var machine: String?
        public var providers: [SessionWorld.Provider]?
    }

    public func bootstrap() async throws -> Bootstrap { try await get("api/bootstrap") }

    public func pages() async throws -> [PageEntry] {
        struct R: Decodable { var pages: [PageEntry] }
        let r: R = try await get("api/pages")
        return r.pages
    }

    public struct FileContent: Sendable {
        public var kind: String
        public var text: String?
        public var raw: URL
    }

    /// Le contenu d'un fichier écrit par un agent (genre, texte éventuel, adresse isolée).
    public func fileContent(_ sessionId: String, path: String) async throws -> FileContent {
        struct R: Decodable { var kind: String; var text: String?; var raw: String }
        let r: R = try await get("api/sessions/\(sessionId)/file", ["path": path])
        guard let url = previewURL(r.raw) else { throw HudError("Pas d'aperçu pour ce fichier.") }
        return FileContent(kind: r.kind, text: r.text, raw: url)
    }

    /// L'adresse à jeton d'un fichier écrit par un agent, pour l'afficher isolé.
    public func preview(_ sessionId: String, path: String) async throws -> URL {
        try await fileContent(sessionId, path: path).raw
    }

    public func search(_ q: String) async throws -> [SearchHit] {
        struct R: Decodable { var hits: [SearchHit] }
        let r: R = try await get("api/search", ["q": q])
        return r.hits
    }

    public func usage(fresh: Bool = false) async throws -> Usage { try await get("api/usage", fresh ? ["fresh": "1"] : [:]) }
    public func usage(session: String) async throws -> Usage { try await get("api/usage", ["session": session]) }

    public func create(provider: String, cwd: String?, kind: String = "code", isolate: Bool = false, model: String? = nil, mode: String? = nil) async throws -> Session {
        struct Body: Encodable { var provider: String; var cwd: String?; var kind: String; var isolate: Bool; var model: String?; var mode: String? }
        let data = try await send("api/sessions", json: Body(provider: provider, cwd: cwd, kind: kind, isolate: isolate, model: model, mode: mode))
        return try JSONDecoder().decode(Session.self, from: data)
    }

    /// Renommer, épingler, ranger, archiver : un champ à la fois.
    public func patch(_ sessionId: String, _ field: String, _ value: JSONField) async throws {
        try await send("api/sessions/\(sessionId)", method: "PATCH", json: [field: value])
    }

    public func delete(_ sessionId: String) async throws {
        _ = try await data(request("api/sessions/\(sessionId)", method: "DELETE"))
    }

    public struct QuotaResumeResult: Decodable, Sendable {
        public var resumed: [String]
        public var skipped: [String]
    }

    /// Relance tous les agents arrêtés par limite de quota (ou ceux indiqués).
    public func resumeQuotaStopped(ids: [String]? = nil) async throws -> QuotaResumeResult {
        struct Body: Encodable { var ids: [String]? }
        let data = try await send("api/sessions/resume-quota", json: Body(ids: ids))
        return try JSONDecoder().decode(QuotaResumeResult.self, from: data)
    }

    /// La version du service qui tourne.
    public func serviceVersion() async throws -> String {
        struct Health: Decodable { var version: String }
        let health: Health = try await get("api/health")
        return health.version
    }
    public func pageShelf() async throws -> PageShelf { try await get("api/page-shelf") }
    public func savePageShelf(_ shelf: PageShelf) async throws { try await send("api/page-shelf", method: "PUT", json: shelf) }

    public func addSection(_ name: String) async throws { try await send("api/sections", json: ["name": name]) }

    public func answer(_ sessionId: String, requestId: String, answers: [Answer]?) async throws {
        struct Body: Encodable {
            var requestId: String
            var answers: [Answer]?
            func encode(to encoder: Encoder) throws {
                var c = encoder.container(keyedBy: K.self)
                try c.encode(requestId, forKey: .requestId)
                try c.encode(answers, forKey: .answers) // « null » : la question est écartée
            }
            enum K: String, CodingKey { case requestId, answers }
        }
        try await send("api/sessions/\(sessionId)/answer", json: Body(requestId: requestId, answers: answers))
    }
}

public enum JSONField: Encodable, Sendable {
    case text(String), flag(Bool), none
    public func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .text(let v): try c.encode(v)
        case .flag(let v): try c.encode(v)
        case .none: try c.encodeNil()
        }
    }
}

/// Le trousseau, partagé entre l'app, le menu Partager et l'extension des alertes (même groupe d'accès).
public enum Vault {
    private static func query(_ name: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "hud", kSecAttrAccount as String: name]
    }

    public static func read(_ name: String) -> Data? {
        var q = query(name)
        q[kSecReturnData as String] = true
        var out: CFTypeRef?
        return SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess ? out as? Data : nil
    }

    public static func write(_ name: String, _ data: Data?) {
        SecItemDelete(query(name) as CFDictionary)
        guard let data else { return }
        var q = query(name)
        q[kSecValueData as String] = data
        // Lisible écran verrouillé : les alertes et leurs réponses en ont besoin.
        q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(q as CFDictionary, nil)
    }

    public static var client: HudClient? {
        guard let u = read("url").flatMap({ URL(string: String(decoding: $0, as: UTF8.self)) }), let t = read("ticket") else { return nil }
        return HudClient(base: u, ticket: String(decoding: t, as: UTF8.self))
    }

    public static func keep(_ client: HudClient?) {
        write("url", client.map { Data($0.base.absoluteString.utf8) })
        write("ticket", client.map { Data($0.ticket.utf8) })
    }

    /// La clé qui scelle les alertes : tirée ici, donnée à HUD à l'inscription de l'appareil.
    public static var alertKey: Data {
        if let k = read("alertKey"), k.count == 32 { return k }
        let k = SymmetricKey(size: .bits256).withUnsafeBytes { Data($0) }
        write("alertKey", k)
        return k
    }
}
