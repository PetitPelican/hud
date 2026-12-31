// La liste des agents : des lignes nues, qui attend en tête, l'ambre pour le dire.
import HudKit
import SwiftUI

struct AgentsView: View {
    @Environment(Store.self) private var store
    @State private var searching = false
    @State private var remote = false
    @State private var naming = false
    @State private var sectionName = ""
    @State private var editing: EditMode = .inactive

    var body: some View {
        @Bindable var store = store
        let blocks = store.blocks
        NavigationStack(path: $store.path) {
            List { Group {
                QuotaResumeBanner().deleteDisabled(true)
                if let waiting = blocks.first(where: { $0.id == "waiting" }) {
                    ListCaption(text: waiting.title).deleteDisabled(true)
                    ForEach(waiting.rows) { SessionLine(row: $0, flat: true).flat().deleteDisabled(true) }
                }
                if let pinned = blocks.first(where: { $0.id == "pinned" }) {
                    PinnedCaption().deleteDisabled(true)
                    ForEach(pinned.rows) { SessionLine(row: $0, flat: true).flat().deleteDisabled(true) }
                }
                let others = blocks.filter { $0.id != "waiting" && $0.id != "pinned" }
                if others.contains(where: { !$0.title.isEmpty }) { ListCaption(text: "Sections").deleteDisabled(true) }
                // À la suite, pour qu'une ligne se glisse d'un groupe à l'autre en mode « Ranger la liste ».
                let lines = Listing.lines(others, folded: store.folded)
                ForEach(lines) { line in
                    switch line {
                    case .header(let block): FolderLine(block: block, folded: store.folded.contains(block.id), menu: true).flat().deleteDisabled(true).moveDisabled(!store.movable(block))
                    case .row(_, let row): SessionLine(row: row, flat: true).flat().deleteDisabled(true)
                    }
                }
                .onMove { store.drag(lines, from: $0, to: $1) }
            // Après un dépôt, les lignes sont refaites : sans cela la liste garde parfois l'ancien ordre à l'écran.
            .id(store.drops)
                let archivedCount = store.sessions.count { $0.archived == true && $0.kind != "chat" }
                if archivedCount > 0 {
                    Divider().overlay(Color.line)
                        .listRowSeparator(.hidden).listRowBackground(Color.clear)
                        .listRowInsets(.init(top: 12, leading: 20, bottom: 4, trailing: 20))
                        .deleteDisabled(true)
                    NavigationLink { ArchivesView() } label: {
                        HStack(spacing: 12) {
                            FlatLabel(text: "Archives", symbol: "archivebox")
                            Spacer()
                            Text("\(archivedCount)").font(.footnote).monospacedDigit().foregroundStyle(Color.muted)
                        }
                        .frame(minHeight: 46)
                    }
                    .listRowSeparator(.hidden).listRowBackground(Color.clear)
                    .listRowInsets(.init(top: 4, leading: 20, bottom: 16, trailing: 20))
                    .deleteDisabled(true)
                }
                }.unruled()
            }
            .listStyle(.plain)
            .environment(\.editMode, $editing)
            .environment(\.defaultMinListRowHeight, 1)
            .contentMargins(.top, 4, for: .scrollContent)
            .contentMargins(.bottom, 16, for: .scrollContent)
            .scrollContentBackground(.hidden)
            .background(Color.ground)
            .ground()
            .navigationTitle("Agents")
            .toolbar {
                ToolbarItemGroup(placement: .topBarTrailing) {
                    if editing == .active {
                        Button("OK") { withAnimation { editing = .inactive } }.fontWeight(.semibold).foregroundStyle(Color.accentText)
                    } else {
                        Button("Accès à distance", systemImage: "antenna.radiowaves.left.and.right") { remote = true }
                            .foregroundStyle(store.unreachable ? Color.amber : Color.ink)
                        Button("Rechercher", systemImage: "magnifyingglass") { searching = true }.foregroundStyle(Color.ink)
                        ArrangementMenu(naming: $naming, editing: $editing)
                    }
                }
            }
            .overlay { if blocks.isEmpty { EmptyScreen(phrase: "On lance quoi ?").padding(.top, 150) } }
            .homeBar("code")
            .toolbar { ToolbarItem(placement: .topBarLeading) { QuotaButton() } }
            .drawerButton()
            .navigationDestination(for: String.self) { ThreadView(id: $0) }
        }
        .fullScreenCover(isPresented: $searching) { SearchView() }
        .sheet(isPresented: $remote) {
            NavigationStack {
                RemoteSettings()
                    .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("Fermer", systemImage: "xmark") { remote = false } } }
            }
        }
        .alert("Nouvelle section", isPresented: $naming) {
            TextField("Nom", text: $sectionName)
            Button("Créer") {
                if !sectionName.isEmpty { store.addSection(sectionName) }
                sectionName = ""
            }
            Button("Annuler", role: .cancel) { sectionName = "" }
        }
    }
}

