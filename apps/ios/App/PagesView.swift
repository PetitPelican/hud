// Les pages écrites par les agents, rangées comme dans l'app Claude : grille ou liste, dossiers, filtre, tri, sélection.
// Le contenu vient d'un agent : il est montré isolé, sans rien de la connexion à HUD.
import HudKit
import SwiftUI
import WebKit

/// Les pages et leur rangement. Un geste se voit tout de suite, puis s'écrit dans le service, un à la fois.
@MainActor @Observable
final class PagesModel {
    var pages: [PageEntry] = []
    var loaded = false
    var shelf = PageShelf()
    var failure: String?
    private var saving: Task<Void, Never>?

    func load(_ client: HudClient?) async {
        guard let client else { return }
        if let all = try? await client.pages() {
            pages = all
            loaded = true
        }
        if let kept = try? await client.pageShelf() { shelf = kept }
    }

    func change(_ client: HudClient?, _ edit: @escaping @MainActor (inout PageShelf) -> Void) {
        guard let client else { return }
        edit(&shelf)
        let before = saving
        saving = Task {
            await before?.value
            do {
                // Relu avant d'écrire : l'autre appareil a pu ranger entre-temps.
                var fresh = try await client.pageShelf()
                edit(&fresh)
                try await client.savePageShelf(fresh)
                shelf = fresh
            } catch { failure = "Le rangement n'a pas été gardé. \(error.localizedDescription)" }
        }
    }
}

extension PageSort {
    var label: String {
        switch self {
        case .modified: "Dernière modification"
        case .opened: "Dernière ouverture"
        case .name: "Nom"
        }
    }
}

extension PageFilter {
    var label: String {
        switch self {
        case .all: "Toutes"
        case .published: "Publiées sur claude.ai"
        case .unpublished: "Non publiées"
        case .hidden: "Masquées"
        }
    }
}

/// Le menu de l'écran, dans l'ordre de celui de Claude.
struct PagesMenu: View {
    /** Sans choix d'affichage sur iPad : la colonne est toujours une liste. */
    var list: Binding<Bool>?
    @Binding var sort: PageSort
    @Binding var filter: PageFilter
    let newFolder: () -> Void
    var select: (() -> Void)?

    var body: some View {
        Menu {
            if let list {
                Picker("Affichage", selection: list) {
                    Label("Grille", systemImage: "square.grid.2x2").tag(false)
                    Label("Liste", systemImage: "list.bullet").tag(true)
                }
                .pickerStyle(.inline)
            }
            Button("Nouveau dossier", systemImage: "folder.badge.plus", action: newFolder)
            Picker(selection: $filter) { ForEach(PageFilter.allCases, id: \.self) { Text($0.label).tag($0) } }
                label: { Label("Filtrer", systemImage: "line.3.horizontal.decrease") }
                .pickerStyle(.menu)
            Picker(selection: $sort) { ForEach(PageSort.allCases, id: \.self) { Text($0.label).tag($0) } }
                label: { Label("Trier par", systemImage: "arrow.up.arrow.down") }
                .pickerStyle(.menu)
            if let select { Button("Sélectionner", systemImage: "checkmark.circle", action: select) }
        } label: {
            Image(systemName: "ellipsis").fontWeight(.light)
        }
        .foregroundStyle(Color.ink)
        .accessibilityLabel("Affichage et tri")
    }
}

/// Le nom d'un dossier, neuf ou à renommer.
struct FolderNaming: Identifiable {
    var folder: String?
    var name = ""
    /** Les pages à y ranger dès qu'il existe. */
    var keys: [String] = []
    let id = UUID()
}

extension View {
    func folderNaming(_ naming: Binding<FolderNaming?>, model: PagesModel, store: Store) -> some View {
        let shown = Binding(get: { naming.wrappedValue != nil }, set: { if !$0 { naming.wrappedValue = nil } })
        let name = Binding(get: { naming.wrappedValue?.name ?? "" }, set: { naming.wrappedValue?.name = $0 })
        return alert(naming.wrappedValue?.folder == nil ? "Nouveau dossier" : "Renommer le dossier", isPresented: shown, presenting: naming.wrappedValue) { asked in
            TextField("Nom", text: name)
            Button(asked.folder == nil ? "Créer" : "Renommer") {
                let typed = String(name.wrappedValue.trimmingCharacters(in: .whitespaces).prefix(80))
                guard !typed.isEmpty else { return }
                let made = PageShelf.Folder(name: typed)
                model.change(store.client) { shelf in
                    if let id = asked.folder {
                        if let i = shelf.folders.firstIndex(where: { $0.id == id }) { shelf.folders[i].name = typed }
                    } else {
                        if !shelf.folders.contains(where: { $0.id == made.id }) { shelf.folders.append(made) }
                        shelf.file(asked.keys, in: made.id)
                    }
                }
            }
            Button("Annuler", role: .cancel) {}
        }
    }
}

