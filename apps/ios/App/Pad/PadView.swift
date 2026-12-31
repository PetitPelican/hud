// L'iPad : la liste à gauche, le fil au centre, le panneau à droite à la demande.
// Les écrans sont ceux de l'iPhone ; seul leur agencement change. Étroit (Split View), l'app reprend la forme iPhone.
import HudKit
import SwiftUI

/// Les rubriques de l'atelier, dans l'ordre de la barre.
enum AtelierTopic: String, CaseIterable, Identifiable {
    case commands, hooks, instructions, fleet, repetitions, updates, upkeep, backup, agents, benchmarks
    var id: String { rawValue }

    var symbol: String {
        switch self {
        case .commands: "wrench.and.screwdriver"
        case .hooks: "shield"
        case .instructions: "doc.text"
        case .fleet: "square.grid.2x2"
        case .repetitions: "repeat"
        case .updates: "arrow.triangle.2.circlepath"
        case .upkeep: "checkmark.seal"
        case .backup: "icloud.and.arrow.up"
        case .agents: "person.2"
        case .benchmarks: "chart.bar"
        }
    }

    var name: String {
        switch self {
        case .commands: "Outils et savoir-faire"
        case .hooks: "Gardes et scripts"
        case .instructions: "Consignes"
        case .fleet: "Parc et régime"
        case .repetitions: "Veilleur de répétitions"
        case .updates: "Mises à jour"
        case .upkeep: "Entretien"
        case .backup: "Sauvegarde"
        case .agents: "Agents et mémoire"
        case .benchmarks: "Comparatif des modèles"
        }
    }
}

/// Ce que l'écran de l'iPad retient, et que le clavier commande. Absent sur iPhone.
@MainActor @Observable
final class PadState {
    /// L'agencement iPad est à l'écran : les commandes du clavier agissent.
    var active = false
    /// Paysage large : la liste et le panneau tiennent à côté du fil.
    var wide = true
    var sidebarHidden = false
    /// La liste posée par-dessus le fil (portrait, ou panneau large ouvert).
    var overlay = false
    var panel: SessionPanel? { didSet { if panel == nil { big = false } } }
    /// Le panneau agrandi, à la demande : la liste se replie tant qu'il l'est.
    var big = false
    /// La rubrique ouverte à droite ; aucune : l’accueil et ses cases.
    var topic: AtelierTopic?
    var page: PageEntry?
    var searching = false
    var settings = false
    var creating: String?
    /** Compté par ⌘U : la saisie affichée ouvre le choix d'un fichier. */
    var attach = 0
    /** Compté quand « ⌘ Entrée » doit envoyer le message en cours. */
    var send = 0

    /// Les colonnes glissent d'un même mouvement, sans rebond.
    static let motion = Animation.smooth(duration: 0.3)
    static let list: CGFloat = 320

    var roomy: Bool { big && panel != nil }
    /// La liste pousse le fil ; sinon elle se pose par-dessus.
    var pushes: Bool { wide && !roomy }
    var docked: Bool { pushes && !sidebarHidden }
    var panelWidth: CGFloat { big ? 640 : 400 }

    func toggleSidebar() {
        withAnimation(Self.motion) {
            if pushes { sidebarHidden.toggle() } else { overlay.toggle() }
        }
    }
}

struct PadView: View {
    @Bindable var pad: PadState
    @Environment(Store.self) private var store
    @State private var atelier = AtelierModel()
    @Environment(\.accessibilityReduceMotion) private var still
    /// Ce qui dépasse de la liste et du panneau pendant qu'un doigt les tient.
    @State private var listPull: CGFloat?
    @State private var panelPull: CGFloat?

