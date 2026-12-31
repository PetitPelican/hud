// Le dépôt d'une session : ce qui est prêt pour un commit, ce qui attend d'être envoyé.
import Foundation

public struct Repo: Decodable, Sendable {
    public struct File: Decodable, Sendable, Identifiable {
        public var path: String
        /// modifié, neuf, supprimé, renommé ou conflit.
        public var etat: String
        public var plus: Int?
        public var moins: Int?
        /// Écrit par l'agent de cette session : coché d'office, sauf s'il a l'air de porter un secret.
        public var agent: Bool
        public var secret: Bool
        public var id: String { path }
        public var ticked: Bool { agent && !secret && etat != "conflit" }
    }

    public struct Commit: Decodable, Sendable, Identifiable {
        public var sha: String
        public var sujet: String
        public var id: String { sha }
    }

    public struct Outgoing: Decodable, Sendable {
        public var base: String?
        public var total: Int
        public var commits: [Commit]
    }

    public struct Remote: Decodable, Sendable {
        public var nom: String
        public var hote: String
        public var adresse: String
    }

    public struct Copy: Decodable, Sendable {
        public var base: String?
        /// L'adresse où proposer la fusion, une fois la branche envoyée.
        public var fusion: String?
    }

    public var repo: Bool
    public var branche: String?
    public var principale: Bool?
    public var head: String?
    public var enCours: String?
    public var identite: Bool?
    public var distant: Remote?
    public var envoi: Outgoing?
    public var retard: Int?
    public var fichiers: [File]?
    /// L'agent est au travail : commit, envoi et récupération attendent.
    public var travail: Bool?
    public var verification: String?
    public var copie: Copy?

    /// Ce qui partirait, tel que l'humain l'a sous les yeux : le service refuse un envoi qui n'y correspond plus.
    public var shown: [String: String?]? {
        guard let distant, let branche, let head, let envoi else { return nil }
        return ["distant": distant.nom, "adresse": distant.adresse, "branche": branche, "head": head, "base": envoi.base]
    }

    /// Pourquoi un commit n'est pas possible ici.
    public var blocked: String? {
        if branche == nil { return "Aucune branche : un commit ne serait rattaché à rien." }
        if let enCours { return "Une opération (\(enCours)) est en cours dans ce dépôt." }
        if identite == false { return "Ce dépôt ne dit pas qui signe : règle user.name et user.email." }
        return nil
    }
}

extension HudClient {
    public func repo(_ id: String) async throws -> Repo { try await get("api/sessions/\(id)/depot") }

    public func repoCommit(_ id: String, message: String, files: [String]) async throws {
        struct Body: Encodable { var message: String; var fichiers: [String] }
        try await send("api/sessions/\(id)/depot/commit", json: Body(message: message, fichiers: files))
    }

    public func repoPush(_ id: String, shown: [String: String?]) async throws {
        try await send("api/sessions/\(id)/depot/pousser", json: shown)
    }

    public func repoFetch(_ id: String) async throws {
        try await send("api/sessions/\(id)/depot/recuperer", json: [String: String]())
    }

    public func repoCheck(_ id: String) async throws {
        try await send("api/sessions/\(id)/depot/verifier", json: [String: String]())
    }
}
