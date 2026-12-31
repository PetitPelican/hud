// Le fil : la bulle de droite pour ce qu'on écrit, le texte nu pour l'agent, les actions repliées.
import HudKit
import ImageIO
import SwiftUI

enum ThreadSheet: String, Identifiable {
    case model, mode, usage, plan, agent
    var id: String { rawValue }
}

struct ThreadView: View {
    let id: String
    @Environment(Store.self) private var store
    @State private var sheet: ThreadSheet?
    @State private var queuedOpen: QueuedRef?
    @State private var usageShown = false
    @State private var renaming = false
    @State private var title = ""
    @State private var deleting = false
    @State private var focusBump = 0
    @State private var panel: SessionPanel?
    /** Lignes ajoutées et retirées, pour le menu. */
    @State private var changes: (added: Int, removed: Int)?
    @State private var used: Double?
    /** Le relevé que le rond vient de lire : la consommation s'ouvre remplie. */
    @State private var quota: PlanUsage?
    /** Relevés partagés avec l'accueil et les autres agents du même compte. */
    @State private var accounts = Memory.kept("comptes") { AccountsModel() }
    /** Le fil remonté : de quoi revenir en bas, et remonter à sa demande quand la réponse n'a pas été lue. */
    @State private var position = ScrollPosition(idType: Int.self)
    @State private var away = false
    @State private var wide: CGFloat = 0
    /// État interne du défilement (hors `@State` observable) : toucher ou arrêter le fil ne redessine pas toute la vue.
    private final class ScrollFlags {
        var stuck = true
        var scrolling = false
        var top: Int?
    }
    @State private var scroll = ScrollFlags()
    /** La première ligne gardée à l'écran quand on lit plus haut. */
    @State private var first: Int?
    /** La page d'un lien d'artefact touché dans le fil. */
    @State private var page: PageEntry?
    /** Ce qu'on montre de la fin du fil ; les essais le réduisent. */
    private var shown: Int { let n = UserDefaults.standard.integer(forKey: "HUDFenetre"); return n > 0 ? n : 60 }
    @State private var earlier: Int?
    /** La réponse à ta dernière demande est arrivée sans que tu la voies : le seul cas où l'on propose d'y remonter (25/12). */
    @State private var missed = false
    @Environment(\.scenePhase) private var phase
    @Environment(PadState.self) private var pad: PadState?

    /// Sur iPad, ce qui se consulte va dans la colonne de droite ; les décisions restent des feuilles.
    private var opened: Binding<SessionPanel?> {
        Binding(get: { panel }, set: { new in
            if let pad, let new, !new.small, new != .settings { withAnimation(PadState.motion) { pad.panel = new } } else { panel = new }
        })
    }