    var body: some View {
        GeometryReader { geo in
            let width = pad.wide ? pad.panelWidth : min(pad.panelWidth, geo.size.width - 80)
            let shown = panelPull ?? width
            ZStack {
                HStack(spacing: 0) {
                    if pad.pushes, let list = listPull ?? (pad.docked ? PadState.list : nil), list > 0 {
                        PadSidebar(pad: pad).frame(width: PadState.list).padding(.leading, list - PadState.list)
                            .ignoresSafeArea(.keyboard).transition(slide(.leading))
                    }
                    PadCenter(pad: pad).frame(maxWidth: .infinity)
                    if pad.wide, let panel = pad.panel, let id = store.openId {
                        PadPanelColumn(pad: pad, sessionId: id, panel: panel).frame(width: width).padding(.trailing, shown - width)
                            .transition(slide(.trailing))
                    }
                }
                if !pad.pushes, let list = listPull ?? (pad.overlay ? PadState.list : nil), list > 0 {
                    scrim(list / PadState.list) { pad.overlay = false }
                    PadSidebar(pad: pad).frame(width: PadState.list).offset(x: list - PadState.list)
                        .frame(maxWidth: .infinity, alignment: .leading).transition(slide(.leading))
                }
                if !pad.wide, let panel = pad.panel, let id = store.openId {
                    scrim(shown / width) { pad.panel = nil }
                    PadPanelColumn(pad: pad, sessionId: id, panel: panel)
                        .frame(width: width).offset(x: width - shown)
                        .frame(maxWidth: .infinity, alignment: .trailing)
                        .transition(slide(.trailing))
                }
            }
            .overlay(alignment: .leading) { listEdge }
            .overlay(alignment: .trailing) { if pad.panel != nil, store.openId != nil { panelEdge(width) } }
            .onAppear { pad.wide = geo.size.width >= 1000 }
            .onChange(of: geo.size.width) { _, width in
                pad.wide = width >= 1000
                pad.overlay = false
            }
        }
        .environment(pad)
        .environment(atelier)
        .onAppear { pad.active = true }
        .onDisappear { pad.active = false }
        .onChange(of: store.openId) { _, _ in pad.overlay = false }
        .onChange(of: store.tab) { _, tab in
            pad.panel = nil
            if tab == .atelier { Task { await atelier.load(store.client) } }
        }
        .sheet(isPresented: $pad.settings) { SettingsSheet().environment(pad) }
        .sheet(isPresented: $pad.searching) { SearchView().presentationSizing(.form).presentationBackground(Color.ground) }
        .fullScreenCover(item: Binding(get: { pad.creating.map(Creation.init) }, set: { pad.creating = $0?.id })) { what in
            if what.id == "agent" { PadCreateAgent().environment(atelier) }
            else { NewSessionView(kind: what.id).environment(pad) }
        }
        .modifier(DensityApplied())
    }

    private struct Creation: Identifiable {
        let id: String
    }

    private func scrim(_ part: CGFloat, _ close: @escaping () -> Void) -> some View {
        Color.black.opacity(0.35 * part).ignoresSafeArea().onTapGesture { withAnimation(PadState.motion) { close() } }
            .accessibilityLabel("Refermer").accessibilityAddTraits(.isButton)
            .transition(.opacity)
    }

    /// « Réduire les animations » : tout devient un fondu.
    private func slide(_ edge: Edge) -> AnyTransition { still ? .opacity : .move(edge: edge) }

    /// La bande qu'on tire : au bord gauche quand la liste est repliée, sur sa lisière quand elle est là.
    /// Lâchée au-delà du tiers, le geste s'achève.
    private var listEdge: some View {
        let open = pad.pushes ? pad.docked : pad.overlay
        let rest = open ? PadState.list : 0
        return Color.clear.frame(width: open ? 24 : 20).contentShape(.rect)
            .offset(x: open ? rest - 12 : 0)
            .gesture(DragGesture(minimumDistance: 8, coordinateSpace: .global)
                .onChanged { listPull = min(PadState.list, max(0, rest + $0.translation.width)) }
                .onEnded { drag in
                    let keep = abs(drag.translation.width) > PadState.list / 3 ? !open : open
                    withAnimation(PadState.motion) {
                        if pad.pushes { pad.sidebarHidden = !keep } else { pad.overlay = keep }
                        listPull = nil
                    }
                })
            .accessibilityHidden(true)
    }

    private func panelEdge(_ width: CGFloat) -> some View {
        Color.clear.frame(width: 24).contentShape(.rect)
            .offset(x: 12 - width)
            .gesture(DragGesture(minimumDistance: 8, coordinateSpace: .global)
                .onChanged { panelPull = min(width, max(0, width - $0.translation.width)) }
                .onEnded { drag in
                    withAnimation(PadState.motion) {
                        if drag.translation.width > width / 3 { pad.panel = nil }
                        panelPull = nil
                    }
                })
            .accessibilityHidden(true)
    }
}

private struct PadCreateAgent: View {
    @Environment(Store.self) private var store
    @Environment(AtelierModel.self) private var model
    @State private var outcome: AtelierOutcome?

    var body: some View {
        AtelierCreateView { outcome = $0 }
            .onDisappear {
                if let id = outcome?.open { store.open(id) }
                if let notice = outcome?.notice { store.notice = notice }
                Task { await model.load(store.client) }
            }
    }
}