/// La petite légende grise au-dessus d'une partie de la liste.
struct ListCaption: View {
    let text: String

    var body: some View {
        Text(text).font(.subheadline).foregroundStyle(Color.muted)
            .listRowSeparator(.hidden).listRowBackground(Color.clear)
            .listRowInsets(.init(top: 14, leading: 20, bottom: 4, trailing: 20))
    }
}

/// En-tête distinct des épinglés : jamais repliable, hors des sections (26/12).
struct PinnedCaption: View {
    var body: some View {
        Text("Épinglés")
            .font(.subheadline.weight(.medium))
            .foregroundStyle(Color.ink.opacity(0.85))
        .listRowSeparator(.hidden).listRowBackground(Color.clear)
        .listRowInsets(.init(top: 14, leading: 20, bottom: 4, trailing: 20))
    }
}

/// Bandeau d'action discret en tête de liste quand au moins un agent a été arrêté par manque de quota.
struct QuotaResumeBanner: View {
    @Environment(Store.self) private var store
    @State private var busy = false

    private var stopped: [Session] {
        store.sessions.filter { $0.archived != true && $0.halted == "limit" }
    }

    var body: some View {
        if !stopped.isEmpty {
            let count = stopped.count
            let title = count > 1 ? "\(count) agents arrêtés par quota" : "1 agent arrêté par quota"
            Button {
                guard !busy, let client = store.client else { return }
                busy = true
                Task {
                    do {
                        let r = try await client.resumeQuotaStopped()
                        if r.resumed.isEmpty {
                            store.notice = "Aucun agent à relancer."
                        }
                    } catch {
                        store.notice = error.localizedDescription
                    }
                    busy = false
                }
            } label: {
                HStack(spacing: 12) {
                    Image(systemName: "arrow.clockwise")
                        .font(.system(size: 15, weight: .medium))
                        .foregroundStyle(Color.accentText)
                        .frame(width: 34, height: 34)
                        .background(Color.amber.opacity(0.16), in: .rect(cornerRadius: 10))
                    VStack(alignment: .leading, spacing: 2) {
                        Text(title).font(.subheadline.weight(.semibold)).foregroundStyle(Color.accentText)
                        Text(busy ? "Relance en cours…" : "Relancer sur leurs sujets").font(.caption).foregroundStyle(Color.muted)
                    }
                    Spacer(minLength: 6)
                    if busy {
                        ProgressView().tint(Color.accentText)
                    } else {
                        Text("Relancer")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(Color.ground)
                            .padding(.horizontal, 12).frame(height: 30)
                            .background(Color.ink, in: .capsule)
                    }
                }
                .padding(.horizontal, 12).padding(.vertical, 10)
                .background(Color.amber.opacity(0.10), in: .rect(cornerRadius: 16))
                .overlay(RoundedRectangle(cornerRadius: 16).stroke(Color.amber.opacity(0.24), lineWidth: 1))
            }
            .buttonStyle(.plain)
            .disabled(busy || store.unreachable)
            .listRowSeparator(.hidden).listRowBackground(Color.clear)
            .listRowInsets(.init(top: 6, leading: 16, bottom: 6, trailing: 16))
            .accessibilityLabel("\(title), relancer sur leurs sujets")
        }
    }
}