struct PagesView: View {
    @Environment(Store.self) private var store
    @State private var model = PagesModel()
    @State private var query = ""
    @State private var searching = false
    @State private var shown: PageEntry?
    /** Le dossier ouvert. */
    @State private var inside: [String] = []
    @AppStorage("pages.liste") private var asList = false
    @AppStorage("pages.tri") private var sort = PageSort.modified
    @State private var filter = PageFilter.all
    @State private var selecting = false
    @State private var picked: Set<String> = []
    @State private var naming: FolderNaming?
    @FocusState private var typing: Bool

    private var folders: [PageFolder] { PageFolder.group(model.pages, sessions: store.sessions, projects: store.projects, shelf: model.shelf, sort: sort, filter: filter) }
    private var flat: [PageEntry] { PageFolder.order(model.pages, sessions: store.sessions, shelf: model.shelf, sort: sort, filter: filter) }
    private func key(_ page: PageEntry) -> String { PageFolder.key(page, sessions: store.sessions) }
    /** La recherche traverse les dossiers : on rend les pages elles-mêmes. */
    private var found: [PageEntry] {
        if query.isEmpty { return flat }
        let labels = Dictionary(folders.flatMap { f in f.pages.map { ($0.id, f.label) } }, uniquingKeysWith: { a, _ in a })
        return flat.filter { ($0.title ?? $0.name).localizedStandardContains(query) || (labels[$0.id] ?? "").localizedStandardContains(query) }
    }

    var body: some View {
        NavigationStack(path: $inside) {
            shelves {
                if searching {
                    HStack {
                        Image(systemName: "magnifyingglass").foregroundStyle(Color.muted)
                        TextField("Rechercher", text: $query).autocorrectionDisabled().focused($typing)
                    }
                    .padding(.horizontal, 14).frame(height: 44).background(Color.raised, in: .capsule)
                }
                Unreachable()
            } items: {
                // Sous un filtre ou en choisissant, ce sont les pages qu'on veut voir, pas les dossiers.
                if query.isEmpty && !selecting && filter == .all {
                    ForEach(folders) { folder($0) }
                } else {
                    ForEach(found) { item($0) }
                }
            }
            .overlay { if model.loaded && model.pages.isEmpty { EmptyScreen(phrase: "Les pages de tes agents arrivent ici.", greets: false) } }
            .navigationTitle("Pages")
            .homeBar()
            .drawerButton()
            .toolbar {
                if selecting { done }
                else {
                    ToolbarItemGroup(placement: .topBarTrailing) {
                        Button("Rechercher", systemImage: "magnifyingglass") {
                            searching.toggle()
                            typing = searching
                            if !searching { query = "" }
                        }.fontWeight(.light).foregroundStyle(Color.ink)
                        menu
                    }
                }
            }
            .navigationDestination(for: String.self) { id in
                let folder = folders.first { $0.id == id }
                shelves { } items: { ForEach(folder?.pages ?? []) { item($0) } }
                    .overlay { if folder?.pages.isEmpty != false { Text("Dossier vide. Appuie longuement sur une page pour l'y ranger.").font(.subheadline).foregroundStyle(Color.muted).multilineTextAlignment(.center).padding(40) } }
                    .navigationTitle(folder?.label ?? "Pages")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbarRole(.editor)
                    .homeBar()
                    .toolbar {
                        if selecting { done }
                        else { ToolbarItem(placement: .topBarTrailing) { menu } }
                    }
            }
        }
        .task(id: store.online) { await model.load(store.client) }
        .fullScreenCover(item: $shown) { PageView(page: $0) }
        .folderNaming($naming, model: model, store: store)
        .sessionAlert($model.failure)
        .onChange(of: inside) { stop() }
    }

    private var menu: some View {
        PagesMenu(list: $asList, sort: $sort, filter: $filter, newFolder: { naming = FolderNaming() }, select: { selecting = true })
    }