// ── la barre de gauche ──

private struct PadSidebar: View {
    let pad: PadState
    @Environment(Store.self) private var store
    @State private var naming = false
    @State private var sectionName = ""
    @State private var archives = false

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 4) {
                LogoView(width: 64)
                Spacer()
                HStack(spacing: 0) {
                    QuotaButton().frame(width: 44, height: 44).buttonStyle(.plain).hoverEffect()
                    top("Rechercher", "magnifyingglass") { pad.searching = true }
                    if store.tab == .agents {
                        ArrangementMenu(naming: $naming).labelStyle(.iconOnly).frame(width: 44, height: 44)
                    }
                    top("Liste", "sidebar.left") { pad.toggleSidebar() }
                }
                .glassEffect(.regular, in: .capsule)
            }
            .padding(.horizontal, 12).padding(.top, 8).padding(.bottom, 8)
            // En fenêtre, les boutons d'iPadOS occupent ce coin.
            .containerCornerOffset(.leading, sizeToFit: true)

            VStack(spacing: 2) {
                tab(.chats, "Conversations", "bubble")
                tab(.agents, "Code", "chevron.left.forwardslash.chevron.right")
                tab(.pages, "Pages", "square.on.square")
                PadEntry(name: "Atelier", symbol: "square.grid.2x2", selected: store.tab == .atelier && pad.topic == nil) {
                    store.tab = .atelier
                    pad.topic = nil
                    pad.overlay = false
                }
            }
            .padding(.horizontal, 10).padding(.bottom, 4)
            switch store.tab {
            case .chats: chats
            case .pages: PadPageList(pad: pad)
            case .atelier: topics
            default: agents
            }

            footer
        }
        .background(Color.card.ignoresSafeArea())
        .alert("Nouvelle section", isPresented: $naming) {
            TextField("Nom", text: $sectionName)
            Button("Créer") {
                if !sectionName.isEmpty { store.addSection(sectionName) }
                sectionName = ""
            }
            Button("Annuler", role: .cancel) { sectionName = "" }
        }
        .sheet(isPresented: $archives) { NavigationStack { ArchivesView() } }
    }

    private func top(_ label: String, _ symbol: String, _ action: @escaping () -> Void) -> some View {
        Button(label, systemImage: symbol, action: action).labelStyle(.iconOnly).frame(width: 44, height: 44).buttonStyle(.plain).hoverEffect()
    }

    private func tab(_ tab: AppTab, _ name: String, _ symbol: String) -> some View {
        PadEntry(name: name, symbol: symbol, selected: store.tab == tab) { store.tab = tab }
    }

    private var agents: some View {
        List { Group {
            let blocks = store.blocks
            QuotaResumeBanner()
            if let waiting = blocks.first(where: { $0.id == "waiting" }) {
                ListCaption(text: waiting.title)
                ForEach(waiting.rows) { line($0) }
            }
            if let pinned = blocks.first(where: { $0.id == "pinned" }) {
                PinnedCaption()
                ForEach(pinned.rows) { line($0) }
            }
            let others = blocks.filter { $0.id != "waiting" && $0.id != "pinned" }
            if others.contains(where: { !$0.title.isEmpty }) { ListCaption(text: "Sections") }
            let lines = Listing.lines(others, folded: store.folded)
            ForEach(lines) { item in
                switch item {
                case .header(let block): FolderLine(block: block, folded: store.folded.contains(block.id), height: 37, menu: false).padFlatRow().moveDisabled(!store.movable(block))
                case .row(let block, let row): line(row, indent: others.contains { $0.id == block && !$0.title.isEmpty } ? 16 : 0)
                }
            }
            .onMove { store.drag(lines, from: $0, to: $1) }
            // Après un dépôt, les lignes sont refaites : sans cela la liste garde parfois l'ancien ordre à l'écran.
            .id(store.drops)
            if store.sessions.contains(where: { $0.archived == true && $0.kind != "chat" }) {
                Button { archives = true } label: {
                    HStack {
                        FlatLabel(text: "Archives", symbol: "archivebox")
                        Spacer()
                        Image(systemName: "chevron.right").font(.footnote).foregroundStyle(Color.muted)
                    }
                    .frame(minHeight: 37).contentShape(.rect)
                }
                .buttonStyle(.plain)
                .padFlatRow()
            }
            }.unruled()
        }
        .environment(\.defaultMinListRowHeight, 1)
        .draggableRows()
        .padList()
    }

    private func line(_ row: HudKit.Row, indent: CGFloat = 0) -> some View {
        SessionLine(row: row, flat: true, indent: indent, height: 37).padFlatRow(store.path.last == row.session.id)
    }

    private var chats: some View {
        let all = Listing.conversations(store.sessions)
        return List { Group {
            ForEach(all) { s in ChatLine(session: s).padRow(store.chatPath.last == s.id) }
            }.unruled()
        }
        .padList()
    }

    private var topics: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 2) {
                ForEach(AtelierTopic.allCases.dropFirst(8)) { topic($0) }
                heading("Outils")
                ForEach(AtelierTopic.allCases.prefix(8)) { topic($0) }
                PadEntry(name: "Créer un agent", symbol: "plus", selected: false) { pad.creating = "agent" }.foregroundStyle(Color.accentText).padding(.top, 10)
            }
            .padding(.horizontal, 10).padding(.top, 6)
        }
    }

    private func heading(_ text: String) -> some View {
        Text(text).font(.footnote).foregroundStyle(Color.muted).padding(.horizontal, 14).padding(.top, 12).padding(.bottom, 4)
    }

    private func topic(_ t: AtelierTopic) -> some View {
        PadEntry(name: t.name, symbol: t.symbol, selected: pad.topic == t) {
            pad.topic = t
            pad.overlay = false
        }
    }

    private var footer: some View {
        VStack(spacing: 4) {
            Unreachable()
            if let name = store.hostName {
                Button { store.switchHost(nil) } label: {
                    Label("Poste « \(name) » · Revenir ici", systemImage: "arrow.uturn.backward")
                        .font(.footnote.weight(.semibold)).foregroundStyle(Color.accentText).frame(minHeight: 34)
                }
                .buttonStyle(.plain)
            }
            HStack {
                RoundButton(title: "Réglages", symbol: "gearshape", size: 48, font: .title3) { pad.settings = true }
                Spacer()
                if let (label, what) = add {
                    Button { pad.creating = what } label: {
                        Image(systemName: "plus").font(.system(size: 24, weight: .medium))
                            .foregroundStyle(Color.ground).frame(width: 52, height: 52).background(Color.ink, in: .circle)
                    }
                    .buttonStyle(.plain).hoverEffect()
                    .disabled(store.unreachable)
                    .opacity(store.unreachable ? 0.35 : 1)
                    .accessibilityLabel(label)
                }
            }
            .padding(.horizontal, 14)
        }
        .padding(.top, 6).padding(.bottom, 8)
    }

    private var add: (String, String)? {
        switch store.tab {
        case .agents: ("Nouvelle session", "code")
        case .chats: ("Nouvelle conversation", "chat")
        case .atelier: ("Créer un agent", "agent")
        case .pages: nil
        }
    }
}