/// Le nom, à l'aplomb des sessions qui portent un point.
struct FlatLabel: View {
    let text: String
    let symbol: String

    var body: some View {
        HStack(spacing: 14) {
            Image(systemName: symbol).fontWeight(.light).foregroundStyle(Color.muted).frame(width: 22).accessibilityHidden(true)
            Text(text).lineLimit(1)
        }
    }
}

/// Un groupe de la liste, comme un dossier : un toucher le replie.
struct FolderLine: View {
    let block: Block
    let folded: Bool
    var height: CGFloat = 46
    /** Faux dans la liste, qui porte le menu elle-même. */
    var menu = true
    @Environment(Store.self) private var store
    @Environment(PadState.self) private var pad: PadState?
    @State private var renaming = false
    @State private var name = ""
    @State private var removing = false

    /// La section que l'humain a faite ; un groupe par dossier, par date ou par état se range tout seul.
    private var section: ListSection? { store.sections.first { "section:" + $0.id == block.id } }

    var body: some View {
        Button {
            withAnimation(.snappy) { if folded { store.folded.remove(block.id) } else { store.folded.insert(block.id) } }
        } label: {
            HStack {
                HStack(spacing: 14) {
                    Initial(title: block.title, open: !folded)
                    Text(block.title).lineLimit(1)
                }.fontWeight(pad == nil ? .semibold : .regular)
                Spacer()
                if folded, block.rows.contains(where: { $0.session.busy }) { Spinner() }
            }
            .frame(minHeight: height)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(block.title)
        .accessibilityValue(folded ? "replié, \(block.rows.count)" : "\(block.rows.count)")
        .modifier(SectionActions(section: section, held: menu) {
            name = section?.name ?? ""
            renaming = true
        } remove: { removing = true })
        .modifier(SectionDialogs(section: section, renaming: $renaming, name: $name, removing: $removing))
    }
}

/// La lettre du projet dans un carré : en contour quand il est fermé, pleine quand il est ouvert (choisi sur planche, 24/12).
private struct Initial: View {
    let title: String
    let open: Bool

    var body: some View {
        Text(title.prefix(1).uppercased())
            .font(.system(size: 11, weight: .semibold))
            .foregroundStyle(open ? Color.ground : Color.muted)
            .frame(width: 19, height: 19)
            .background(open ? Color.muted : .clear, in: .rect(cornerRadius: 5))
            .overlay { if !open { RoundedRectangle(cornerRadius: 5).stroke(Color.muted.opacity(0.7), lineWidth: 1) } }
            .frame(width: 22)
            .accessibilityHidden(true)
    }
}

/// Le dessin de l'agent, le même que sur le Mac : l'astérisque de Claude, l'étoile de Gemini.
struct AgentLogo: View {
    let provider: String
    var size: CGFloat = 13

    var body: some View {
        Group {
            if provider == "claude" { Asterisk().stroke(Color.amber.opacity(0.75), style: .init(lineWidth: 1.2, lineCap: .round)) }
            else if provider == "opencode" { ZStack { Block(inner: true).fill(Color.ink.opacity(0.42)); Block(inner: false).fill(Color.ink, style: .init(eoFill: true)) } }
            else { Star().fill(Color.live) }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }

    /// Le carré d'OpenCode : un cadre et son bas plus pâle.
    private struct Block: Shape {
        let inner: Bool
        func path(in r: CGRect) -> Path {
            var p = Path()
            if inner { p.addRect(.init(x: 96, y: 128, width: 128, height: 128)) }
            else {
                p.addRect(.init(x: 32, y: 0, width: 256, height: 320))
                p.addRect(.init(x: 96, y: 64, width: 128, height: 192))
            }
            return p.applying(.init(scaleX: r.width / 320, y: r.height / 320))
        }
    }

    private struct Asterisk: Shape {
        func path(in r: CGRect) -> Path {
            var p = Path()
            for (x1, y1, x2, y2) in [(8.0, 1.5, 8.0, 14.5), (1.5, 8, 14.5, 8), (3.4, 3.4, 12.6, 12.6), (12.6, 3.4, 3.4, 12.6)] {
                p.move(to: .init(x: x1, y: y1))
                p.addLine(to: .init(x: x2, y: y2))
            }
            return p.applying(.init(scaleX: r.width / 16, y: r.height / 16))
        }
    }

    private struct Star: Shape {
        func path(in r: CGRect) -> Path {
            var p = Path()
            p.move(to: .init(x: 8, y: 1.2))
            p.addCurve(to: .init(x: 14.8, y: 8), control1: .init(x: 8.6, y: 5.2), control2: .init(x: 10.8, y: 7.4))
            p.addCurve(to: .init(x: 8, y: 14.8), control1: .init(x: 10.8, y: 8.6), control2: .init(x: 8.6, y: 10.8))
            p.addCurve(to: .init(x: 1.2, y: 8), control1: .init(x: 7.4, y: 10.8), control2: .init(x: 5.2, y: 8.6))
            p.addCurve(to: .init(x: 8, y: 1.2), control1: .init(x: 5.2, y: 7.4), control2: .init(x: 7.4, y: 5.2))
            return p.applying(.init(scaleX: r.width / 16, y: r.height / 16))
        }
    }
}

/// Grouper, trier, ranger : le même menu sur iPhone et sur iPad.
struct ArrangementMenu: View {
    @Binding var naming: Bool
    var editing: Binding<EditMode>?
    @Environment(Store.self) private var store