    private var done: some ToolbarContent {
        ToolbarItem(placement: .topBarTrailing) { Button("OK", action: stop).fontWeight(.semibold) }
    }

    private func stop() {
        selecting = false
        picked = []
    }

    private func shelves(@ViewBuilder top: () -> some View, @ViewBuilder items: () -> some View) -> some View {
        let two = [GridItem(.flexible(), spacing: 12, alignment: .top), GridItem(.flexible(), spacing: 12, alignment: .top)]
        return ScrollView {
            VStack(spacing: 14) {
                top()
                LazyVGrid(columns: asList ? [GridItem(.flexible())] : two, spacing: 12) { items() }
            }
            .padding(.horizontal, 16).padding(.vertical, 8)
        }
        .ground()
        .refreshable { await model.load(store.client) }
        .safeAreaInset(edge: .bottom) { if selecting { selection } }
    }

    /** Ce qu'on fait des pages choisies. */
    private var selection: some View {
        HStack(spacing: 18) {
            Text("\(picked.count) choisie\(picked.count > 1 ? "s" : "")").monospacedDigit().foregroundStyle(Color.muted)
            Spacer()
            Menu("Ranger") { filing(Array(picked)) }
            Button(filter == .hidden ? "Réafficher" : "Masquer") { hide(Array(picked), filter != .hidden) }
        }
        .fontWeight(.semibold)
        .padding(.horizontal, 20).frame(height: 52)
        .glassEffect(.regular.interactive(), in: .capsule)
        .padding(.horizontal, 16).padding(.bottom, 6)
        .disabled(picked.isEmpty)
    }

    @ViewBuilder private func filing(_ keys: [String]) -> some View {
        ForEach(model.shelf.folders) { f in
            Button(f.name, systemImage: "folder") { file(keys, in: f.id) }
        }
        if keys.contains(where: { model.shelf.filed[$0] != nil }) {
            Button("Sortir du dossier", systemImage: "folder.badge.minus") { file(keys, in: nil) }
        }
        Button("Nouveau dossier", systemImage: "folder.badge.plus") {
            naming = FolderNaming(keys: keys)
            stop()
        }
    }

    private func file(_ keys: [String], in folder: String?) {
        model.change(store.client) { $0.file(keys, in: folder) }
        stop()
    }

    private func hide(_ keys: [String], _ hide: Bool) {
        model.change(store.client) { $0.hide(keys, hide) }
        stop()
    }

    private func folder(_ folder: PageFolder) -> some View {
        NavigationLink(value: folder.id) {
            Tile(page: folder.pages.first, title: folder.label, detail: "\(folder.pages.count) page\(folder.pages.count > 1 ? "s" : "")" + (folder.pages.isEmpty ? "" : " · " + Date.short(folder.latest)), list: asList, folder: folder.own != nil)
        }
        .buttonStyle(.plain)
        .contextMenu {
            if let own = folder.own {
                Button("Renommer", systemImage: "pencil") { naming = FolderNaming(folder: own, name: folder.label) }
                Button("Supprimer le dossier", systemImage: "trash", role: .destructive) { model.change(store.client) { $0.remove(folder: own) } }
            }
        }
    }

    private func item(_ page: PageEntry) -> some View {
        let key = key(page)
        return Button {
            if selecting {
                if picked.remove(key) == nil { picked.insert(key) }
            } else {
                shown = page
                model.change(store.client) { $0.opened[key] = (Date.now.timeIntervalSince1970 * 1000).rounded() }
            }
        } label: {
            Tile(page: page, title: page.title ?? page.name, detail: Date.short(page.updatedAt), list: asList, chosen: selecting ? picked.contains(key) : nil)
        }
        .buttonStyle(.plain)
        .contextMenu {
            Menu("Ranger", systemImage: "folder") { filing([key]) }
            let gone = model.shelf.hidden.contains(key)
            Button(gone ? "Réafficher" : "Masquer", systemImage: gone ? "eye" : "eye.slash") { hide([key], !gone) }
            Button("Sélectionner", systemImage: "checkmark.circle") {
                selecting = true
                picked = [key]
            }
        }
    }

    /** Une page ou un dossier : brique d'une demi-largeur, ou ligne. */
    private struct Tile: View {
        var page: PageEntry?
        let title: String
        let detail: String
        let list: Bool
        var folder = false
        var chosen: Bool?