    var body: some View {
        let timeline = store.timelines[id] ?? Timeline()
        let session = store.session(id)
        let plan = timeline.pending.first { $0.plan != nil && !store.decided.contains($0.requestId) }
        let entries = Entry.cached(sessionId: id, lastSeq: timeline.lastSeq, items: timeline.items)
        let start = windowStart(entries.map(\.id), shown: shown, pinned: first)
        ScrollView {
            // VStack (fenêtré à `shown` entrées) : avec LazyVStack, les UITextView (`SelectableText`)
            // se chevauchaient lors d'un saut en bas (`toBottom`) ou au dépliage d'une réflexion (`Fold`).
            VStack(alignment: .leading, spacing: 18) {
                if start > 0 {
                    Button("Messages précédents") { scroll.stuck = false; first = entries[max(0, start - shown)].id }
                        .buttonStyle(SecondaryButton())
                }
                ForEach(entries[start...]) { entry in
                    switch entry.content {
                    case .item(let item): ItemView(sessionId: id, item: item).equatable()
                    case .work(let thinking, let tools): WorkLine(sessionId: id, thinking: thinking, tools: tools).equatable()
                    }
                }
                ForEach(timeline.pending.filter { !store.decided.contains($0.requestId) }) { p in
                    if p.plan != nil { Button("Voir le plan") { sheet = .plan }.buttonStyle(SecondaryButton()) }
                    else { PermissionCard(sessionId: id, permission: p) }
                }
                if store.openAsk(id) != nil {
                    HStack(spacing: 10) {
                        Circle().fill(Color.accentText).frame(width: 8, height: 8).accessibilityHidden(true)
                        Text("Attend ta réponse").font(.subheadline.weight(.semibold)).foregroundStyle(Color.accentText)
                    }
                }
                if session?.status == "running" { WorkingLine(since: timeline.turnStart, doing: session?.doing ?? "think") }
                if let tasks = session?.tasks, !tasks.isEmpty { TasksLine(tasks: tasks, fixed: session?.status == "running") }
                if session?.outside == true, session?.waits == true, timeline.asks.isEmpty, timeline.pending.isEmpty {
                    // La demande est à son écran sans que HUD sache la lire : mieux vaut le dire qu'inventer des boutons.
                    Text("Il attend une réponse que HUD ne sait pas lire : donne-la dans l'app Claude.").font(.subheadline).foregroundStyle(Color.accentText)
                }
                // Le repère de fin, que l'envoi vise : au bord du bas, un fil court devenait vide avec le clavier ouvert.
                // La marge du bas est dedans : viser le repère mène tout au fond, pas 12 points avant.
                Color.clear.frame(height: 12).id(Int.max)
            }
            .padding(.top, 12)
            .scrollTargetLayout()
        }
        .scrollPosition($position)
        // Le centrage est une marge, pas du contenu : centré dans ce qui défile, un saut vers une ligne
        // alignait le fil sur son bord et le glissait de côté (iPad, 24/12).
        .contentMargins(.horizontal, max(20, (wide - 720) / 2), for: .scrollContent)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { wide = $0 }
        // Ce que tu envoies se voit : le fil redescend à ton message et suit la réponse.
        .onChange(of: timeline.items.last { if case .user = $0.content { true } else { false } }?.id) { old, _ in
            if old != nil { scroll.stuck = true; position.scrollTo(id: Int.max, anchor: .bottom) }
        }
        // Ce qui arrive pendant qu'on est en bas se suit : après un saut, la vue ne le faisait plus seule et la réponse
        // passait sous la saisie. Un doigt qui remonte le fil la libère.
        .onScrollPhaseChange { _, phase, context in
            let g = context.geometry
            scroll.scrolling = (phase == .interacting || phase == .decelerating)
            if phase == .interacting {
                scroll.stuck = false
                if start > 0, first == nil, start < entries.count { first = entries[start].id }
            } else if phase == .idle {
                scroll.stuck = g.contentSize.height + g.contentInsets.bottom - g.visibleRect.maxY < 60
                if scroll.stuck, first != nil { first = nil }
            }
        }
        // Sur l'arrivée d'un événement et non sur la hauteur : réagir à la mise en page se relançait lui-même.
        .onChange(of: timeline.lastSeq) { if scroll.stuck && !scroll.scrolling { position.scrollTo(id: Int.max, anchor: .bottom) } }
        // La file ou la saisie qui grandit mange le bas : on y reste.
        .onScrollGeometryChange(for: CGFloat.self) { $0.contentInsets.bottom } action: { _, _ in if scroll.stuck && !scroll.scrolling { position.scrollTo(id: Int.max, anchor: .bottom) } }
        // La saisie et le clavier couvrent le bas de la zone : ce qu'ils cachent compte dans la distance.
        .onScrollGeometryChange(for: Bool.self) { $0.contentSize.height + $0.contentInsets.bottom - $0.visibleRect.maxY > 240 } action: { _, far in retreat(far) }
        .onScrollTargetVisibilityChange(idType: Int.self, threshold: 0.01) { visible in
            scroll.top = visible.min()
            guard missed else { return }
            let found = previous(timeline.items, above: visible.min())
            if found != earlier { earlier = found }
            // Lue : la demande a reparu à l'écran, une fois la réponse arrivée en entier.
            if session?.working != true, timeline.lastSeq >= session?.lastSeq ?? 0,
               let top = visible.min(), let ask = lastAsk(timeline.items), top <= ask,
               // À la réouverture, l'ancienne place reste affichée un instant : ça n'est pas avoir lu.
               !scroll.stuck || visible.contains(entries.last?.id ?? ask) { missed = false }
        }
        // Partir pendant qu'il répond, c'est ne pas voir la réponse.
        .onChange(of: phase) { _, new in if new == .background, session?.working == true { missed = true } }
        .overlay(alignment: .top) {
            if away, missed, let previous = earlier, previous == lastAsk(timeline.items) {
                Button {
                    scroll.stuck = false
                    if start < entries.count { first = min(entries[start].id, previous) }
                    withAnimation(.snappy) { position.scrollTo(id: previous, anchor: .top) }
                } label: {
                    Label("Message précédent", systemImage: "arrow.up").font(.subheadline.weight(.medium)).padding(.horizontal, 18).frame(height: 44).contentShape(.capsule)
                }
                .buttonStyle(.plain)
                .glassEffect(.regular.interactive(), in: .capsule)
                .padding(.top, 8)
            }
        }
        .overlay { if timeline.items.isEmpty, timeline.pending.isEmpty, timeline.asks.isEmpty, session?.status == "idle", session?.lastSeq == 0 { EmptyScreen(phrase: "Écris-lui, il commence.") } }
        .environment(\.pictureLoaded, PictureLoadedAction(id: id) { if scroll.stuck { position.scrollTo(id: Int.max, anchor: .bottom) } })
        .environment(\.showPanel, ShowPanelAction(id: id) { opened.wrappedValue = $0 })
        .environment(\.shellSession, session?.kind == "chat" ? nil : id)
        .environment(\.openLink, OpenLinkAction(id: id) { openLink($0) })
        // Avant la saisie dans l'ordre : le bouton se pose juste au-dessus d'elle.
        .overlay(alignment: .bottom) {
            if away {
                Button {
                    toBottom()
                } label: {
                    // Toute la pastille se touche, pas seulement le tracé de la flèche.
                    Image(systemName: "arrow.down").font(.body.weight(.semibold)).frame(width: 44, height: 44).contentShape(.circle)
                }
                .buttonStyle(.plain)
                .glassEffect(.regular.interactive(), in: .circle)
                .accessibilityLabel("Aller en bas")
                .padding(.bottom, 8)
            }
        }
        .defaultScrollAnchor(.bottom)
        .scrollBounceBehavior(.always)
        .scrollDismissesKeyboard(.immediately)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            ThreadFooter(id: id, suggestion: timeline.suggestion, sheet: $sheet, queuedOpen: $queuedOpen, focusBump: focusBump)
        }
        .safeAreaInset(edge: .top, spacing: 0) { Unreachable().background(Color.ground.opacity(0.94)) }
        .ground()
        .navigationTitle(session.map(store.label) ?? "")
        .navigationBarTitleDisplayMode(.inline)
        // iPhone : le titre suit le « retour » ; iPad : il est au centre.
        .toolbarRole(pad == nil ? .editor : .automatic)
        .toolbar(.hidden, for: .tabBar)
        .navigationSubtitle(subtitle(session))
        .toolbar {
            if let pad, !pad.docked {
                ToolbarItem(placement: .topBarLeading) { Button("Liste", systemImage: "sidebar.left") { pad.toggleSidebar() }.fontWeight(.light).foregroundStyle(Color.ink) }
            }
            ToolbarItemGroup(placement: .topBarTrailing) {
                SwapButton(sessionId: id)
                Button { if pad == nil { sheet = .usage } else { usageShown = true } } label: {
                    // Pas encore relevée : un rond vide, jamais un « 0 » qui mentirait.
                    let shownQuota = quota ?? accounts.cachedUsage(for: session)
                    let shownUsed = used ?? shownQuota?.limits.headline.map { min(1, max(0, $0.used / 100)) }
                    Ring(part: shownUsed ?? 0, numbered: pad == nil && shownUsed != nil, provider: session?.provider)
                }
                .accessibilityLabel("Consommation")
                // À l'iPad : accrochée au rond, entière sans défiler.
                .popover(isPresented: $usageShown, arrowEdge: .top) {
                    UsagePopover(sessionId: id, context: timeline.context, seed: quota ?? accounts.cachedUsage(for: session))
                    .presentationBackground(Color.card)
                }
                if let pad {
                    Button("Panneau", systemImage: "sidebar.right") { withAnimation(PadState.motion) { pad.panel = pad.panel == nil ? .follow : nil } }.fontWeight(.light)
                        .foregroundStyle(pad.panel == nil ? Color.ink : .amber)
                    Menu("Plus d'actions", systemImage: "ellipsis") {
                        SessionPanelMenu(sessionId: id, panel: opened)
                        if session?.kind != "chat" { Button("Réglages de l'agent", systemImage: "slider.horizontal.3") { sheet = .agent } }
                        Button("Renommer", systemImage: "pencil") { rename() }
                        Button("Archiver", systemImage: "archivebox") { archive() }
                        Menu("Plus", systemImage: "ellipsis.circle") {
                            let pinned = session?.pinned == true
                            Button(pinned ? "Désépingler" : "Épingler", systemImage: pinned ? "pin.slash" : "pin") { store.patch(id, "pinned", .flag(!pinned)) }
                            Button("Supprimer", systemImage: "trash", role: .destructive) { deleting = true }
                        }
                    }
                } else {
                    PopMenu(items: menu, onOpen: measure) { Image(systemName: "ellipsis") }
                        .accessibilityLabel("Plus d'actions")
                }
            }
        }
        .fullScreenCover(item: $page) { PageView(page: $0) }
        .modifier(SessionDialogs(id: id, renaming: $renaming, title: $title, deleting: $deleting))
        .sheet(item: $sheet) { which in
            switch which {
            case .model: ModelSheet(sessionId: id)
            case .mode: ModeSheet(sessionId: id)
            case .agent:
                if let s = store.session(id) { AgentSettingsSheet(path: s.worktree?.origin ?? s.cwd) }
            case .usage:
                SessionUsageSheet(sessionId: id, context: timeline.context, seed: quota ?? accounts.cachedUsage(for: store.session(id)))
            case .plan:
                if let plan { PlanSheet(sessionId: id, permission: plan) { focusBump += 1 } }
            }
        }
        .sheet(item: $panel) { SessionPanelView(sessionId: id, panel: $0) }
        .sheet(item: $queuedOpen) { QueuedSheet(sessionId: id, ref: $0) }
        .onAppear {
            store.look(id)
            if store.held == id { missed = true } // elle était à lire
        }
        // Le rond dit la limite la plus remplie du forfait, comme sur le Mac ; relue à chaque tour.
        .task(id: session?.status) {
            await gauge()
            measure()
        }
        .onDisappear { store.leave(id) }
        // Un plan qui arrive se présente de lui-même.
        .onChange(of: plan?.requestId) { _, new in if new != nil { sheet = .plan } else if sheet == .plan { sheet = nil } }
    }

    /// On s'éloigne du bas. Une longue réponse tient en un seul bloc : remonter dedans ne change pas ce qui
    /// est visible, le message précédent se cherche donc ici.
    private func retreat(_ far: Bool) {
        away = far
        if far, missed { earlier = previous(store.timelines[id]?.items ?? [], above: scroll.top) }
    }

    /// La flèche : tout en bas, d'un toucher.
    private func toBottom() {
        scroll.stuck = true
        first = nil
        withAnimation(.snappy) { position.scrollTo(id: Int.max, anchor: .bottom) }
    }

    /// Le compte Claude de l'agent, toujours sous son nom quand il en existe plusieurs.
    private func accountLine(_ session: Session?) -> String {
        guard let session, let seen = Accounts.seen(session, among: accounts.book?.profiles ?? []), seen.several else { return "" }
        return seen.next.map { "\(seen.name) → \($0)" } ?? seen.name
    }

    /// Sous le titre : le dossier à l'iPad, et le compte.
    private func subtitle(_ session: Session?) -> String {
        let parts: [String] = [pad == nil ? "" : place(session), accountLine(session)]
        return parts.filter { !$0.isEmpty }.joined(separator: " · ")
    }

    private func lastAsk(_ items: [Item]) -> Int? {
        items.last { if case .user = $0.content { true } else { false } }?.id
    }

    /// Le dernier message de l'humain au-dessus de ce que l'écran montre.
    private func previous(_ items: [Item], above top: Int?) -> Int? {
        guard let top else { return nil }
        return items.last { item in
            if case .user = item.content { item.id < top } else { false }
        }?.id
    }

    private func gauge() async {
        let session = store.session(id)
        if let cached = accounts.cachedUsage(for: session) {
            quota = cached
            used = cached.limits.headline.map { min(1, max(0, $0.used / 100)) }
            if accounts.isFresh(cached) { return }
        }
        guard let client = store.client, let usage = try? await client.planUsage(session: id) else { return }
        accounts.remember(usage, for: session)
        quota = usage.providers?[session?.provider ?? "claude"] ?? usage
        let limits = quota?.limits ?? []
        used = limits.headline.map { min(1, max(0, $0.used / 100)) }
    }

    private func openLink(_ url: URL) {
        // Une page que l'agent a publiée s'ouvre ici, depuis son fichier : sans compte claude.ai.
        if url.host() == "claude.ai", url.pathComponents.contains("artifact") {
            Task {
                if let found = (try? await store.client?.pages())?.published(url) { page = found }
                else { await UIApplication.shared.open(url) }
            }
            return
        }
        if let path = url.isFileURL ? url.path : FileLink.path(url) {
            if let artifactPath = Timeline.antigravityArtifactPath(path) {
                let name = SessionFile.baseName(path)
                page = PageEntry(sessionId: id, path: artifactPath, name: name, title: nil, updatedAt: Date().timeIntervalSince1970 * 1000, url: nil)
                return
            }
            store.fileToOpen[id] = path
            opened.wrappedValue = .files
            return
        }
        Task { await UIApplication.shared.open(url) }
    }

    private func rename() {
        title = store.session(id)?.title ?? ""
        renaming = true
    }

    private func archive() {
        store.patch(id, "archived", .flag(true))
        store.path.removeAll()
        store.chatPath.removeAll()
    }

    private func measure() {
        guard store.session(id)?.kind != "chat", let client = store.client else { return }
        Task {
            let git = try? await client.sessionGit(id)
            changes = git.flatMap { $0.repo && ($0.added > 0 || $0.removed > 0) ? ($0.added, $0.removed) : nil }
        }
    }

    /// Le menu « … » de l'iPhone. Le contexte n'y est pas : il est dans le rond.
    private func menu() -> [[PopItem]] {
        let session = store.session(id)
        var look = [PopItem(title: "Suivi") { panel = .follow }]
        if session?.kind != "chat" {
            let badge = changes.map { Text("\(Text("+\($0.added) ").foregroundStyle(Color.ok))\(Text("−\($0.removed)").foregroundStyle(Color.bad))") }
            look += [
                PopItem(title: "Fichiers") { panel = .files },
                PopItem(title: "Fichiers modifiés", badge: badge) { panel = .changes },
                PopItem(title: "Terminal") { panel = .terminal },
            ]
        }
        var sessionItems = [PopItem(title: "Réglages de la session") { panel = .settings }]
        if session?.kind != "chat" { sessionItems.append(PopItem(title: "Réglages de l'agent") { sheet = .agent }) }
        if session?.provider == "claude" {
            sessionItems.append(PopItem(title: "Accès à distance (Claude)") { panel = .remote })
        }
        let paused = store.queue(id).paused
        sessionItems += [
            PopItem(title: paused ? "Reprendre la file" : "Mettre la file en pause") { store.queuePause(id, !paused) },
            PopItem(title: "Exporter la conversation") { panel = .export },
            PopItem(title: "Vider la conversation") { panel = .clear },
        ]
        if session?.kind != "chat" { sessionItems.append(PopItem(title: "Redémarrer l'agent") { panel = .restart }) }
        sessionItems += [
            PopItem(title: "Fermer la session", role: .destructive) { panel = .close },
        ]
        let pinned = session?.pinned == true
        let more = [
            PopItem(title: pinned ? "Désépingler" : "Épingler") { store.patch(id, "pinned", .flag(!pinned)) },
            PopItem(title: "Supprimer", role: .destructive) { deleting = true },
        ]
        return [
            look,
            [PopItem(title: "Renommer") { rename() },
             PopItem(title: "Session", children: sessionItems),
             PopItem(title: "Plus", children: more)],
            [PopItem(title: "Archiver") { archive() }],
        ]
    }

    private func place(_ session: Session?) -> String {
        guard let session, session.kind != "chat" else { return "" }
        let at = Listing.place(session.worktree?.origin ?? session.cwd, projects: store.projects)
        return [at.group, at.label].filter { !$0.isEmpty && $0 != store.label(session) }.joined(separator: " · ")
    }
}