/// Une rubrique de la barre : choisie, son fond se relève et son icône passe à l'ambre.
private struct PadEntry: View {
    let name: String
    var symbol: String?
    let selected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 14) {
                if let symbol { Image(systemName: symbol).fontWeight(.light).frame(width: 24).foregroundStyle(selected ? Color.amber : Color.muted) }
                Text(name).lineLimit(1).minimumScaleFactor(0.85)
                Spacer()
            }
            .padding(.horizontal, 14).frame(minHeight: 40)
            .background(selected ? Color.raised : .clear, in: .rect(cornerRadius: 12))
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .hoverEffect()
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

private extension View {
    func padList() -> some View {
        listStyle(.plain).listSectionSpacing(6).environment(\.defaultMinListRowHeight, 40).scrollContentBackground(.hidden)
    }

    /// Une ligne nue de la liste : point, anneau et nom aux mêmes colonnes qu'à l'iPhone.
    func padFlatRow(_ selected: Bool = false) -> some View {
        listRowSeparator(.hidden)
            .listRowInsets(.init(top: 0, leading: 22, bottom: 0, trailing: 24))
            .listRowBackground(RoundedRectangle(cornerRadius: 12).fill(selected ? Color.raised : .clear).padding(.horizontal, 10))
            .hoverEffect()
    }

    func padRow(_ selected: Bool) -> some View {
        listRowSeparator(.hidden)
            .listRowInsets(.init(top: 8, leading: 24, bottom: 8, trailing: 24))
            .listRowBackground(RoundedRectangle(cornerRadius: 12).fill(selected ? Color.raised : .clear).padding(.horizontal, 10))
            .hoverEffect()
    }
}

