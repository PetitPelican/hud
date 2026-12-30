// La liste des agents, rangée comme sur l'écran web : qui attend d'abord, les épinglés,
// les sections, puis les groupes. Le pendant de apps/web/src/lib/groups.ts et seen.ts.
import Foundation

public struct Arrangement: Codable, Sendable, Equatable {
    public enum Group: String, Codable, Sendable, CaseIterable { case folder, date, status, none }
    public enum Sort: String, Codable, Sendable, CaseIterable { case name, updated, created, manual }
    public var group: Group = .folder
    public var sort: Sort = .name
    /** Les sessions lancées par une autre session. */
    public var launched = true
    /** L'ordre posé à la main, en glissant les lignes. */
    public var order: [String]?
    /** Les projets (dossiers) dans l'ordre posé à la main ; les nouveaux suivent, par nom. */
    public var folders: [String]?
    /** Où se tient un projet parmi les sections : combien passent devant lui. Absent : après toutes. */
    public var above: [String: Int]?
    public init(group: Group = .folder, sort: Sort = .name, launched: Bool = true) {
        self.group = group
        self.sort = sort
        self.launched = launched
    }

    /// Retient l'ordre posé à la main des sections et des projets mêlés.
    public mutating func place(_ order: [String], sections: [ListSection]) {
        let ranked = sections.sorted { $0.position < $1.position }.map { "section:" + $0.id }
        var names: [String] = []
        var slots = above ?? [:]
        for (i, id) in order.enumerated() where id.hasPrefix("group:") {
            let name = String(id.dropFirst(6))
            names.append(name)
            slots[name] = order[(i + 1)...].first { $0.hasPrefix("section:") }.flatMap { ranked.firstIndex(of: $0) }
        }
        folders = Self.keeping(folders, names)
        above = slots
    }

    /// Le nouvel ordre, sans oublier ceux qu'on ne voyait pas (partis en tête de liste) : chacun reste derrière son voisin d'avant.
    public static func keeping(_ old: [String]?, _ new: [String]) -> [String] {
        var out = new
        var at = 0
        for x in old ?? [] {
            if let i = out.firstIndex(of: x) { at = i + 1 }
            else {
                out.insert(x, at: at)
                at += 1
            }
        }
        return out
    }
}

public struct Row: Identifiable, Sendable, Equatable {
    public var session: Session
    public var label: String
    public var depth: Int
    /** Le titre, quand une autre ligne visible porte le même nom. */
    public var detail: String?
    public var id: String { session.id }
}

public struct Block: Identifiable, Sendable, Equatable {
    public var id: String
    /** Vide : pas d'en-tête. */
    public var title: String
    public var rows: [Row]
}

public enum Listing {
    static func parts(_ path: String) -> [String] { path.split(whereSeparator: { $0 == "/" || $0 == "\\" }).map(String.init) }

    /** Où se range un dossier : son groupe, et le nom de sa ligne. */
    public static func place(_ cwd: String, projects: [Project]) -> (group: String, label: String) {
        let dirs = parts(cwd)
        let parent = dirs.count > 1 ? dirs[dirs.count - 2] : "Sessions"
        let key = dirs.joined(separator: "/").lowercased()
        if let p = projects.first(where: { parts($0.path).joined(separator: "/").lowercased() == key }) {
            if let dot = p.name.range(of: " · ") { return (String(p.name[..<dot.lowerBound]), String(p.name[dot.upperBound...])) }
            return (parent, p.name)
        }
        return (parent, dirs.last ?? cwd)
    }

    /** Le nom d'une ligne : son titre quand il a été choisi (renommé, conversation, rangé ou suivi), sinon son dossier. */
    public static func label(_ s: Session, projects: [Project]) -> String {
        if s.kind == "chat" || s.sectionId != nil || s.outside == true || s.titleFixed == true { return s.title }
        let folder = place(s.worktree?.origin ?? s.cwd, projects: projects).label
        if !s.title.isEmpty, s.title != "Nouvelle session", s.title.caseInsensitiveCompare(folder) == .orderedSame { return s.title }
        return folder
    }

    /** Sous le nom : le titre quand il départage deux lignes, et le dernier mot de l'agent. */
    public static func detail(_ row: Row) -> String? {
        let all = [row.detail, said(row.session)].compactMap { $0 }
        return all.isEmpty ? nil : all.joined(separator: " · ")
    }

    /** La première ligne utile du dernier message, sans sa mise en forme. */
    public static func said(_ session: Session) -> String? {
        let line = (session.preview ?? "").components(separatedBy: .newlines)
            .map { $0.trimmingCharacters(in: CharacterSet(charactersIn: " \t#>-*|")) }.first { !$0.isEmpty }?
            .replacing("**", with: "").replacing("`", with: "")
        return line?.isEmpty == false ? line : nil
    }