struct Ring: View {
    let part: Double
    /** Le pourcentage au centre : le rond dit quelque chose. */
    var numbered = false
    var provider: String?

    private var percent: Int { Int((part * 100).rounded()) }
    /// Couleur du fournisseur (orange Claude, bleu Gemini) ; rouge dès 90 %.
    private var tone: Color {
        if percent >= 90 { return Color(red: 0.937, green: 0.267, blue: 0.267) }
        if let provider { return Color.providerTone(provider) }
        return percent >= 70 ? Color(red: 0.961, green: 0.620, blue: 0.043) : Color(red: 0.133, green: 0.773, blue: 0.369)
    }

    var body: some View {
        ZStack {
            Circle().stroke(Color.muted.opacity(numbered ? 0.25 : 0.4), lineWidth: 2.5)
            Circle().trim(from: 0, to: part).stroke(tone, style: .init(lineWidth: 2.5, lineCap: .round)).rotationEffect(.degrees(-90))
            if numbered { Text("\(percent)").font(.system(size: 10, weight: .semibold)).monospacedDigit().foregroundStyle(percent >= 90 ? tone : Color.ink) }
        }
        .frame(width: numbered ? 28 : 18, height: numbered ? 28 : 18)
        .accessibilityValue("\(percent) %")
    }
}