private struct PadPageList: View {
    let pad: PadState
    @Environment(Store.self) private var store
    @State private var model = PagesModel()
    @State private var closed: Set<String> = []
    @AppStorage("pages.tri") private var sort = PageSort.modified
    @State private var filter = PageFilter.all
    @State private var naming: FolderNaming?

    var body: some View {
        List { Group {
            HStack {
                if filter != .all { Text(filter.label).font(.footnote.weight(.semibold)).foregroundStyle(Color.accentText) }
                Spacer()
                PagesMenu(sort: $sort, filter: $filter) { naming = FolderNaming() }.frame(width: 34, height: 30)
            }
            .padRow(false)
            // Rangées par agent, comme sur le Mac ; un dossier se replie d'un toucher.
            ForEach(PageFolder.group(model.pages, sessions: store.sessions, projects: store.projects, shelf: model.shelf, sort: sort, filter: filter)) { folder in
                header(folder).padRow(false)
                ForEach(closed.contains(folder.id) ? [] : folder.pages) { page in line(page) }
            }
            }.unruled()
        }
        .padList()
        .overlay { if model.loaded && model.pages.isEmpty { Text("Les pages de tes agents arrivent ici.").font(.subheadline).foregroundStyle(Color.muted).padding() } }
        .refreshable { await load() }
        .task(id: store.online) { await load() }
        .folderNaming($naming, model: model, store: store)
        .sessionAlert($model.failure)
    }

    private func header(_ folder: PageFolder) -> some View {
        Button { if closed.remove(folder.id) == nil { closed.insert(folder.id) } } label: {
            HStack(spacing: 6) {
                if folder.own != nil { Image(systemName: "folder") }
                Text(folder.label).lineLimit(1)
                Image(systemName: closed.contains(folder.id) ? "chevron.right" : "chevron.down").font(.caption2)
                Spacer()
                Text("\(folder.pages.count)").monospacedDigit()
            }
            .font(.footnote.weight(.semibold)).foregroundStyle(Color.muted).contentShape(.rect)
        }
        .buttonStyle(.plain)
        .contextMenu {
            if let own = folder.own {
                Button("Renommer", systemImage: "pencil") { naming = FolderNaming(folder: own, name: folder.label) }
                Button("Supprimer le dossier", systemImage: "trash", role: .destructive) { model.change(store.client) { $0.remove(folder: own) } }
            }
        }
    }

