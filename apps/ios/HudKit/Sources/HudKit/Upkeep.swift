// Atelier : la sauvegarde vers GitHub et les vérifications du harnais.
import Foundation

public struct BackupReport: Decodable, Sendable {
    public struct File: Decodable, Sendable { public var chemin: String; public var octets: Double }
    public struct Excluded: Decodable, Sendable { public var chemin: String; public var raison: String }
    public struct Unit: Decodable, Sendable, Identifiable {
        public var nom: String
        public var cle: String?
        /// agent, equipe ou compte.
        public var sorte: String
        public var dossier: String
        public var fichiers: [File]
        public var exclus: [Excluded]
        public var octets: Double
        public var exclu_poste: Bool?
        public var id: String { sorte + ":" + dossier }
        public var secrets: Int { exclus.count { $0.raison.hasPrefix("fichier de secrets") || $0.raison.hasPrefix("clé en clair") } }
        public var excluded: Bool { exclu_poste == true }
    }
    public struct Inventory: Decodable, Sendable { public var unites: [Unit] }
    /// ok, absent, ancien ou erreur.
    public var etat: String
    public var inventaire: Inventory?
    public var error: String?
}

public struct BackupState: Decodable, Sendable {
    public struct Blocked: Decodable, Sendable { public var chemin: String; public var liste: String }
    public struct Prepared: Decodable, Sendable { public var bloque: [Blocked]? }
    public struct Result: Decodable, Sendable {
        public var ok: Bool
        public var quand: String
        public var preparation: Prepared?
        public var error: String?
        public var code: String?
    }
    public struct Attempt: Decodable, Sendable { public var quand: String; public var etat: String; public var raison: String? }
    public struct Repository: Decodable, Sendable { public var full_name: String }
    public struct Linked: Decodable, Sendable { public var depot: Repository? }
    public var choix: [String]
    public var preparation: Result?
    public var envoi: Attempt?
    public var relie: Linked?
    public var geste: Attempt?
    /// ouverte, fermee ou impossible : la fenêtre d'envoi, sur le Mac.
    public var fenetre: String

    public struct Banner: Sendable, Equatable {
        public enum Tone: Sendable { case neutral, warning, bad }
        public enum Action: Sendable { case open, send }
        public var tone: Tone
        public var title: String
        public var detail: String
        public var button: String?
        public var action: Action = .open
    }

    static func said(_ reason: String) -> String {
        var s = reason.replacingOccurrences(of: "du dépôt distant", with: "de GitHub").replacingOccurrences(of: "du distant", with: "de GitHub")
            .replacingOccurrences(of: "le dépôt distant", with: "GitHub").replacingOccurrences(of: "le distant", with: "GitHub")
        if s.hasPrefix("distant injoignable") { s = "GitHub est " + s.dropFirst("distant ".count) }
        return s.prefix(1).uppercased() + s.dropFirst() + (s.hasSuffix(".") ? "" : ".")
    }

    static func when(_ stamp: String) -> String {
        guard stamp.count >= 16 else { return stamp }
        let day = stamp.prefix(10), time = stamp.dropFirst(11).prefix(5)
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        if day == f.string(from: .now) { return "aujourd'hui à \(time)" }
        if day == f.string(from: .now.addingTimeInterval(-86_400)) { return "hier à \(time)" }
        return "le \(day.dropFirst(8))/\(day.dropFirst(5).prefix(2)) à \(time)"
    }