/// Le fil : la réflexion et les actions qui se suivent tiennent en une ligne.
struct Entry: Identifiable {
    enum Content {
        case item(Item)
        case work([String], [Tool])
    }
    var id: Int
    var content: Content

    @MainActor private static var cache: [String: (seq: Int, count: Int, entries: [Entry])] = [:]

    @MainActor static func cached(sessionId: String, lastSeq: Int, items: [Item]) -> [Entry] {
        if let hit = cache[sessionId], hit.seq == lastSeq, hit.count == items.count { return hit.entries }
        let grouped = group(items)
        if cache.count > 12 { cache.removeAll(keepingCapacity: true) }
        cache[sessionId] = (lastSeq, items.count, grouped)
        return grouped
    }

    static func group(_ items: [Item]) -> [Entry] {
        var out: [Entry] = []
        for item in items {
            var thinking: [String] = [], tools: [Tool] = []
            switch item.content {
            case .thinking(let t): thinking = [t]
            case .tools(let t): tools = t
            default:
                out.append(Entry(id: item.id, content: .item(item)))
                continue
            }
            if let last = out.last, case .work(let a, let b) = last.content {
                out[out.count - 1].content = .work(a + thinking, b + tools)
            } else {
                out.append(Entry(id: item.id, content: .work(thinking, tools)))
            }
        }
        return out
    }
}

struct WorkLine: View, Equatable {
    let sessionId: String
    let thinking: [String]
    let tools: [Tool]
    @Environment(\.openLink) private var openLink

    nonisolated static func == (lhs: Self, rhs: Self) -> Bool {
        lhs.sessionId == rhs.sessionId && lhs.thinking == rhs.thinking && lhs.tools == rhs.tools
    }

    /// Les pages écrites pendant ce travail, chacune une fois.
    private var pages: [String] {
        var seen: Set<String> = []
        return tools.filter(\.isPage).compactMap(\.path).filter { seen.insert($0).inserted }
    }

    /// Les pages mises en ligne, chacune une fois, sous son dernier titre.
    private var artifacts: [Artifact] {
        var out: [Artifact] = []
        for a in tools.compactMap(\.artifact) {
            if let i = out.firstIndex(where: { $0.url == a.url }) { out[i] = a } else { out.append(a) }
        }
        return out
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            fold
            let images = tools.filter(\.showsImage).map(\.id)
            if !images.isEmpty { ImageMosaic(sessionId: sessionId, sources: images.map { "tool-image/\($0)" }) }
            ForEach(artifacts, id: \.url) { a in ArtifactCard(artifact: a) { openLink?(a.url) } }
            ForEach(pages, id: \.self) { path in
                Button { if let url = FileLink.url(path) { openLink?(url) } } label: {
                    Text("\(SessionFile.baseName(path))\(Text(" · Aperçu").foregroundStyle(Color.accentText))").font(.subheadline)
                        .padding(.horizontal, 16).frame(minHeight: 44).background(Color.card, in: .capsule).contentShape(.capsule)
                }
                .buttonStyle(.plain).hoverEffect()
            }
        }
    }

    private var fold: some View {
        let badge = Timeline.changes(tools).map { Text("\(Text("+\($0.added)").foregroundStyle(Color.ok))\(Text(" −\($0.removed)").foregroundStyle(Color.bad))") }
        return Fold(title: Timeline.recap(thinking: !thinking.isEmpty, tools: tools), badge: badge) {
            VStack(alignment: .leading, spacing: 8) {
                ForEach(Array(thinking.enumerated()), id: \.offset) { _, text in Text(text).font(.footnote).foregroundStyle(Color.muted) }
                ForEach(tools) { ToolLine(tool: $0) }
            }
        }
    }
}

struct ToolLine: View {
    let tool: Tool
    @Environment(\.showPanel) private var show

    var body: some View {
        // Un fichier modifié montre ses différences.
        if tool.kind == "edit", tool.status == "completed", let show {
            Button { show(.changes) } label: { line.contentShape(.rect) }.buttonStyle(.plain).accessibilityHint("Montre les fichiers modifiés")
        } else { line }
    }

    private var line: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Image(systemName: tool.status == "failed" ? "xmark" : tool.status == "completed" ? "checkmark" : "circle.dotted").foregroundStyle(tool.status == "failed" ? Color.bad : Color.muted)
            Text(tool.title).lineLimit(3)
        }
        .font(.footnote.monospaced()).foregroundStyle(Color.muted)
    }
}

/// Les images d'un même message, ou d'un même travail, rassemblées : quatre vignettes au plus, toutes au toucher.
struct ImageMosaic: View {
    let sessionId: String
    /** Ce qui suit « api/sessions/<id>/ » : une pièce jointe, ou l'image d'un geste. */
    let sources: [String]
    var tile = CGSize(width: 130, height: 120)
    @Environment(Store.self) private var store
    @Environment(\.pictureLoaded) private var loaded
    @State private var images: [String: UIImage] = [:]
    @State private var zoomed: Int?

    private var maxPixel: CGFloat { max(tile.width, tile.height) * 3 }
    private func cacheKey(_ source: String) -> String { "\(sessionId)/\(source)#\(Int(maxPixel))" }

    var body: some View {
        // On n'affiche que les images réellement chargées (jamais de cases grises dont le décompte baisse avant de disparaître).
        let pairs: [(String, UIImage)] = sources.compactMap { s in
            if let img = images[s] ?? ImageCache.shared.image(for: cacheKey(s)) { return (s, img) }
            return nil
        }
        let found = pairs.map(\.1)
        Group {
            if !pairs.isEmpty {
                let columns = pairs.count > 1 ? 2 : 1
                LazyVGrid(columns: Array(repeating: GridItem(.fixed(tile.width), spacing: 6), count: columns), spacing: 6) {
                    ForEach(Array(pairs.prefix(4).enumerated()), id: \.element.0) { n, pair in
                        Button { zoomed = n } label: {
                            Color.card.frame(width: tile.width, height: tile.height)
                                .overlay { Image(uiImage: pair.1).resizable().scaledToFill() }
                                .overlay { if n == 3, pairs.count > 4 { ZStack { Color.black.opacity(0.55); Text("+\(pairs.count - 4)").font(.title2.weight(.semibold)).foregroundStyle(.white) } } }
                                .clipShape(.rect(cornerRadius: 14))
                                .contentShape(.rect)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Image \(n + 1) sur \(pairs.count)")
                    }
                }
                .fixedSize(horizontal: true, vertical: false)
            }
        }
        .fullScreenCover(item: Binding(get: { zoomed.map(Zoom.init) }, set: { zoomed = $0?.id })) { SessionImageViewer(images: found, index: $0.id) }
        .task(id: sources) {
            guard let client = store.client else { return }
            let px = maxPixel
            var toFetch: [(String, String)] = []
            for source in sources {
                let key = cacheKey(source)
                if let cached = ImageCache.shared.image(for: key) {
                    images[source] = cached
                } else if !ImageCache.shared.isMissing(key) {
                    toFetch.append((source, key))
                }
            }
            guard !toFetch.isEmpty else { return }
            await withTaskGroup(of: (String, String, UIImage?).self) { group in
                for (source, key) in toFetch {
                    group.addTask {
                        guard let data = try? await client.data(client.request("api/sessions/\(sessionId)/\(source)")),
                              let image = await ImageCache.decode(data, maxPixel: px) else {
                            return (source, key, nil)
                        }
                        return (source, key, image)
                    }
                }
                for await (source, key, image) in group {
                    if let image {
                        ImageCache.shared.store(image, for: key)
                        images[source] = image
                    } else if !Task.isCancelled {
                        ImageCache.shared.markMissing(key)
                    }
                }
            }
            loaded?()
        }
    }

    private struct Zoom: Identifiable { let id: Int }
}

/// Une page que l'agent a mise en ligne : sa carte, comme dans l'app Claude.
struct ArtifactCard: View {
    let artifact: Artifact
    let open: () -> Void