    static func before(_ a: String, _ b: String) -> Bool {
        a.compare(b, options: [.caseInsensitive, .diacriticInsensitive, .numeric], locale: Locale(identifier: "fr_FR")) == .orderedAscending
    }

    static func sorted(_ rows: [Row], _ a: Arrangement) -> [Row] {
        let rank = Dictionary((a.order ?? []).enumerated().map { ($1, $0) }, uniquingKeysWith: { first, _ in first })
        let sort = a.sort
        return rows.sorted { a, b in
            switch sort {
            case .updated: a.session.updatedAt > b.session.updatedAt
            case .created: (a.session.createdAt ?? 0) > (b.session.createdAt ?? 0)
            case .name: a.label == b.label ? a.session.updatedAt > b.session.updatedAt : before(a.label, b.label)
            // Une ligne jamais glissée (une session neuve) vient après, par son nom.
            case .manual: rank[a.id] ?? .max == rank[b.id] ?? .max ? before(a.label, b.label) : rank[a.id] ?? .max < rank[b.id] ?? .max
            }
        }
    }

    /** Chaque fille sous sa mère, en retrait ; une mère absente du bloc laisse sa fille à la racine. */
    static func nest(_ rows: [Row], _ a: Arrangement) -> [Row] {
        let ids = Set(rows.map(\.id))
        var kids: [String: [Row]] = [:]
        var roots: [Row] = []
        for r in rows {
            if let p = r.session.parentId, p != r.id, ids.contains(p) { kids[p, default: []].append(r) } else { roots.append(r) }
        }
        var out: [Row] = []
        var seen: Set<String> = []
        func walk(_ r: Row, _ depth: Int) {
            guard seen.insert(r.id).inserted else { return } // une boucle de mères ne fait pas tourner la liste
            var row = r
            row.depth = depth
            // Sous sa mère, deux filles du même dossier se distinguent par leur titre.
            if depth > 0 { row.label = r.session.title }
            out.append(row)
            for k in sorted(kids[r.id] ?? [], a) { walk(k, depth + 1) }
        }
        for r in sorted(roots, a) { walk(r, 0) }
        for r in rows where !seen.contains(r.id) { walk(r, 0) }
        return out
    }

    static let dates = ["Aujourd'hui", "Hier", "7 derniers jours", "30 derniers jours", "Plus ancien"]
    static let states = ["T'attend", "En cours", "Erreur", "Au repos"]

    static func dateGroup(_ at: Double, now: Date) -> String {
        let midnight = Calendar.current.startOfDay(for: now).timeIntervalSince1970 * 1000
        let day = 86_400_000.0
        if at >= midnight { return dates[0] }
        if at >= midnight - day { return dates[1] }
        if at >= midnight - 7 * day { return dates[2] }
        if at >= midnight - 30 * day { return dates[3] }
        return dates[4]
    }

    static func statusGroup(_ s: Session) -> String {
        if s.waits { return states[0] }
        if s.busy { return states[1] }
        return s.halted != nil ? states[2] : states[3]
    }

