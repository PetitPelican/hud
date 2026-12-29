import Foundation

/// Le rangement fait à la main, gardé par le service : le même sur l'iPhone et l'iPad.
public struct PageShelf: Codable, Sendable, Equatable {
    public struct Folder: Codable, Sendable, Equatable, Identifiable {
        public var id: String
        public var name: String
        public init(id: String = UUID().uuidString, name: String) { self.id = id; self.name = name }
    }
    public var folders: [Folder] = []
    /** Page → dossier. */
    public var filed: [String: String] = [:]
    public var opened: [String: Double] = [:]
    public var hidden: [String] = []
    public init() {}

    /** Dans un dossier, ou, sans dossier, de retour chez son agent. */
    public mutating func file(_ keys: [String], in folder: String?) {
        for key in keys { filed[key] = folder }
    }

    public mutating func hide(_ keys: [String], _ hide: Bool) {
        hidden.removeAll { keys.contains($0) }
        if hide { hidden += keys }
    }

    /** Le dossier part, ses pages restent. */
    public mutating func remove(folder id: String) {
        folders.removeAll { $0.id == id }
        filed = filed.filter { $0.value != id }
    }
}

public enum PageSort: String, CaseIterable, Sendable { case modified, opened, name }
public enum PageFilter: String, CaseIterable, Sendable { case all, published, unpublished, hidden }

/// Les pages d'un même agent (et d'un même sous-projet), comme sur le Mac ; ou d'un dossier fait à la main.
public struct PageFolder: Identifiable, Sendable {
    public var label: String
    public var latest: Double
    public var pages: [PageEntry]
    /** Le dossier fait à la main. */
    public var own: String?
    public var id: String { own.map { "dossier:" + $0 } ?? label.lowercased() }

    /// Ce qui désigne une page quelle que soit la conversation qui l'a récrite en dernier : son dossier et son chemin.
    public static func key(_ page: PageEntry, sessions: [Session]) -> String {
        (sessions.first { $0.id == page.sessionId }?.cwd ?? page.sessionId) + "/" + page.path
    }

    private static func title(_ page: PageEntry) -> String { page.title ?? page.name }

    /// Le filtre, puis l'ordre demandé.
    public static func order(_ pages: [PageEntry], sessions: [Session], shelf: PageShelf = .init(), sort: PageSort = .modified, filter: PageFilter = .all) -> [PageEntry] {
        let kept = pages.filter { page in
            let gone = shelf.hidden.contains(key(page, sessions: sessions))
            return switch filter {
            case .all: !gone
            case .published: !gone && page.url != nil
            case .unpublished: !gone && page.url == nil
            case .hidden: gone
            }
        }
        let opened = { (page: PageEntry) in shelf.opened[key(page, sessions: sessions)] ?? 0 }
        return kept.sorted { a, b in
            switch sort {
            case .modified: break
            case .opened: if opened(a) != opened(b) { return opened(a) > opened(b) }
            case .name:
                let order = title(a).localizedStandardCompare(title(b))
                if order != .orderedSame { return order == .orderedAscending }
            }
            return a.updatedAt > b.updatedAt
        }
    }

    /// Les dossiers faits à la main en tête, puis un dossier par agent. Une page rangée quitte celui de son agent.
    public static func group(_ pages: [PageEntry], sessions: [Session], projects: [Project], shelf: PageShelf = .init(), sort: PageSort = .modified, filter: PageFilter = .all) -> [PageFolder] {
        var found: [String: PageFolder] = [:]
        // Un dossier neuf, encore vide, doit se voir.
        if filter == .all {
            for f in shelf.folders { found["dossier:" + f.id] = PageFolder(label: f.name, latest: 0, pages: [], own: f.id) }
        }
        for page in order(pages, sessions: sessions, shelf: shelf, sort: sort, filter: filter) {
            var folder: PageFolder
            if let mine = shelf.filed[key(page, sessions: sessions)], let f = shelf.folders.first(where: { $0.id == mine }) {
                folder = PageFolder(label: f.name, latest: 0, pages: [], own: f.id)
            } else {
                let base = sessions.first { $0.id == page.sessionId }.map { Listing.label($0, projects: projects) } ?? "Autres"
                folder = PageFolder(label: base, latest: 0, pages: [])
            }
            folder = found[folder.id] ?? folder
            folder.pages.append(page)
            folder.latest = max(folder.latest, page.updatedAt)
            found[folder.id] = folder
        }
        let opened = { (f: PageFolder) in f.pages.map { shelf.opened[key($0, sessions: sessions)] ?? 0 }.max() ?? 0 }
        return found.values.sorted { a, b in
            if (a.own == nil) != (b.own == nil) { return a.own != nil }
            switch sort {
            case .modified: break
            case .opened: if opened(a) != opened(b) { return opened(a) > opened(b) }
            case .name: return a.label.localizedStandardCompare(b.label) == .orderedAscending
            }
            return a.latest != b.latest ? a.latest > b.latest : a.label.localizedStandardCompare(b.label) == .orderedAscending
        }
    }
}