    var body: some View {
        @Bindable var store = store
        Menu("Rangement", systemImage: "line.3.horizontal.decrease") {
            Picker("Grouper", systemImage: "square.stack", selection: $store.arrangement.group) {
                Text("Dossier").tag(Arrangement.Group.folder)
                Text("Date").tag(Arrangement.Group.date)
                Text("État").tag(Arrangement.Group.status)
                Text("Aucun").tag(Arrangement.Group.none)
            }
            .pickerStyle(.menu)
            Picker("Trier", systemImage: "arrow.up.arrow.down", selection: $store.arrangement.sort) {
                Text("Nom").tag(Arrangement.Sort.name)
                Text("Récent").tag(Arrangement.Sort.updated)
                Text("Création").tag(Arrangement.Sort.created)
                Text("À la main").tag(Arrangement.Sort.manual)
            }
            .pickerStyle(.menu)
            Menu("Afficher", systemImage: "eye") { Toggle("Sessions lancées par un agent", isOn: $store.arrangement.launched) }
            if let editing {
                Button("Ranger la liste", systemImage: "line.3.horizontal") { withAnimation { editing.wrappedValue = .active } }
            }
            Button("Nouvelle section", systemImage: "folder.badge.plus") { naming = true }
        }
    }
}

extension View {
    /// Une ligne sans trait ni fond : la liste nue des maquettes.
    func bare() -> some View {
        listRowSeparator(.hidden).listRowBackground(Color.clear).listRowInsets(.init(top: 12, leading: 20, bottom: 12, trailing: 20))
    }
}

extension View {
    /// Une ligne de la liste à plat.
    func flat() -> some View {
        listRowSeparator(.hidden).listRowBackground(Color.clear).listRowInsets(.init(top: 0, leading: 20, bottom: 0, trailing: 20))
    }

    /// Une ligne serrée dans la carte de son groupe.
    func compact() -> some View {
        listRowSeparator(.hidden).listRowBackground(Color.clear).listRowInsets(.init(top: 8, leading: 16, bottom: 8, trailing: 16))
    }
}

struct SessionLine: View {
    let row: HudKit.Row
    /** La liste de l'iPhone : une icône en tête, pas de carte. */
    var flat = false
    /** Le retrait sous son dossier, en points. */
    var indent: CGFloat = 0
    var height: CGFloat = 46
    @Environment(Store.self) private var store
    @Environment(PadState.self) private var pad: PadState?
    @State private var renaming = false
    @State private var title = ""
    @State private var deleting = false