    var body: some View {
        Button(action: open) {
            HStack(spacing: 12) {
                Image(systemName: "doc.richtext").font(.title3).foregroundStyle(Color.accentText)
                    .frame(width: 44, height: 44).background(Color.raised, in: .rect(cornerRadius: 10))
                VStack(alignment: .leading, spacing: 2) {
                    Text(artifact.title).font(.subheadline.weight(.semibold)).lineLimit(2)
                    Text("Artefact").font(.footnote).foregroundStyle(Color.muted)
                }
                .multilineTextAlignment(.leading)
                Spacer(minLength: 0)
                Image(systemName: "chevron.right").font(.footnote).foregroundStyle(Color.muted)
            }
            .padding(10)
            .background(Color.card, in: .rect(cornerRadius: 18))
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Artefact : \(artifact.title)")
    }
}

/// Le logo de HUD qui travaille, et depuis combien de temps.
struct WorkingLine: View {
    let since: Double?
    var doing = "think"

    var body: some View {
        CalmActivity(kind: doing) { doing in
            TimelineView(.periodic(from: .now, by: 1)) { clock in
                HStack(spacing: 10) {
                    ActivityGlyph(kind: doing, size: 22).accessibilityHidden(true)
                    Text(ActivityGlyph.verb(doing) + "…").font(.subheadline.weight(.semibold)).foregroundStyle(Color.accentText)
                    if let since {
                        let s = max(0, Int(clock.date.timeIntervalSince1970 - since / 1000))
                        Text(s < 60 ? "\(s) s" : "\(s / 60) min \(String(format: "%02d", s % 60))").font(.subheadline).foregroundStyle(Color.muted).monospacedDigit()
                    }
                }
            }
        }
    }
}

/// Ce qui tourne en fond, comme le « 1 running task » de l'app Claude : une ligne, puis le détail.
struct TasksLine: View {
    let tasks: [Session.Running]
    var fixed = false
    @State private var shown = false

    private var onlyServe: Bool { tasks.allSatisfy { $0.kind == "serve" } }
    private var label: String {
        if onlyServe { return tasks.count == 1 ? "1 page servie" : "\(tasks.count) pages servies" }
        return tasks.count == 1 ? "1 tâche de fond" : "\(tasks.count) tâches de fond"
    }

    var body: some View {
        Button { shown = true } label: {
            HStack(spacing: 10) {
                ActivityGlyph(kind: onlyServe ? "serve" : "task", size: 20, fixed: fixed).accessibilityHidden(true)
                Text(label).font(.subheadline)
                Image(systemName: "chevron.right").font(.caption)
            }
            .foregroundStyle(Color.muted)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .sheet(isPresented: $shown) {
            CompactSheet(title: onlyServe ? "Pages servies" : "Tâches de fond", expandable: true, maxCompactHeight: 360) {
                TimelineView(.periodic(from: .now, by: 1)) { clock in
                    VStack(spacing: 8) {
                        ForEach(tasks) { task in
                            HStack(spacing: 12) {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(task.title)
                                        .font(.system(size: 14.5, weight: .semibold))
                                        .foregroundStyle(Color.ink)
                                        .lineLimit(1)
                                    Text((task.kind == "agent" ? "Sous-agent" : task.kind == "serve" ? "Page servie" : "Programme") + " · " + Self.spent(clock.date.timeIntervalSince1970 - task.since / 1000))
                                        .font(.caption)
                                        .foregroundStyle(Color.muted)
                                        .monospacedDigit()
                                }
                                Spacer(minLength: 8)
                                Circle()
                                    .fill(task.kind == "serve" ? Color.ok : Color.amber)
                                    .frame(width: 7, height: 7)
                            }
                            .padding(.vertical, 10)
                            .padding(.horizontal, 12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(Color.card, in: .rect(cornerRadius: 13))
                        }
                    }
                }
            }
        }
    }

    static func spent(_ seconds: Double) -> String {
        let s = max(0, Int(seconds))
        if s < 60 { return "\(s) s" }
        return s < 3600 ? "\(s / 60) min \(String(format: "%02d", s % 60))" : "\(s / 3600) h \(String(format: "%02d", s / 60 % 60))"
    }
}

struct Bubble: View, Equatable {
    let text: String
    @State private var open = false

    nonisolated static func == (lhs: Self, rhs: Self) -> Bool { lhs.text == rhs.text }

    /// Plus de six lignes, à vue de nez : une ligne tient une soixantaine de signes.
    private var long: Bool { text.split(separator: "\n", omittingEmptySubsequences: false).reduce(0) { $0 + 1 + $1.count / 60 } > 8 }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            SelectableText(text: MarkdownCache.shared.plain(text), lines: long && !open ? 6 : 0, whole: text)
            if long {
                Button(open ? "Afficher moins" : "Afficher tout") { withAnimation(.snappy) { open.toggle() } }
                    .buttonStyle(.plain).font(.subheadline).foregroundStyle(Color.muted)
            }
        }
        .padding(.horizontal, 16).padding(.vertical, 11).background(Color.card, in: .rect(cornerRadius: 22))
    }
}

struct ItemView: View, Equatable {
    let sessionId: String
    let item: Item

    nonisolated static func == (lhs: Self, rhs: Self) -> Bool { lhs.sessionId == rhs.sessionId && lhs.item == rhs.item }

    var body: some View {
        switch item.content {
        case .user(let text, let attachments):
            VStack(alignment: .trailing, spacing: 6) {
                if attachments.count > 1 { ImageMosaic(sessionId: sessionId, sources: attachments.map { "attachments/\($0)" }, tile: CGSize(width: 108, height: 108)) }
                else if let one = attachments.first { RemoteImage(sessionId: sessionId, name: one) }
                if !text.isEmpty { Bubble(text: text).equatable() }
            }
            .frame(maxWidth: .infinity, alignment: .trailing)
            .padding(.leading, 40)
        case .assistant(let text):
            MarkdownView(text: text).equatable().textSelection(.enabled) // les tableaux et le code
        // Le travail est regroupé par « Entry ».
        case .thinking, .tools: EmptyView()
        case .answered(let list):
            VStack(alignment: .leading, spacing: 10) {
                Text("Question").font(.caption).foregroundStyle(Color.muted)
                ForEach(Array(list.enumerated()), id: \.offset) { _, one in
                    VStack(alignment: .leading, spacing: 2) {
                        Text(one.question).foregroundStyle(Color.muted)
                        Text(one.answer)
                    }
                    .font(.subheadline)
                }
            }
            .card()
        case .notice(let text):
            Fold(title: "Avis") { Text(text.prefix(2000)).font(.footnote).foregroundStyle(Color.muted) }
        case .mark(let text):
            Text(text).font(.footnote).foregroundStyle(Color.muted).multilineTextAlignment(.center).frame(maxWidth: .infinity)
        case .error(let message):
            Text(message).font(.subheadline).foregroundStyle(Color.bad)
        }
    }
}

struct Fold<Content: View>: View {
    let title: String
    /** Après le titre : les lignes ajoutées et retirées. */
    var badge: Text?
    @ViewBuilder var content: Content
    @State private var open = false

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Button { withAnimation(.snappy) { open.toggle() } } label: {
                HStack(spacing: 6) {
                    Text(title).multilineTextAlignment(.leading)
                    badge
                    Image(systemName: "chevron.right").font(.caption2.weight(.semibold)).rotationEffect(.degrees(open ? 90 : 0))
                }
                .font(.subheadline).foregroundStyle(Color.muted).contentShape(.rect)
            }
            .buttonStyle(.plain)
            if open { content.padding(.leading, 8) }
        }
    }
}