    /// Le bandeau : où on en est, et un seul bouton. `chosen` : combien d'agents cochés existent encore.
    public func banner(chosen: Int) -> Banner {
        let title = relie?.depot?.full_name ?? "GitHub"
        if fenetre == "impossible" { return Banner(tone: .neutral, title: title, detail: "L'envoi n'est pas encore possible depuis ce Mac. Tes choix sont gardés.") }
        if fenetre == "ouverte" { return Banner(tone: .neutral, title: relie?.depot == nil ? title : "Envoi en attente de ton accord", detail: "Continue dans la fenêtre ouverte sur le Mac.", button: "Montrer la fenêtre") }
        guard let relie else { return Banner(tone: .neutral, title: "Pas encore de copie", detail: "Relie GitHub une seule fois, dans la fenêtre qui s'ouvre sur le Mac. Rien ne part avant ton accord.", button: "Se connecter à GitHub") }
        if relie.depot == nil { return Banner(tone: .neutral, title: title, detail: "Il reste à choisir le dépôt privé où partira la sauvegarde.", button: "Choisir le dépôt") }

        func refused(_ reason: String?, _ head: String = "Rien n'est parti") -> Banner {
            Banner(tone: .bad, title: head, detail: Self.said(reason ?? "Sans raison dite"), button: "Recommencer", action: .send)
        }
        let p = preparation, sent = envoi
        let gesture = geste.flatMap { $0.etat == "abandonne" || $0.etat == "en-cours" ? nil : $0 }
        if let p, !p.ok, p.quand >= (sent?.quand ?? ""), p.quand >= (gesture?.quand ?? "") {
            if p.code == "tete_distante_requise" { return Banner(tone: .warning, title: title, detail: "Le dernier envoi est resté sans réponse. Le prochain regarde d'abord s'il est arrivé.", button: "Envoyer la sauvegarde", action: .send) }
            if let blocked = p.preparation?.bloque, !blocked.isEmpty {
                let what = blocked.allSatisfy { $0.liste == "secret" } ? "Un secret" : "Un texte qui ne doit pas sortir"
                return refused("\(what) est dans \(blocked.map(\.chemin).joined(separator: ", ")). Retire-le ou décoche l'agent, puis recommence")
            }
            if p.preparation == nil { return refused(p.error, "La préparation a échoué") }
        }
        let last: Attempt? = if let gesture, gesture.quand >= (sent?.quand ?? ""), gesture.quand >= (p?.quand ?? "") { gesture }
        else if let sent, sent.quand >= (p?.quand ?? "") { sent }
        else { nil }
        if let last {
            if last.etat == "refuse" || last.etat == "erreur" { return refused(last.raison) }
            if last.etat == "en_retard" { return Banner(tone: .warning, title: title, detail: Self.said(last.raison ?? "GitHub ne répond pas"), button: "Recommencer", action: .send) }
        }
        let done = [sent, gesture].compactMap(\.self).filter { $0.etat == "ok" || $0.etat == "rien" }.map(\.quand).max()
        let place = "Dans \(title), ton dépôt privé."
        return Banner(tone: .neutral, title: done.map { "Dernier envoi " + Self.when($0) } ?? "Jamais envoyé",
                      detail: chosen > 0 ? place : place + " Choisis au moins un agent.", button: "Envoyer la sauvegarde", action: .send)
    }
}

public struct Checks: Decodable, Sendable {
    public struct Check: Decodable, Sendable, Identifiable {
        public var nom: String
        public var libelle: String
        /// Pas encore livrée par le paquet : elle ne se lance pas.
        public var livree: Bool
        public var id: String { nom }
    }
    public struct Gap: Decodable, Sendable, Hashable {
        public var agent: String
        public var constat: String
        public var geste: String
        public var destinataire: String
    }
    public struct Result: Decodable, Sendable {
        /// bon, mauvais ou pas_mesure.
        public var etat: String
        public var quand: String
        public var ecarts: [Gap]
    }
    public struct Sent: Decodable, Sendable { public var a: String }

    public var etat: String
    public var error: String?
    public var liste: [Check]
    public var resultats: [String: Result]
    public var illisibles: [String: String]
    public var enCours: [String: Double]
    public var envois: [String: [String: Sent]]

    public enum Status: Sendable { case good, bad, review, never }
    public func status(_ check: Check) -> Status {
        if illisibles[check.nom] != nil { return .review }
        guard let r = resultats[check.nom] else { return .never }
        return r.etat == "bon" ? .good : r.etat == "mauvais" ? .bad : .review
    }
    /// Un écart mauvais dont tous les points sont partis à un agent : déjà demandé.
    public func asked(_ check: Check) -> Bool {
        guard let r = resultats[check.nom], r.etat == "mauvais", !r.ecarts.isEmpty else { return false }
        return r.ecarts.indices.allSatisfy { envois[check.nom]?[String($0)] != nil }
    }
    public var lastRun: String? { resultats.values.map(\.quand).max().map { BackupState.when($0) } }
}

extension HudClient {
    public func backupReport(fresh: Bool = false) async throws -> BackupReport { try await get("api/harnais/sauvegarde", fresh ? ["frais": "1"] : [:]) }
    public func backupState() async throws -> BackupState { try await get("api/sauvegarde/etat") }

    public func backupChoose(_ keys: [String]) async throws -> BackupState {
        try JSONDecoder().decode(BackupState.self, from: await send("api/sauvegarde/choix", method: "PUT", json: ["choix": keys]))
    }

    /// Recopie les agents cochés dans le dépôt local : rien ne quitte le Mac ici.
    public func backupPrepare() async throws -> BackupState.Result {
        try JSONDecoder().decode(BackupState.Result.self, from: await send("api/sauvegarde/preparer", json: ["go": true]))
    }

    /// Ouvre la fenêtre d'envoi sur le Mac : c'est elle qui demande l'accord et qui envoie.
    public func backupOpen() async throws { try await send("api/sauvegarde/ouvrir", json: [String: String]()) }

    public func checks() async throws -> Checks { try await get("api/harnais/verifications") }

    public func runCheck(_ name: String) async throws {
        try await send("api/harnais/verifications/\(name)/lancer", json: [String: String]())
    }

    public func sendGap(_ name: String, _ index: Int, when: String) async throws {
        try await send("api/harnais/verifications/\(name)/ecarts/\(index)/envoyer", json: ["quand": when])
    }
}
