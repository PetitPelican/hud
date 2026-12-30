// Ce que le « + » ajoute au message : un fichier ou un dossier du projet, un connecteur, des plug-ins.
// Famille 5 : feuille compacte avec pilules de filtre et recherche collée dessous (Designer, 26/12).
import HudKit
import SwiftUI

enum InsertKind: String, Identifiable, CaseIterable {
    case file, folder, connectors, plugins
    var id: String { rawValue }
    var title: String {
        switch self {
        case .file: "Fichier du projet"
        case .folder: "Dossier"
        case .connectors: "Services branchés"
        case .plugins: "Extensions"
        }
    }
    var pill: String {
        switch self {
        case .file: "Fichiers"
        case .folder: "Dossiers"
        case .connectors: "Services branchés"
        case .plugins: "Extensions"
        }
    }
}

struct InsertSheet: View {
    let kind: InsertKind
    let cwd: String?
    let provider: String
    let insert: (String) -> Void
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var active: InsertKind
    @State private var query = ""
    @State private var paths: [String] = []
    @State private var extras: Extras?
    @State private var loading = true
    @State private var failure: String?

    init(kind: InsertKind, cwd: String?, provider: String, insert: @escaping (String) -> Void) {
        self.kind = kind
        self.cwd = cwd
        self.provider = provider
        self.insert = insert
        _active = State(initialValue: kind)
    }

    var body: some View {
        CompactSheet(title: "Insérer", expandable: true, maxCompactHeight: 445, horizontalPadding: 14) {
            VStack(alignment: .leading, spacing: 10) {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(InsertKind.allCases) { tab in
                            let on = tab == active
                            Button {
                                guard tab != active else { return }
                                active = tab
                                loading = true
                            } label: {
                                Text(tab.pill)
                                    .font(.footnote.weight(on ? .semibold : .medium))
                                    .foregroundStyle(on ? Color.ground : Color.muted)
                                    .padding(.horizontal, 12)
                                    .frame(height: 30)
                                    .background(on ? Color.ink : Color.card, in: .capsule)
                            }
                            .buttonStyle(.plain)
                            .accessibilityAddTraits(on ? .isSelected : [])
                        }
                    }
                }

                HStack(spacing: 8) {
                    Image(systemName: "magnifyingglass")
                        .font(.footnote)
                        .foregroundStyle(Color.muted)
                    TextField("Rechercher…", text: $query)
                        .font(.subheadline)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    if !query.isEmpty {
                        Button { query = "" } label: {
                            Image(systemName: "xmark.circle.fill")
                                .font(.footnote)
                                .foregroundStyle(Color.muted)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 12)
                .frame(height: 36)
                .background(Color.card, in: .rect(cornerRadius: 11))

                VStack(alignment: .leading, spacing: 3) {
                    if let failure {
                        Text(failure).font(.subheadline).foregroundStyle(Color.muted).padding(.vertical, 8)
                    } else if loading {
                        HStack(spacing: 8) {
                            ProgressView().controlSize(.small)
                            Text("Chargement…").font(.subheadline).foregroundStyle(Color.muted)
                        }
                        .padding(.vertical, 8)
                    } else {
                        rows
                    }
                }
            }
        }
        .task(id: "\(active.rawValue)|\(active == .file || active == .folder ? query : "")") { await load() }
    }

    @ViewBuilder private var rows: some View {
        switch active {
        case .file, .folder:
            if paths.isEmpty {
                Text("Rien trouvé.").font(.subheadline).foregroundStyle(Color.muted).padding(.vertical, 8)
            }
            ForEach(paths, id: \.self) { path in
                let name = (path as NSString).lastPathComponent
                let dir = (path as NSString).deletingLastPathComponent
                Button { pick("@\(path)\(active == .folder ? "/" : "") ") } label: {
                    HStack(spacing: 10) {
                        VStack(alignment: .leading, spacing: 1) {
                            Text(name).font(.system(size: 14.5, weight: .medium)).foregroundStyle(Color.ink).lineLimit(1)
                            if !dir.isEmpty {
                                Text(dir).font(.caption).foregroundStyle(Color.muted).lineLimit(1).truncationMode(.head)
                            }
                        }
                        Spacer(minLength: 8)
                        Image(systemName: active == .folder ? "folder" : "doc")
                            .font(.footnote)
                            .foregroundStyle(Color.muted)
                    }
                    .padding(.vertical, 8)
                    .padding(.horizontal, 10)
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
            }
        case .connectors:
            let found = (extras?.connectors ?? []).filter { ($0.provider == "shared" || $0.provider == provider) && matches($0.name) }
            if found.isEmpty {
                Text("Aucun serveur MCP configuré.").font(.subheadline).foregroundStyle(Color.muted).padding(.vertical, 8)
            }
            ForEach(found) { c in
                Button { pick("Utilise le service branché \(c.name) : ") } label: {
                    HStack {
                        Text(c.name).font(.system(size: 14.5, weight: .medium)).foregroundStyle(Color.ink).lineLimit(1)
                        Spacer(minLength: 8)
                        Text(c.scope == "project" ? "projet" : c.transport).font(.caption).foregroundStyle(Color.muted)
                    }
                    .padding(.vertical, 9)
                    .padding(.horizontal, 10)
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
            }
        case .plugins:
            let found = (extras?.plugins ?? []).filter { $0.provider == provider && matches($0.name) }
            if found.isEmpty {
                Text("Aucune extension détectée.").font(.subheadline).foregroundStyle(Color.muted).padding(.vertical, 8)
            }
            ForEach(found) { p in
                Toggle(isOn: Binding(get: { p.enabled }, set: { on in Task { await toggle(p.id, on) } })) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text(p.name).font(.system(size: 14.5, weight: .medium)).foregroundStyle(Color.ink).lineLimit(1)
                        if let d = p.description {
                            Text(d).font(.caption).foregroundStyle(Color.muted).lineLimit(1)
                        }
                    }
                }
                .tint(Color.amber)
                .padding(.vertical, 6)
                .padding(.horizontal, 10)
            }
        }
    }

    private func matches(_ name: String) -> Bool { query.isEmpty || name.localizedCaseInsensitiveContains(query) }

    private func pick(_ snippet: String) {
        insert(snippet)
        dismiss()
    }

    private func load() async {
        guard let client = store.client else { return }
        do {
            switch active {
            case .file, .folder:
                guard let cwd else { loading = false; return }
                if !query.isEmpty { try await Task.sleep(for: .milliseconds(150)) }
                paths = try await active == .file ? client.projectFiles(cwd: cwd, q: query) : client.projectFolders(cwd: cwd, q: query)
            case .connectors, .plugins:
                if extras == nil { extras = try await client.extras(cwd: cwd) }
            }
            failure = nil
        } catch is CancellationError {
            return
        } catch {
            failure = error.localizedDescription
        }
        loading = false
    }

    private func toggle(_ id: String, _ on: Bool) async {
        do { extras = try await store.client?.togglePlugin(provider: provider, id: id, enabled: on, cwd: cwd) }
        catch { store.notice = error.localizedDescription }
    }
}