/// Un fichier nommé dans un texte, sous forme de lien : le fil l'ouvre dans « Fichiers ».
enum FileLink {
    static func url(_ path: String) -> URL? {
        var parts = URLComponents()
        parts.scheme = "hud-fichier"
        parts.host = "ouvrir"
        parts.queryItems = [.init(name: "chemin", value: path)]
        return parts.url
    }

    static func path(_ url: URL) -> String? {
        switch url.scheme {
        case "hud-fichier": URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first?.value
        // « [total](src/total.ts) » : l'agent cite un fichier du projet.
        case nil, "file": url.path(percentEncoded: false).isEmpty ? nil : url.path(percentEncoded: false)
        default: nil
        }
    }
}

struct ShowPanelAction: Equatable {
    let id: String
    let run: @MainActor (SessionPanel) -> Void
    @MainActor func callAsFunction(_ panel: SessionPanel) { run(panel) }
    nonisolated static func == (lhs: Self, rhs: Self) -> Bool { lhs.id == rhs.id }
}

struct PictureLoadedAction: Equatable {
    let id: String
    let run: @MainActor () -> Void
    @MainActor func callAsFunction() { run() }
    nonisolated static func == (lhs: Self, rhs: Self) -> Bool { lhs.id == rhs.id }
}

/// Remplace `OpenURLAction` (non `Equatable`, qui invalidait les 60+ `UITextView` du fil à chaque mise à jour).
struct OpenLinkAction: Equatable {
    let id: String
    let run: @MainActor (URL) -> Void
    @MainActor func callAsFunction(_ url: URL) { run(url) }
    nonisolated static func == (lhs: Self, rhs: Self) -> Bool { lhs.id == rhs.id }
}

extension EnvironmentValues {
    /// Ouvre un panneau de la session depuis une ligne de son fil ; absent ailleurs.
    @Entry var showPanel: ShowPanelAction?
    /** Une image est arrivée et a pu allonger le fil : en bas, on y reste. */
    @Entry var pictureLoaded: PictureLoadedAction?
    /// Ouvre un lien (artefact, fichier, web) sans invalider les cellules `Equatable`.
    @Entry var openLink: OpenLinkAction?
    /// Posé par le fil : la session où une commande peut s'écrire.
    @Entry var shellSession: String?
}

/// Cache mémoire des messages mis en forme : évite de relire le Markdown et reconstruire
/// les `NSAttributedString` de tout le fil à chaque pas de défilement.
@MainActor
private final class MarkdownCache {
    static let shared = MarkdownCache()

    enum RenderedPart {
        case prose(NSAttributedString)
        case code(String, String)
        case table([[String]])
        case quote(NSAttributedString, String)
    }

    final class Entry: NSObject {
        let whole: String
        let parts: [RenderedPart]
        init(whole: String, parts: [RenderedPart]) {
            self.whole = whole
            self.parts = parts
        }
    }

    private let rendered = NSCache<NSString, Entry>()
    private let plainTexts = NSCache<NSString, NSAttributedString>()

    private init() {
        rendered.countLimit = 250
        plainTexts.countLimit = 250
    }

    func plain(_ text: String) -> NSAttributedString {
        let key = text as NSString
        if let hit = plainTexts.object(forKey: key) { return hit }
        let made = NSAttributedString.plain(text)
        plainTexts.setObject(made, forKey: key)
        return made
    }

    func render(_ text: String, linkFiles: Bool) -> Entry {
        let key = ((linkFiles ? "1:" : "0:") + text) as NSString
        if let hit = rendered.object(forKey: key) { return hit }
        let grouped = Markdown.blocks(text).reduce(into: [MarkdownGroup]()) { out, block in
            switch block {
            case .code, .table, .quote: out.append(.other(block))
            default:
                if case .prose(let before) = out.last { out[out.count - 1] = .prose(before + [block]) }
                else { out.append(.prose([block])) }
            }
        }
        let parts: [RenderedPart] = grouped.compactMap { group in
            switch group {
            case .prose(let blocks): .prose(Self.prose(blocks, linkFiles: linkFiles))
            case .other(.code(let lang, let code)): .code(lang, code)
            case .other(.table(let rows)): .table(rows)
            case .other(.quote(let quoted)): .quote(Self.prose([.paragraph(quoted)], linkFiles: linkFiles), Markdown.plain(quoted))
            case .other: nil
            }
        }
        let entry = Entry(whole: Markdown.plain(text), parts: parts)
        rendered.setObject(entry, forKey: key)
        return entry
    }

    private enum MarkdownGroup { case prose([Markdown.Block]), other(Markdown.Block) }

    static func linked(_ s: String, linkFiles: Bool) -> AttributedString {
        var out = AttributedString(linking: s)
        guard linkFiles else { return out }
        for run in out.runs {
            let file: URL? = if let link = run.link { FileLink.path(link) == nil ? nil : link }
            else if run.inlinePresentationIntent?.contains(.code) == true { Markdown.file(String(out[run.range].characters)).flatMap(FileLink.url) }
            else { nil }
            guard let file else { continue }
            out[run.range].link = file
            out[run.range].foregroundColor = Color.ink
            out[run.range].underlineStyle = .init(pattern: .dot)
        }
        return out
    }

    private static func prose(_ blocks: [Markdown.Block], linkFiles: Bool) -> NSAttributedString {
        let out = NSMutableAttributedString()
        for (i, block) in blocks.enumerated() {
            let paragraph = NSMutableParagraphStyle()
            paragraph.paragraphSpacingBefore = i > 0 ? 10 : 0
            var font = UIFont.preferredFont(forTextStyle: .body)
            let line: NSMutableAttributedString
            switch block {
            case .heading(let level, let h):
                if level < 3 { font = UIFont.preferredFont(forTextStyle: .title3).adding(.traitBold) }
                else { font = UIFont.preferredFont(forTextStyle: .headline) }
                line = NSMutableAttributedString(attributedString: .rich(linked(h, linkFiles: linkFiles), font: font))
            case .bullet(let b):
                line = NSMutableAttributedString(attributedString: .rich(linked("•\t" + b, linkFiles: linkFiles), font: font))
                paragraph.tabStops = [NSTextTab(textAlignment: .left, location: 18)]
                paragraph.headIndent = 18
            case .paragraph(let p):
                line = NSMutableAttributedString(attributedString: .rich(linked(p, linkFiles: linkFiles), font: font))
            default: continue
            }
            if i > 0 { out.append(NSAttributedString(string: "\n", attributes: [.font: font])) }
            // Les retours à la ligne d'un même paragraphe ne prennent pas l'espace entre blocs.
            line.mutableString.replaceOccurrences(of: "\n", with: "\u{2028}", range: NSRange(location: 0, length: line.length))
            line.addAttribute(.paragraphStyle, value: paragraph, range: NSRange(location: 0, length: line.length))
            out.append(line)
        }
        return out
    }
}