        var body: some View {
            Group {
                if list {
                    HStack(spacing: 14) {
                        Preview(page: page, height: 68).frame(width: 108).clipShape(.rect(cornerRadius: 12))
                        words(lines: 2, reserved: false)
                        Spacer(minLength: 0)
                        if let chosen { mark(chosen) }
                    }
                    .contentShape(.rect)
                } else {
                    VStack(alignment: .leading, spacing: 0) {
                        Preview(page: page, height: 140)
                        words(lines: 2, reserved: true).padding(10)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color.card)
                    .clipShape(.rect(cornerRadius: 16))
                    // Une page à fond blanc se fondrait dans l'écran clair.
                    .overlay(RoundedRectangle(cornerRadius: 16).strokeBorder(chosen == true ? Color.accentText : Color.ink.opacity(0.08), lineWidth: chosen == true ? 2 : 1))
                    .overlay(alignment: .topTrailing) { if let chosen { mark(chosen).padding(8) } }
                    .contentShape(.rect(cornerRadius: 16))
                }
            }
            .accessibilityAddTraits(chosen == true ? .isSelected : [])
        }

        private func words(lines: Int, reserved: Bool) -> some View {
            VStack(alignment: .leading, spacing: 3) {
                HStack(alignment: .firstTextBaseline, spacing: 5) {
                    if folder { Image(systemName: "folder").font(.caption).foregroundStyle(Color.muted).accessibilityHidden(true) }
                    Text(title).font(.subheadline).lineLimit(lines, reservesSpace: reserved).multilineTextAlignment(.leading)
                }
                Text(detail).font(.caption).foregroundStyle(Color.muted).lineLimit(1)
            }
        }

        private func mark(_ chosen: Bool) -> some View {
            Image(systemName: chosen ? "checkmark.circle.fill" : "circle").font(.title3)
                .foregroundStyle(chosen ? Color.accentText : Color.muted)
                .background(Color.ground.opacity(0.8), in: .circle)
                .accessibilityHidden(true)
        }
    }

    private struct Preview: View {
        var page: PageEntry?
        let height: CGFloat
        @Environment(Store.self) private var store
        @State private var url: URL?
        @State private var snapshot: UIImage?
        @State private var excerpt: String?
        /** La page se compose à la largeur d'un téléphone, puis se réduit : sinon elle sortirait de la brique. */
        private static let phone: CGFloat = 390

        private var isMarkdown: Bool {
            guard let name = page?.name.lowercased() else { return false }
            return name.hasSuffix(".md") || name.hasSuffix(".markdown")
        }

        private var cacheKey: String? {
            page.map { "page-thumb:\($0.sessionId)/\($0.path)#\($0.updatedAt)" }
        }

        var body: some View {
            Color.raised
                .frame(height: height)
                .overlay {
                    if page == nil {
                        Image(systemName: "folder").font(.title2).fontWeight(.light).foregroundStyle(Color.muted)
                    } else if let excerpt {
                        Text(excerpt)
                            .font(.system(size: 10))
                            .foregroundStyle(Color.ink.opacity(0.82))
                            .multilineTextAlignment(.leading)
                            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                            .padding(10)
                    } else if let snapshot {
                        Image(uiImage: snapshot).resizable().scaledToFill()
                    } else {
                        GeometryReader { box in
                            let scale = box.size.width / Self.phone
                            if let url, scale > 0 {
                                Web(url: url) { webView in
                                    let cfg = WKSnapshotConfiguration()
                                    cfg.snapshotWidth = NSNumber(value: Double(Self.phone))
                                    webView.takeSnapshot(with: cfg) { img, _ in
                                        guard let img else { return }
                                        if let key = cacheKey { ImageCache.shared.store(img, for: key) }
                                        snapshot = img
                                    }
                                }
                                .frame(width: Self.phone, height: box.size.height / scale)
                                .scaleEffect(scale, anchor: .topLeading)
                                .allowsHitTesting(false)
                            }
                        }
                    }
                }
                .clipped()
                .accessibilityHidden(true)
                .task(id: page.map { $0.path + String($0.updatedAt) }) {
                    guard let page else { url = nil; snapshot = nil; excerpt = nil; return }
                    if isMarkdown {
                        url = nil
                        snapshot = nil
                        if let text = try? await store.client?.fileContent(page.sessionId, path: page.path).text {
                            excerpt = String(text.prefix(400))
                        }
                    } else {
                        excerpt = nil
                        if let key = cacheKey, let cached = ImageCache.shared.image(for: key) {
                            snapshot = cached
                            url = nil
                        } else {
                            snapshot = nil
                            url = try? await store.client?.preview(page.sessionId, path: page.path)
                        }
                    }
                }
        }
    }
}

