// Les fichiers du dossier de la session : l'arbre, la recherche d'un fichier, et ce qu'on fait d'une ligne.
import HudKit
import SwiftUI

struct SessionFilesView: View {
    let sessionId: String
    @Environment(Store.self) private var store
    @State private var children: [String: [SessionEntry]] = [:]
    @State private var opened: Set<String> = []
    @State private var query = ""
    @State private var found: [SessionEntry]?
    @State private var states: [String: String] = [:]
    @State private var recent: [SessionEntry] = []
    @State private var shown: SessionEntry?
    @State private var problem: String?
    @State private var failure: String?

    private struct Line: Identifiable {
        var entry: SessionEntry
        var depth: Int
        var id: String { entry.path }
    }

    private var lines: [Line] {
        func walk(_ dir: String, _ depth: Int) -> [Line] {
            (children[dir] ?? []).flatMap { e -> [Line] in
                [Line(entry: e, depth: depth)] + (e.isDirectory && opened.contains(e.path) ? walk(e.path, depth + 1) : [])
            }
        }
        return walk("", 0)
    }

    var body: some View {
        List { Group {
            if let problem {
                SessionRetry(message: problem) { Task { await refresh() } }.listRowSeparator(.hidden)
            }
            if query.isEmpty {
                if !recent.isEmpty {
                    Section(caption: "Ouverts") {
                        ForEach(recent) { e in row(e, depth: 0, label: e.name, detail: e.path) }
                    }
                }
                Section {
                    if children[""] == nil && problem == nil { Text("Lecture du dossier…").foregroundStyle(Color.muted) }
                    else if children[""]?.isEmpty == true { Text("Aucun fichier trouvé.").foregroundStyle(Color.muted) }
                    ForEach(lines) { line in row(line.entry, depth: line.depth, label: line.entry.name) }
                }
            } else if let found {
                if found.isEmpty { Text("Aucun fichier trouvé.").foregroundStyle(Color.muted) }
                ForEach(found) { e in row(e, depth: 0, label: e.name, detail: e.path) }
            }
            }.unruled()
        }
        .listStyle(.plain)
        .environment(\.defaultMinListRowHeight, 40)
        .ground()
        .navigationTitle("Fichiers")
        .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Filtrer un fichier…")
        .autocorrectionDisabled()
        .textInputAutocapitalization(.never)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu("Actions", systemImage: "ellipsis") {
                    Button("Tout replier") { opened = [] }
                    Button("Actualiser") { Task { await refresh() } }
                }
            }
        }
        .sessionAlert($failure)
        .navigationDestination(item: $shown) { e in
            SessionFileViewer(sessionId: sessionId, path: e.path, siblings: siblings(of: e)).id(e.path)
                // La liste, couverte par un fichier ouvert, ne travaille plus : c'est lui qui prend la demande suivante.
                .task(id: store.fileToOpen[sessionId]) { await openAsked() }
        }
        .task(id: store.fileToOpen[sessionId]) { await openAsked() }
        .refreshable { await refresh() }
        .task { await refresh() }
        .task(id: query) { await search() }
    }

    private func row(_ e: SessionEntry, depth: Int, label: String, detail: String? = nil) -> some View {
        Button {
            if e.isDirectory { toggle(e.path) } else { open(e) }
        } label: {
            HStack(spacing: 8) {
                Image(systemName: opened.contains(e.path) ? "chevron.down" : "chevron.right").opacity(e.isDirectory ? 1 : 0)
                    .font(.footnote).foregroundStyle(Color.muted).frame(width: 16)
                VStack(alignment: .leading, spacing: 1) {
                    Text(label).lineLimit(1)
                    if let detail, detail != label { Text(detail).font(.caption).foregroundStyle(Color.muted).lineLimit(1).truncationMode(.head) }
                }
                .foregroundStyle(e.dimmed == true ? Color.muted.opacity(0.7) : Color.ink)
                Spacer(minLength: 4)
                if e.isDirectory {
                    if states.keys.contains(where: { $0.hasPrefix(e.path + "/") }) { Circle().fill(Color.amber).frame(width: 6, height: 6) }
                } else if let state = states[e.path] {
                    Text(state == "A" ? "Nouveau" : "Modifié").font(.footnote).foregroundStyle(state == "A" ? Color.ok : Color.amber)
                }
            }
            .padding(.leading, CGFloat(depth) * 14)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .contextMenu { SessionFileActions(sessionId: sessionId, path: e.path, directory: e.isDirectory, failure: $failure) }
    }

    /// Le fichier touché dans le fil.
    private func openAsked() async {
        guard let asked = store.fileToOpen[sessionId] else { return }
        let path = await locate(asked)
        guard !Task.isCancelled else { return }
        open(SessionEntry(file: path))
        store.fileToOpen[sessionId] = nil
    }

    /// Un nom sans dossier, dans une réponse, se cherche dans le projet.
    private func locate(_ asked: String) async -> String {
        guard !asked.contains("/"), !asked.contains("\\"), let found = try? await store.client?.sessionTree(sessionId, q: asked) else { return asked }
        return found.first { $0.name == asked }?.path ?? asked
    }

    private func siblings(of e: SessionEntry) -> [String] {
        let parent = e.path.split(separator: "/").dropLast().joined(separator: "/")
        return (children[parent] ?? []).filter { !$0.isDirectory && SessionFile.looksLike($0.path) == "image" }.map(\.path)
    }

    private func open(_ e: SessionEntry) {
        recent = Array(([e] + recent.filter { $0.path != e.path }).prefix(5))
        shown = e
    }

    private func toggle(_ path: String) {
        if opened.remove(path) != nil { return }
        opened.insert(path)
        Task { await read(path) }
    }

    private func read(_ dir: String) async {
        guard let client = store.client else { return }
        do {
            children[dir] = try await client.sessionTree(sessionId, path: dir)
            if dir.isEmpty { problem = nil }
        } catch {
            if dir.isEmpty { problem = sessionSay(error) } else { failure = sessionSay(error) }
        }
    }

    private func refresh() async {
        await read("")
        for dir in opened { await read(dir) }
        guard let client = store.client, let git = try? await client.sessionGit(sessionId) else { return }
        var next: [String: String] = [:]
        for file in git.files { next[file.path] = Self.mark(file.status) }
        states = next
    }

    /// « A » pour un fichier neuf, « M » pour le reste.
    private static func mark(_ status: String) -> String {
        if status.contains("?") || status.hasPrefix("A") { return "A" }
        return status == "added" || status == "untracked" ? "A" : "M"
    }

    private func search() async {
        let q = query
        guard !q.isEmpty, let client = store.client else {
            found = nil
            return
        }
        try? await Task.sleep(for: .milliseconds(140))
        if Task.isCancelled { return }
        do {
            let list = try await client.sessionTree(sessionId, q: q)
            if !Task.isCancelled { found = list }
        } catch {
            if !Task.isCancelled { failure = sessionSay(error) }
        }
    }
}

