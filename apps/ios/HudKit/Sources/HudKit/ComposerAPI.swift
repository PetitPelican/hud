// Ce que le « + » de la saisie va chercher : fichiers et dossiers du projet, connecteurs et plug-ins.
import Foundation

public struct Extras: Decodable, Sendable {
    public struct Connector: Decodable, Sendable, Identifiable {
        public var name: String
        public var provider: String
        public var scope: String
        public var transport: String
        public var id: String { provider + scope + name }
    }

    public struct Plugin: Decodable, Sendable, Identifiable {
        public var id: String
        public var name: String
        public var version: String?
        public var provider: String
        public var enabled: Bool
        public var description: String?
    }

    public var connectors: [Connector]
    public var plugins: [Plugin]
}

extension HudClient {
    public func projectFiles(cwd: String, q: String) async throws -> [String] {
        struct R: Decodable { var files: [String] }
        let r: R = try await get("api/files", ["cwd": cwd, "q": q])
        return r.files
    }

    public func projectFolders(cwd: String, q: String) async throws -> [String] {
        struct R: Decodable { var dirs: [String] }
        let r: R = try await get("api/dirs", ["cwd": cwd, "q": q])
        return r.dirs
    }

    public func extras(cwd: String?) async throws -> Extras { try await get("api/extras", cwd.map { ["cwd": $0] } ?? [:]) }

    public func togglePlugin(provider: String, id: String, enabled: Bool, cwd: String?) async throws -> Extras {
        struct Body: Encodable { var provider: String; var id: String; var enabled: Bool; var cwd: String? }
        let data = try await send("api/extras/plugin", json: Body(provider: provider, id: id, enabled: enabled, cwd: cwd))
        return try JSONDecoder().decode(Extras.self, from: data)
    }
}