struct MarkdownView: View, Equatable {
    let text: String
    @Environment(\.showPanel) private var show

    nonisolated static func == (lhs: Self, rhs: Self) -> Bool { lhs.text == rhs.text }

    var body: some View {
        let rendered = MarkdownCache.shared.render(text, linkFiles: show != nil)
        VStack(alignment: .leading, spacing: 10) {
            ForEach(Array(rendered.parts.enumerated()), id: \.offset) { _, part in
                switch part {
                case .prose(let attributed): SelectableText(text: attributed, whole: rendered.whole)
                case .code(let lang, let code): CodeBlock(lang: lang, code: code)
                case .table(let rows): table(rows)
                case .quote(let attributed, let copy): QuoteBlock(text: attributed, copy: copy, whole: rendered.whole)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func table(_ rows: [[String]]) -> some View {
        let wide = rows.map(\.count).max() ?? 0
        return ScrollView(.horizontal) {
            Grid(alignment: .topLeading, horizontalSpacing: 20, verticalSpacing: 0) {
                ForEach(Array(rows.enumerated()), id: \.offset) { i, row in
                    if i > 0 { Divider().gridCellUnsizedAxes(.horizontal) }
                    GridRow {
                        ForEach(0..<wide, id: \.self) { c in
                            inline(c < row.count ? row[c] : "")
                                .font(.subheadline.weight(i == 0 ? .semibold : .regular))
                                .frame(maxWidth: 280, alignment: .leading)
                                .fixedSize(horizontal: false, vertical: true)
                                .padding(.vertical, 8)
                        }
                    }
                }
            }
            .padding(.horizontal, 14).padding(.vertical, 4)
        }
        .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
        .background(Color.card, in: .rect(cornerRadius: 12))
    }

    private func inline(_ s: String) -> Text { Text(MarkdownCache.linked(s, linkFiles: show != nil)) }
}

extension AttributedString {
    /// Le texte d'un agent, ses adresses touchables et soulignées.
    init(linking s: String) {
        self = (try? AttributedString(markdown: s, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(s)
        for run in runs where run.link?.scheme == "https" {
            self[run.range].foregroundColor = Color.accentText
            self[run.range].underlineStyle = .single
        }
    }
}

/// Une citation (un message à passer à quelqu'un, le plus souvent) : à part, et copiée d'un toucher.
private struct QuoteBlock: View {
    let text: NSAttributedString
    let copy: String
    let whole: String
    @State private var copied = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text("Citation").font(.caption).foregroundStyle(Color.muted)
                Spacer()
                Button(copied ? "Copié" : "Copier la citation", systemImage: copied ? "checkmark" : "square.on.square") {
                    UIPasteboard.general.string = copy
                    copied = true
                    Task {
                        try? await Task.sleep(for: .seconds(1.5))
                        copied = false
                    }
                }
                .labelStyle(.iconOnly).buttonStyle(.plain).font(.footnote).foregroundStyle(Color.muted)
                .frame(width: 40, height: 36).contentShape(.rect)
            }
            .padding(.leading, 12)
            SelectableText(text: text, whole: whole).padding(.horizontal, 12).padding(.bottom, 12)
        }
        .background(Color.card, in: .rect(cornerRadius: 12))
    }
}

/// Un texte du fil qu'on sélectionne comme partout sur iOS : appui long, poignées, « Copier »,
/// « Tout sélectionner », et le message entier depuis le même menu. Le `Text` de SwiftUI ne le fait pas.
struct SelectableText: UIViewRepresentable {
    let text: NSAttributedString
    /** 0 : tout ; sinon tronqué à ce nombre de lignes. */
    var lines = 0
    /** Le message entier, à copier d'un geste. */
    var whole: String?
    @Environment(\.openLink) private var openLink

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> UITextView {
        let view = UITextView()
        view.isEditable = false
        view.isScrollEnabled = false
        view.clipsToBounds = true
        view.backgroundColor = .clear
        view.textContainerInset = .zero
        view.textContainer.lineFragmentPadding = 0
        view.linkTextAttributes = [:]
        view.tintColor = UIColor(Color.amber)
        view.delegate = context.coordinator
        view.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        view.accessibilityTraits = .staticText
        return view
    }

    func updateUIView(_ view: UITextView, context: Context) {
        context.coordinator.parent = self
        let linesChanged = context.coordinator.lastLines != lines
        let sameRef = context.coordinator.lastText === text
        let textChanged = !sameRef && !view.attributedText.isEqual(to: text)
        guard linesChanged || textChanged else { return }
        context.coordinator.cachedWidth = -1
        if linesChanged {
            context.coordinator.lastLines = lines
            view.textContainer.maximumNumberOfLines = lines
            view.textContainer.lineBreakMode = lines > 0 ? .byTruncatingTail : .byWordWrapping
        }
        if textChanged {
            context.coordinator.lastText = text
            view.attributedText = text
        }
        view.invalidateIntrinsicContentSize()
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: UITextView, context: Context) -> CGSize? {
        guard let width = proposal.width, width > 0, width < .infinity else { return nil }
        let c = context.coordinator
        if c.cachedWidth == width, c.cachedText === text, c.cachedLines == lines {
            return c.cachedSize
        }
        let size = uiView.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude))
        let fitted = CGSize(width: min(ceil(size.width), width), height: ceil(size.height))
        c.cachedWidth = width
        c.cachedText = text
        c.cachedLines = lines
        c.cachedSize = fitted
        return fitted
    }

    final class Coordinator: NSObject, UITextViewDelegate {
        var parent: SelectableText
        weak var lastText: NSAttributedString?
        var lastLines = -1
        var cachedWidth: CGFloat = -1
        weak var cachedText: NSAttributedString?
        var cachedLines = -1
        var cachedSize: CGSize = .zero
        init(_ parent: SelectableText) { self.parent = parent }

        func textView(_: UITextView, primaryActionFor item: UITextItem, defaultAction: UIAction) -> UIAction? {
            guard case .link(let url) = item.content else { return defaultAction }
            return UIAction { [parent] _ in
                if let openLink = parent.openLink { openLink(url) }
                else { Task { await UIApplication.shared.open(url) } }
            }
        }

        func textView(_: UITextView, editMenuForTextIn _: NSRange, suggestedActions: [UIMenuElement]) -> UIMenu? {
            guard let whole = parent.whole else { return nil }
            return UIMenu(children: suggestedActions + [UIAction(title: "Copier le message") { _ in UIPasteboard.general.string = whole }])
        }
    }
}

extension UIFont {
    func adding(_ traits: UIFontDescriptor.SymbolicTraits) -> UIFont {
        fontDescriptor.withSymbolicTraits(fontDescriptor.symbolicTraits.union(traits)).map { UIFont(descriptor: $0, size: 0) } ?? self
    }
}

extension NSAttributedString {
    static func plain(_ s: String) -> NSAttributedString {
        NSAttributedString(string: s, attributes: [.font: UIFont.preferredFont(forTextStyle: .body), .foregroundColor: UIColor(Color.ink)])
    }