    var body: some View {
        let s = row.session
        Button { store.path = [s.id] } label: {
            HStack(spacing: flat ? 14 : 10) {
                if flat { Group { if pad == nil { AgentLogo(provider: s.provider, size: 15) } else { mark(s) } }.frame(width: 22).accessibilityHidden(true) }
                VStack(alignment: .leading, spacing: pad == nil ? 3 : 1) {
                    Text(row.label).fontWeight(pad == nil ? .medium : .regular).lineLimit(1)
                    // À l'iPhone, une ligne dit toujours où l'agent en est ; à l'iPad, le fil est à côté.
                    // Le compte devant, la phrase à sa suite, sur la même ligne.
                    HStack(spacing: 6) {
                        AccountMark(session: s).fixedSize()
                        if let detail = pad == nil ? store.detail(row) : row.detail { Text(detail).font(.footnote).foregroundStyle(Color.muted).lineLimit(1) }
                    }
                }
                Spacer()
                // À l'iPad, l'anneau est en tête de ligne.
                if pad == nil || !flat || !s.busy { StateMark(session: s, unread: store.seen.unread(s)) }
                if pad != nil { AgentLogo(provider: s.provider) }
            }
            .padding(.leading, CGFloat(row.depth) * 20 + indent)
            .frame(minHeight: flat ? (pad == nil ? 56 : height) : nil)
            .contentShape(.rect)
        }
        // Le nom d'abord : l'anneau est en tête à l'écran, pas pour la lecture à voix haute.
        .accessibilityLabel([row.label, row.detail].compactMap { $0 }.joined(separator: ", "))
        .accessibilityValue([providerName(s.provider), s.waits ? StateMark.word(s) : flat && s.busy ? "Travaille" : StateMark.stuck(s) ?? (s.inBackground ? "Tâche de fond" : s.serving ? "Page servie" : "")].filter { !$0.isEmpty }.joined(separator: ", "))
        .buttonStyle(.plain)
        .modifier(SessionActions(session: s) {
            title = s.title
            renaming = true
        } delete: { deleting = true })
        .modifier(SessionDialogs(id: s.id, renaming: $renaming, title: $title, deleting: $deleting))
    }

    @ViewBuilder private func mark(_ s: Session) -> some View {
        if s.waits { Circle().fill(Color.amber).frame(width: 9, height: 9).accessibilityHidden(true) }
        else if s.busy { Spinner() }
        else { Color.clear.frame(width: 14, height: 14) }
    }

    /// Ce qui se passe, au bout de la ligne : un mot ambre, l'anneau, ou le point « pas lu ».
    struct StateMark: View {
        let session: Session
        let unread: Bool
        @Environment(PadState.self) private var pad: PadState?

        var body: some View {
            if session.waits {
                Text(Self.word(session)).font(.subheadline).foregroundStyle(Color.accentText)
            } else if session.busy {
                // Un seul signe : ce qui reste en fond se lit au pied du fil.
                CalmActivity(kind: session.doing ?? "think") { ActivityGlyph(kind: $0) }
            } else if let halted = session.halted {
                Text(halted == "limit" ? "Limite" : "Erreur").font(.subheadline).foregroundStyle(Color.bad)
            } else if session.queuePaused == true {
                Text("En pause").font(.subheadline).foregroundStyle(Color.muted)
            } else if unread {
                Circle().fill(Color.live).frame(width: 9, height: 9).accessibilityLabel("Fini")
            } else if session.inBackground || session.serving {
                ActivityGlyph(kind: session.inBackground ? "task" : "serve", size: 16)
            } else if pad == nil {
                // Au repos : l'anneau vide, comme dans l'app Claude.
                Circle().strokeBorder(Color.muted.opacity(0.7), lineWidth: 1.5).frame(width: 11, height: 11).accessibilityHidden(true)
            }
        }

        /** Ce qui l'empêche de repartir seul, en un mot. */
        static func stuck(_ session: Session) -> String? {
            if let halted = session.halted { return halted == "limit" ? "Limite" : "Erreur" }
            return session.queuePaused == true ? "En pause" : nil
        }

        static func word(_ session: Session) -> String {
            if session.status == "waiting_question" { return "Question" }
            return session.mode == "plan" ? "Plan" : "Autorisation"
        }
    }
}

/// Renommer et supprimer : les mêmes questions depuis la liste et depuis le fil.
struct SessionDialogs: ViewModifier {
    let id: String
    @Binding var renaming: Bool
    @Binding var title: String
    @Binding var deleting: Bool
    @Environment(Store.self) private var store