/// Ce qu'on fait d'un fichier ou d'un dossier : le citer, copier son chemin, l'ouvrir sur le Mac.
struct SessionFileActions: View {
    let sessionId: String
    let path: String
    var directory = false
    @Binding var failure: String?
    @Environment(Store.self) private var store

    var body: some View {
        let cwd = store.session(sessionId)?.cwd ?? ""
        Button("Joindre comme contexte") {
            store.drafts[sessionId] = SessionFile.mention(path, after: store.drafts[sessionId] ?? "")
        }
        Menu("Copier") {
            Button("Chemin absolu") { UIPasteboard.general.string = SessionFile.absolute(cwd: cwd, path) }
            Button("Chemin relatif") { UIPasteboard.general.string = path }
            Button(directory ? "Nom du dossier" : "Nom du fichier") { UIPasteboard.general.string = SessionFile.baseName(path) }
        }
        Button("Ouvrir dans VS Code sur le Mac") { onMac { try await $0.sessionOpenInEditor(sessionId, path: path) } }
        Button("Afficher sur le Mac") { onMac { try await $0.sessionReveal(sessionId, path: path) } }
    }

    private func onMac(_ work: @escaping @MainActor (HudClient) async throws -> Void) {
        guard let client = store.client else { return }
        Task {
            do { try await work(client) }
            catch { failure = sessionSay(error) }
        }
    }
}