struct PageView: View {
    let page: PageEntry
    /** Sur iPad la page tient dans la colonne du centre : pas de « Retour ». */
    var embedded = false
    var sidebar: (() -> Void)?
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var url: URL?
    @State private var markdown: String?
    @State private var file: URL?
    @State private var problem: String?

    var body: some View {
        NavigationStack {
            ZStack {
                if let markdown { ScrollView { MarkdownView(text: markdown).padding(20) } }
                else if let url { Web(url: url).ignoresSafeArea(edges: .bottom) }
                else if let problem { Text(problem).foregroundStyle(Color.muted).padding() }
                else { ProgressView() }
            }
            .ground()
            .navigationTitle(page.title ?? page.name)
            .navigationBarTitleDisplayMode(.inline)
            // Sur le blanc d'une page, la barre transparente effaçait ses boutons.
            .toolbarBackground(.visible, for: .navigationBar)
            .toolbarBackground(Color.ground, for: .navigationBar)
            .tint(Color.ink)
            .toolbar {
                if !embedded { ToolbarItem(placement: .topBarLeading) { Button("Retour", systemImage: "chevron.left") { dismiss() }.fontWeight(.light).foregroundStyle(Color.ink) } }
                if let sidebar { ToolbarItem(placement: .topBarLeading) { Button("Liste", systemImage: "sidebar.left", action: sidebar).fontWeight(.light) } }
                if let url = page.url.flatMap(URL.init(string:)) { ToolbarItem(placement: .topBarTrailing) { Button("Ouvrir sur claude.ai", systemImage: "safari") { Task { await UIApplication.shared.open(url) } }.fontWeight(.light).foregroundStyle(Color.ink) } }
                if let file { ToolbarItem(placement: .topBarTrailing) { ShareLink(item: file).foregroundStyle(Color.ink) } }
            }
            .safeAreaInset(edge: .bottom) {
                Button {
                    dismiss()
                    store.open(page.sessionId)
                } label: {
                    // Sombre dans les deux apparences : la page montrée est le plus souvent claire.
                    Label { Text("Voir la session").fontWeight(.semibold) } icon: { Image(systemName: "bubble").fontWeight(.light) }
                        .foregroundStyle(.white)
                        .padding(.horizontal, 22).frame(minHeight: 48)
                        .background(Color(white: 0.09), in: .capsule)
                }
                .buttonStyle(.plain)
                .padding(.bottom, 6)
            }
        }
        .task {
            guard let client = store.client else { return }
            do {
                let content = try await client.fileContent(page.sessionId, path: page.path)
                let copy = URL.temporaryDirectory.appending(path: page.name)
                if content.kind == "markdown", let text = content.text {
                    markdown = text
                    try Data(text.utf8).write(to: copy, options: .completeFileProtection)
                } else {
                    url = content.raw
                    // Partager donne le fichier, pas son adresse : elle expire et reste privée.
                    let (data, _) = try await URLSession.shared.data(from: content.raw)
                    try data.write(to: copy, options: .completeFileProtection)
                }
                file = copy
            } catch { problem = error.localizedDescription }
        }
    }
}

/// Une page d'agent, sans mémoire ni témoin de connexion ; un lien vers ailleurs s'ouvre dans Safari.
struct Web: UIViewRepresentable {
    let url: URL
    var onFinish: ((WKWebView) -> Void)? = nil

    func makeCoordinator() -> Guard { Guard() }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = context.coordinator
        view.overrideUserInterfaceStyle = .light
        view.backgroundColor = .white
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {
        context.coordinator.onFinish = onFinish
        guard context.coordinator.url != url else { return }
        context.coordinator.url = url
        view.load(URLRequest(url: url))
    }

    final class Guard: NSObject, WKNavigationDelegate {
        var url: URL?
        var onFinish: ((WKWebView) -> Void)?

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            onFinish?(webView)
        }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
            guard let to = action.request.url, let home = url else { return .cancel }
            if to.scheme == "about" || (to.host() == home.host() && to.port == home.port && (to.path().hasPrefix("/preview/") || to.path().hasPrefix("/host-preview/"))) { return .allow }
            if action.navigationType == .linkActivated, to.scheme == "https" { await UIApplication.shared.open(to) }
            return .cancel
        }
    }
}