    /** Toute la liste des agents. En tête, ce qui est à suivre : qui demande, qui a fini sans qu'on l'ait lu, qui travaille.
     * Une file en pause y reste aussi : elle ne repartira pas seule.
     * `held` : la session ouverte alors qu'elle n'était pas lue ; elle reste en tête tant qu'on la lit. */
    public static func agents(_ sessions: [Session], sections: [ListSection], projects: [Project], arrangement a: Arrangement, seen: Seen = Seen(), held: String? = nil, now: Date = .now) -> [Block] {
        let live = sessions.filter { $0.kind != "chat" && $0.archived != true && (a.launched || $0.parentId == nil) }
        func row(_ s: Session) -> Row { Row(session: s, label: label(s, projects: projects), depth: 0) }
        var out: [Block] = []
        let waiting = live.filter(\.waits).sorted { $0.updatedAt > $1.updatedAt }.map(row)
        let done = live.filter { !$0.waits && !$0.busy && (seen.unread($0) || $0.id == held) }.sorted { $0.updatedAt > $1.updatedAt }.map(row)
        // Par nom : la date d'un agent au travail bouge sans cesse, la ligne sauterait sous le doigt.
        let busy = live.filter(\.busy).map(row).sorted { before($0.label, $1.label) }
        let paused = live.filter { s in s.queuePaused == true && !s.waits && !s.busy && !done.contains { $0.session.id == s.id } }.sorted { $0.updatedAt > $1.updatedAt }.map(row)
        let above0 = Set((waiting + done + paused + busy).map(\.session.id))
        let behind = live.filter { $0.inBackground && !above0.contains($0.id) }.map(row).sorted { before($0.label, $1.label) }
        let top = waiting + done + paused + busy + behind
        if !top.isEmpty { out.append(Block(id: "waiting", title: "À suivre", rows: top)) }
        let above = Set(top.map(\.id))
        let rest = live.filter { !above.contains($0.id) }
        let pinned = rest.filter { $0.pinned == true }.map(row)
        if !pinned.isEmpty { out.append(Block(id: "pinned", title: "Épinglés", rows: sorted(pinned, a))) }
        let loose = rest.filter { $0.pinned != true }
        let known = Set(sections.map(\.id))
        let free = loose.filter { $0.sectionId == nil || !known.contains($0.sectionId!) }
        var groups: [String: [Row]] = [:]
        for s in free {
            let key: String = switch a.group {
            case .folder: place(s.worktree?.origin ?? s.cwd, projects: projects).group
            case .date: dateGroup(s.updatedAt, now: now)
            case .status: statusGroup(s)
            case .none: ""
            }
            groups[key, default: []].append(row(s))
        }
        let order: [String] = switch a.group {
        case .date: dates.filter { groups[$0] != nil }
        case .status: states.filter { groups[$0] != nil }
        default: groups.keys.sorted { x, y in
                let at = { (name: String) in a.group == .folder ? a.folders?.firstIndex(of: name) ?? Int.max : Int.max }
                return at(x) != at(y) ? at(x) < at(y) : before(x, y)
            }
        }
        // Les sections dans l'ordre du service ; un projet remonté à la main s'intercale devant celle qu'il précède.
        let ranked = sections.sorted { $0.position < $1.position }
        let slot = { (name: String) -> Int in min(a.group == .folder ? a.above?[name] ?? ranked.count : ranked.count, ranked.count) }
        let folder = { (name: String) in Block(id: "group:" + name, title: name, rows: nest(groups[name] ?? [], a)) }
        for (i, s) in ranked.enumerated() {
            out += order.filter { slot($0) == i }.map(folder)
            let rows = loose.filter { $0.sectionId == s.id }.map(row)
            if !rows.isEmpty { out.append(Block(id: "section:" + s.id, title: s.name, rows: nest(rows, a))) }
        }
        out += order.filter { slot($0) == ranked.count }.map(folder)
        // Le même nom deux fois : le titre les départage.
        let names = Dictionary(grouping: out.flatMap(\.rows), by: \.label)
        for b in out.indices {
            for r in out[b].rows.indices {
                let row = out[b].rows[r]
                if names[row.label]!.count > 1, row.session.title != row.label { out[b].rows[r].detail = row.session.title }
            }
        }
        return out
    }

    public static func conversations(_ sessions: [Session]) -> [Session] {
        sessions.filter { $0.kind == "chat" && $0.archived != true }.sorted { $0.updatedAt > $1.updatedAt }
    }
}

/** Le « pas lu » : une session finie pendant qu'on ne la regardait pas. */
public struct Seen: Codable, Sendable, Equatable {
    public enum Mark: String, Codable, Sendable { case busy, idle, new }
    public var marks: [String: Mark] = [:]
    /** Le dernier message connu de chaque session : s'il a changé sans qu'on l'ait vue travailler (app fermée), il est à lire. */
    public var said: [String: String]?
    public init() {}

    public mutating func see(_ sessions: [Session], open: String?) {
        for s in sessions {
            let now: Mark = s.busy || s.waits ? .busy : .idle
            let word = s.preview ?? ""
            let old = said?[s.id]
            said = (said ?? [:]).merging([s.id: word]) { _, new in new }
            if s.compactage == true, let was = marks[s.id] { marks[s.id] = was; continue } // un ménage de HUD : rien de neuf à lire
            guard s.id != open, let was = marks[s.id] else { marks[s.id] = now; continue }
            defer { if marks[s.id] == .new, let read = s.readSeq, read >= s.lastSeq { marks[s.id] = .idle } } // lue ailleurs
            marks[s.id] = switch (was, now) {
            case (.busy, .idle), (.new, .idle): .new
            case (.idle, .idle) where old != nil && old != word: .new
            default: now
            }
        }
    }

    public func unread(_ s: Session) -> Bool { s.resting && marks[s.id] == .new }
}

// ── glisser une ligne ──