    private func line(_ page: PageEntry) -> some View {
        let key = PageFolder.key(page, sessions: store.sessions)
        return Button {
            pad.page = page
            pad.overlay = false
            model.change(store.client) { $0.opened[key] = (Date.now.timeIntervalSince1970 * 1000).rounded() }
        } label: {
            VStack(alignment: .leading, spacing: 2) {
                Text(page.title ?? page.name).lineLimit(1)
                Text(Date.short(page.updatedAt))
                    .font(.footnote).foregroundStyle(Color.muted)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .contextMenu {
            Menu("Ranger", systemImage: "folder") {
                ForEach(model.shelf.folders) { f in Button(f.name, systemImage: "folder") { model.change(store.client) { $0.file([key], in: f.id) } } }
                if model.shelf.filed[key] != nil { Button("Sortir du dossier", systemImage: "folder.badge.minus") { model.change(store.client) { $0.file([key], in: nil) } } }
                Button("Nouveau dossier", systemImage: "folder.badge.plus") { naming = FolderNaming(keys: [key]) }
            }
            let gone = model.shelf.hidden.contains(key)
            Button(gone ? "Réafficher" : "Masquer", systemImage: gone ? "eye" : "eye.slash") { model.change(store.client) { $0.hide([key], !gone) } }
        }
        .padRow(pad.page?.id == page.id)
    }

    private func load() async {
        await model.load(store.client)
        // Le centre ne reste pas vide : la dernière page écrite s'ouvre d'elle-même.
        if pad.page == nil { pad.page = model.pages.max { $0.updatedAt < $1.updatedAt } }
    }
}

// ── le centre ──

private struct PadCenter: View {
    let pad: PadState
    @Environment(Store.self) private var store

    var body: some View {
        switch store.tab {
        case .agents, .chats:
            if let id = store.openId {
                NavigationStack {
                    ZStack { ThreadView(id: id).id(id).transition(.opacity) }
                        .animation(.easeInOut(duration: 0.15), value: id)
                }
            }
            else if store.tab == .chats, Listing.conversations(store.sessions).isEmpty {
                empty("De quoi veux-tu parler ?")
            }
            else { empty(store.tab == .chats ? "Choisis une conversation" : "Choisis une session") }
        case .pages:
            if let page = pad.page { PageView(page: page, embedded: true, sidebar: pad.docked ? nil : { pad.toggleSidebar() }).id(page.id) }
            else { empty("Choisis une page") }
        case .atelier:
            NavigationStack {
                topic
                    .toolbar {
                        if !pad.docked { ToolbarItem(placement: .topBarLeading) { Button("Liste", systemImage: "sidebar.left") { pad.toggleSidebar() }.fontWeight(.light).foregroundStyle(Color.ink) } }
                    }
            }
            .frame(maxWidth: 860)
            .frame(maxWidth: .infinity)
            .id(pad.topic)
        }
    }

    @ViewBuilder private var topic: some View {
        switch pad.topic {
        case nil: AtelierHome()
        case .commands: AtelierCommandsView()
        case .hooks: AtelierHooksView()
        case .instructions: AtelierInstructionsView()
        case .fleet: AtelierFleetView()
        case .repetitions: AtelierRepetitionsView()
        case .updates: AtelierUpdatesView()
        case .upkeep: AtelierChecksView()
        case .backup: AtelierBackupView()
        case .agents: AtelierAgentsView()
        case .benchmarks: AtelierBenchmarksView()
        }
    }

    /// Avec un titre, le message suffit ; sinon le logo tient la place.
    private func empty(_ text: String, _ detail: String? = nil) -> some View {
        VStack(spacing: detail == nil ? 18 : 4) {
            if let detail {
                Text(text).font(.title3.bold())
                Text(detail).foregroundStyle(Color.muted)
            } else {
                EmptyScreen(phrase: text)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .overlay(alignment: .topLeading) {
            if !pad.docked {
                RoundButton(title: "Liste", symbol: "sidebar.left", size: 44) { pad.toggleSidebar() }.padding(16)
            }
        }
    }
}

// ── le panneau de droite ──

private struct PadPanelColumn: View {
    let pad: PadState
    let sessionId: String
    let panel: SessionPanel
    @Environment(Store.self) private var store

    var body: some View {
        NavigationStack {
            content
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .principal) {
                        PanelTabs(chat: store.session(sessionId)?.kind == "chat", selected: panel) { pad.panel = $0 }
                    }
                    ToolbarItemGroup(placement: .topBarTrailing) {
                        if pad.wide {
                            Button(pad.big ? "Réduire le panneau" : "Agrandir le panneau", systemImage: pad.big ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right") {
                                withAnimation(PadState.motion) { pad.big.toggle() }
                            }
                            .fontWeight(.light).foregroundStyle(Color.ink)
                        }
                        Button("Fermer le panneau", systemImage: "xmark") { withAnimation(PadState.motion) { pad.panel = nil } }.fontWeight(.light).foregroundStyle(Color.ink)
                    }
                }
                .containerBackground(Color.card, for: .navigation)
        }
        .id("\(sessionId)/\(panel.rawValue)")
        .environment(\.sessionGround, Color.card)
        .background(Color.card.ignoresSafeArea())
    }

    @ViewBuilder private var content: some View {
        switch panel {
        case .files: SessionFilesView(sessionId: sessionId)
        case .changes: SessionChangesView(sessionId: sessionId)
        case .terminal: SessionTerminalView(sessionId: sessionId)
        case .context: SessionContextView(sessionId: sessionId)
        default: SessionFollowView(sessionId: sessionId)
        }
    }
}

/// Les onglets du panneau : chacun à la largeur de son mot, « Modifications » tient en entier.
private struct PanelTabs: View {
    let chat: Bool
    let selected: SessionPanel
    let pick: (SessionPanel) -> Void

    var body: some View {
        HStack(spacing: 0) {
            tab("Suivi", .follow)
            if !chat {
                tab("Fichiers", .files)
                tab("Fichiers modifiés", .changes)
                tab("Terminal", .terminal)
            }
        }
        .padding(3)
        .background(Color.raised.opacity(0.5), in: .capsule)
    }

    private func tab(_ name: String, _ panel: SessionPanel) -> some View {
        Button { pick(panel) } label: {
            Text(name).font(.footnote.weight(panel == selected ? .semibold : .regular))
                .foregroundStyle(panel == selected ? Color.ink : Color.muted)
                .fixedSize()
                .padding(.horizontal, 8).frame(height: 30)
                .background(panel == selected ? Color.raised : .clear, in: .capsule)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(panel == selected ? .isSelected : [])
    }
}