    func body(content: Content) -> some View {
        content
            .alert("Renommer", isPresented: $renaming) {
                TextField("Nom", text: $title)
                Button("Enregistrer") { if !title.isEmpty { store.patch(id, "title", .text(title)) } }
                Button("Annuler", role: .cancel) {}
            }
            .confirmationDialog("Supprimer cette session ?", isPresented: $deleting, titleVisibility: .visible) {
                Button("Supprimer", role: .destructive) { store.delete(id) }
                Button("Annuler", role: .cancel) {}
            } message: {
                Text("Son fil disparaît de HUD. On ne peut pas revenir en arrière.")
            }
    }
}

struct ArchivesView: View {
    @Environment(Store.self) private var store

    var body: some View {
        List(store.sessions.filter { $0.archived == true && $0.kind != "chat" }.sorted { $0.updatedAt > $1.updatedAt }) { s in Group {
            HStack {
                Text(s.title).lineLimit(1)
                Spacer()
                Button("Reprendre") { store.patch(s.id, "archived", .flag(false)) }.font(.subheadline).foregroundStyle(Color.accentText).buttonStyle(.plain)
            }
            .bare()
            }.unruled()
        }
        .listStyle(.plain)
        .ground()
        .navigationTitle("Archives")
    }
}

struct SearchView: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    @State private var hits: [SearchHit] = []
    @FocusState private var focused: Bool

    private var titles: [Session] {
        store.sessions.filter { $0.title.localizedStandardContains(query) || store.label($0).localizedStandardContains(query) }.sorted { $0.updatedAt > $1.updatedAt }
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                HStack {
                    Image(systemName: "magnifyingglass").foregroundStyle(Color.muted)
                    TextField("Rechercher", text: $query).focused($focused).autocorrectionDisabled()
                }
                .padding(.horizontal, 14).frame(height: 44).background(Color.raised, in: .capsule)
                RoundButton(title: "Fermer", symbol: "xmark", size: 44) { dismiss() }
            }
            .padding(16)
            List { Group {
                if query.isEmpty {
                    Text("Récentes").captioned().bare()
                    ForEach(store.sessions.filter { $0.archived != true }.sorted { $0.updatedAt > $1.updatedAt }.prefix(8)) { s in line(s, excerpt: nil) }
                } else {
                    ForEach(titles.prefix(20)) { s in line(s, excerpt: hits.first { $0.sessionId == s.id }?.excerpt) }
                    let shown = Set(titles.map(\.id))
                    ForEach(hits.filter { !shown.contains($0.sessionId) }, id: \.self) { hit in
                        if let s = store.session(hit.sessionId) { line(s, excerpt: hit.excerpt) }
                    }
                }
                }.unruled()
            }
            .listStyle(.plain)
        }
        .onAppear { focused = true }
        .task(id: query) {
            guard query.count > 1 else { return hits = [] }
            try? await Task.sleep(for: .milliseconds(300))
            if !Task.isCancelled { hits = (try? await store.client?.search(query)) ?? [] }
        }
    }

    private func line(_ s: Session, excerpt: String?) -> some View {
        Button {
            dismiss()
            store.open(s.id)
        } label: {
            VStack(alignment: .leading, spacing: 4) {
                Text(s.title).lineLimit(1)
                if let excerpt { Text(marked(excerpt)).font(.subheadline).foregroundStyle(Color.muted).lineLimit(2) }
                Text([store.label(s), Date.short(s.updatedAt)].filter { !$0.isEmpty }.joined(separator: " · ")).font(.footnote).foregroundStyle(Color.muted).lineLimit(1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .bare()
    }

    private func marked(_ excerpt: String) -> AttributedString {
        var a = AttributedString(excerpt)
        if let r = a.range(of: query, options: [.caseInsensitive, .diacriticInsensitive]) {
            a[r].inlinePresentationIntent = .stronglyEmphasized
            a[r].foregroundColor = Color.ink
        }
        return a
    }
}