    /// Le gras, l'italique, le code et les liens d'un texte d'agent, dans les polices du système.
    static func rich(_ source: AttributedString, font: UIFont) -> NSAttributedString {
        let out = NSMutableAttributedString()
        for run in source.runs {
            let intent = run.inlinePresentationIntent ?? []
            var face = intent.contains(.code) ? UIFont.monospacedSystemFont(ofSize: font.pointSize * 0.94, weight: .regular) : font
            if intent.contains(.stronglyEmphasized) { face = face.adding(.traitBold) }
            if intent.contains(.emphasized) { face = face.adding(.traitItalic) }
            var style: [NSAttributedString.Key: Any] = [.font: face, .foregroundColor: UIColor(Color.ink)]
            if intent.contains(.strikethrough) { style[.strikethroughStyle] = NSUnderlineStyle.single.rawValue }
            if let link = run.link {
                style[.link] = link
                if link.scheme == "https" {
                    style[.foregroundColor] = UIColor(Color.accentText)
                    style[.underlineStyle] = NSUnderlineStyle.single.rawValue
                } else if link.scheme != "http" {
                    style[.underlineStyle] = NSUnderlineStyle.single.union(.patternDot).rawValue
                }
            }
            out.append(NSAttributedString(string: String(source[run.range].characters), attributes: style))
        }
        return out
    }
}

/// Un bloc de code : le copier, et l'écrire dans le terminal de la session quand c'en est une commande.
private struct CodeBlock: View {
    let lang: String
    let code: String
    @Environment(Store.self) private var store
    @Environment(\.showPanel) private var show
    @Environment(\.shellSession) private var session
    @State private var copied = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 0) {
                Text(lang).font(.caption).foregroundStyle(Color.muted)
                Spacer()
                if let command = Markdown.command(lang, code), let session, let show {
                    Button("Écrire dans le terminal", systemImage: "terminal") {
                        store.commandToType[session] = command
                        show(.terminal)
                    }
                    .frame(width: 40, height: 36).contentShape(.rect)
                }
                Button(copied ? "Copié" : "Copier", systemImage: copied ? "checkmark" : "square.on.square") {
                    UIPasteboard.general.string = code
                    copied = true
                    Task {
                        try? await Task.sleep(for: .seconds(1.5))
                        copied = false
                    }
                }
                .frame(width: 40, height: 36).contentShape(.rect)
            }
            .labelStyle(.iconOnly).buttonStyle(.plain).font(.footnote).foregroundStyle(Color.muted)
            .padding(.leading, 12)
            ScrollView(.horizontal) { Text(code).font(.footnote.monospaced()).padding(.horizontal, 12).padding(.bottom, 12) }
        }
        .background(Color.card, in: .rect(cornerRadius: 12))
    }
}

/// Cache mémoire + décodage hors fil principal pour les vignettes d'images du fil.
final class ImageCache: @unchecked Sendable {
    static let shared = ImageCache()
    private let cache = NSCache<NSString, UIImage>()
    private let lock = NSLock()
    private var missing: Set<String> = []

    private init() {
        cache.countLimit = 120
        cache.totalCostLimit = 48 * 1024 * 1024
    }

    func image(for key: String) -> UIImage? { cache.object(forKey: key as NSString) }

    func store(_ image: UIImage, for key: String) {
        lock.withLock { _ = missing.remove(key) }
        let cost = Int(image.size.width * image.size.height * image.scale * image.scale * 4)
        cache.setObject(image, forKey: key as NSString, cost: max(1, cost))
    }

    func isMissing(_ key: String) -> Bool { lock.withLock { missing.contains(key) } }

    func markMissing(_ key: String) { lock.withLock { _ = missing.insert(key) } }

    static func decode(_ data: Data, maxPixel: CGFloat) async -> UIImage? {
        await Task.detached(priority: .userInitiated) {
            let options: [CFString: Any] = [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceShouldCacheImmediately: true,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: maxPixel,
            ]
            if let src = CGImageSourceCreateWithData(data as CFData, nil),
               let cg = CGImageSourceCreateThumbnailAtIndex(src, 0, options as CFDictionary) {
                return UIImage(cgImage: cg)
            }
            return UIImage(data: data)
        }.value
    }
}

struct RemoteImage: View {
    let sessionId: String
    let name: String
    @Environment(Store.self) private var store
    @Environment(\.pictureLoaded) private var loaded
    @State private var image: UIImage?
    @State private var zoomed = false

    var body: some View {
        Group {
            if let image { Image(uiImage: image).resizable().scaledToFit().frame(maxWidth: 220, maxHeight: 220).clipShape(.rect(cornerRadius: 14)) }
            else { Label("Image", systemImage: "photo").foregroundStyle(Color.muted) }
        }
        .onTapGesture { zoomed = image != nil }
        .fullScreenCover(isPresented: $zoomed) { if let image { SessionImageViewer(images: [image]) } }
        .task(id: "\(sessionId)/\(name)") {
            let key = "\(sessionId)/attachments/\(name)#660"
            if let cached = ImageCache.shared.image(for: key) {
                image = cached
                return
            }
            guard let client = store.client, let data = try? await client.data(client.request("api/sessions/\(sessionId)/attachments/\(name)")) else { return }
            if let decoded = await ImageCache.decode(data, maxPixel: 660) {
                ImageCache.shared.store(decoded, for: key)
                image = decoded
                loaded?()
            }
        }
    }
}

/// Le pied du fil (file, question, saisie, barre d'onglets) isolé du `ScrollView` :
/// ouvrir ou replier le clavier ne redessine jamais les messages du fil.
private struct ThreadFooter: View {
    let id: String
    let suggestion: String?
    @Binding var sheet: ThreadSheet?
    @Binding var queuedOpen: QueuedRef?
    let focusBump: Int
    @Environment(Store.self) private var store
    @Environment(PadState.self) private var pad: PadState?
    @State private var typing = false
    @State private var writing = false

    var body: some View {
        VStack(spacing: 0) {
            // Comme sur le Mac : la file est un panneau posé sur la saisie, pas des bulles dans le fil.
            if case let line = store.queue(id), !line.queued.isEmpty {
                QueueView(sessionId: id, queued: line.queued, paused: line.paused, tight: pad == nil && typing, opened: $queuedOpen)
                    .padding(.horizontal, 16).padding(.bottom, 6)
                    .frame(maxWidth: 760)
                    .frame(maxWidth: .infinity)
            }
            if case let waiting = store.waiting(id), !waiting.isEmpty {
                OutboxView(items: waiting)
                    .padding(.horizontal, 16).padding(.bottom, 6)
                    .frame(maxWidth: 760)
                    .frame(maxWidth: .infinity)
            }
            if !typing { ParallelPill(sessionId: id).frame(maxWidth: 760).frame(maxWidth: .infinity) }
            // Une question prend la place de la saisie tant qu'on ne la replie pas.
            if let ask = store.openAsk(id), !store.askFolded.contains(ask.requestId) {
                AskPanel(sessionId: id, ask: ask, typing: typing)
                    .padding(.horizontal, 10).padding(.bottom, 6)
                    .frame(maxWidth: 760)
                    .frame(maxWidth: .infinity)
            } else {
                if let ask = store.openAsk(id) {
                    AskBanner(ask: ask).padding(.horizontal, 16).frame(maxWidth: 760).frame(maxWidth: .infinity)
                }
                Composer(sessionId: id, suggestion: suggestion, sheet: $sheet, focus: $writing)
                    .frame(maxWidth: 760)
                    .frame(maxWidth: .infinity)
            }
            // La barre des onglets reste dans le fil ; le clavier la couvre.
            if pad == nil, !typing { HomeBar() }
        }
        .onChange(of: focusBump) { _, _ in writing = true }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in typing = true }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in typing = false }
    }
}