/** La liste telle qu'elle est à l'écran : les en-têtes et les lignes, à la suite. */
public enum Line: Identifiable, Sendable, Equatable {
    case header(Block)
    case row(block: String, Row)
    public var id: String {
        switch self {
        case .header(let b): "header:" + b.id
        case .row(_, let r): r.id
        }
    }
    public var block: String {
        switch self {
        case .header(let b): b.id
        case .row(let block, _): block
        }
    }
}

public enum Move: Equatable, Sendable {
    /** La section prend une place entre ses nouvelles voisines. */
    case section(String, after: String?, before: String?)
    /** L'ordre de toutes les lignes ; `section` : celle où la session passe (`""` : aucune), si elle en change. */
    case session(String, order: [String], section: String?)
    /** L'ordre des projets. */
    case folders([String])
    /** Sections et projets mêlés : leur nouvel ordre, et celui qu'on a tiré. */
    case mixed(order: [String], moved: String)
}

extension Listing {
    public static func lines(_ blocks: [Block], folded: Set<String>) -> [Line] {
        blocks.flatMap { b in
            (b.title.isEmpty ? [] : [Line.header(b)]) + (folded.contains(b.id) ? [] : b.rows.map { .row(block: b.id, $0) })
        }
    }

    /** Ce que veut dire un glissement de la ligne `from` vers la place `to` (comptée avant de la retirer). */
    public static func move(_ lines: [Line], blocks: [Block], from: Int, to: Int) -> Move? {
        guard lines.indices.contains(from), to != from, to != from + 1 else { return nil }
        let moved = lines[from]
        var after = lines
        after.remove(at: from)
        let at = min(max(0, to > from ? to - 1 : to), after.count)
        switch moved {
        case .header(let block):
            let movable = blocks.map(\.id).filter { $0.hasPrefix("section:") || $0.hasPrefix("group:") }
            if movable.contains(block.id), movable.contains(where: { $0.hasPrefix("section:") }), movable.contains(where: { $0.hasPrefix("group:") }) {
                guard !after.isEmpty else { return nil }
                let up = to < from
                let over = after[up ? min(at, after.count - 1) : max(at - 1, 0)].block
                var order = movable.filter { $0 != block.id }
                let place: Int
                if let i = order.firstIndex(of: over) { place = up ? i : i + 1 }
                else if up { place = 0 }
                else { return nil }
                order.insert(block.id, at: place)
                return order == movable ? nil : .mixed(order: order, moved: block.id)
            }
            if block.id.hasPrefix("group:") {
                let names = blocks.filter { $0.id.hasPrefix("group:") }.map(\.title)
                guard !after.isEmpty else { return nil }
                // Lâché sur un autre projet, son en-tête ou ses lignes : devant lui en montant, derrière en descendant.
                let up = to < from
                let over = after[up ? min(at, after.count - 1) : max(at - 1, 0)].block
                var order = names.filter { $0 != block.title }
                let place: Int
                if over.hasPrefix("group:"), let i = order.firstIndex(of: String(over.dropFirst(6))) { place = up ? i : i + 1 }
                else if up { place = 0 }
                else { return nil }
                order.insert(block.title, at: place)
                return order == names ? nil : .folders(order)
            }
            guard block.id.hasPrefix("section:") else { return nil }
            let sections = { (part: ArraySlice<Line>) in
                part.compactMap { line -> String? in
                    if case .header(let b) = line, b.id.hasPrefix("section:") { String(b.id.dropFirst(8)) } else { nil }
                }
            }
            return .section(String(block.id.dropFirst(8)), after: sections(after[..<at]).last, before: sections(after[at...]).first)
        case .row(let source, let row):
            // La ligne prend le groupe de celle qui la précède ; en tête de liste, de celle qui la suit.
            let target = at > 0 ? after[at - 1].block : after.first?.block ?? source
            var section: String?
            if target != source {
                if target.hasPrefix("section:") { section = String(target.dropFirst(8)) }
                else if source.hasPrefix("section:"), target.hasPrefix("group:") { section = "" }
                else { return nil } // un dossier ne se choisit pas
            }
            var order = blocks.flatMap(\.rows).map(\.id).filter { $0 != row.id }
            var place = order.count
            if at > 0, case .row(_, let above) = after[at - 1], above.id != row.id, let i = order.firstIndex(of: above.id) { place = i + 1 }
            else if let below = after[at...].lazy.compactMap({ if case .row(_, let r) = $0 { r.id } else { nil } }).first, let i = order.firstIndex(of: below) { place = i }
            order.insert(row.id, at: place)
            return .session(row.id, order: order, section: section)
        }
    }
}
