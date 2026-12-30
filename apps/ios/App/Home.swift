// Le cadre de l'iPhone : le tiroir de gauche, la saisie posée au-dessus des onglets, l'écran vide.
import HudKit
import SwiftUI

/// Le mot d'accueil, selon l'heure ; le prénom, s'il est donné dans « Apparence », reste sur l'appareil.
enum Greeting {
    static let key = "prenom"

    static func hello(_ name: String, at date: Date = .now) -> String {
        let hour = Calendar.current.component(.hour, from: date)
        let word = (5..<18).contains(hour) ? "Bonjour" : "Bonsoir"
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        return name.isEmpty ? word : "\(word) \(name)"
    }
}

/// Rien à montrer : le logo, un bonjour et une petite phrase.
struct EmptyScreen: View {
    let phrase: String
    var greets = true
    @AppStorage(Greeting.key) private var name = ""

    var body: some View {
        VStack(spacing: 10) {
            LogoView(width: 124).padding(.bottom, 14)
            if greets { Text(Greeting.hello(name)).font(.title2.weight(.medium)) }
            Text(phrase).foregroundStyle(Color.muted)
        }
        .multilineTextAlignment(.center)
        .padding(.horizontal, 32)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityElement(children: .combine)
    }
}

// ── le bas de l'écran ──

@MainActor func closeKeyboard() { UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil) }

extension View {
    /// Le bas d'un onglet : la saisie d'une session (« code ») ou d'une conversation (« chat »), puis les onglets.
    func homeBar(_ kind: String? = nil) -> some View { modifier(HomeFoot(kind: kind)) }
}

private struct HomeFoot: ViewModifier {
    let kind: String?
    @State private var typing = false
    @Environment(Store.self) private var store

    func body(content: Content) -> some View {
        content
            .toolbar(.hidden, for: .tabBar)
            // Pendant qu'on écrit, la liste s'efface ; la toucher rend le clavier.
            .overlay {
                if typing {
                    Color.ground.opacity(0.7).ignoresSafeArea()
                        .onTapGesture { closeKeyboard() }
                        .accessibilityLabel("Fermer le clavier").accessibilityAddTraits(.isButton)
                        .transition(.opacity)
                }
            }
            .safeAreaInset(edge: .bottom, spacing: 0) {
                VStack(spacing: 0) {
                    HomeNotice()
                    if let kind {
                        Starter(kind: kind, typing: $typing)
                            .padding(.horizontal, 16).padding(.top, 6).padding(.bottom, 8)
                            .disabled(store.unreachable)
                            .opacity(store.unreachable ? 0.35 : 1)
                    }
                    // Le clavier couvre les onglets.
                    if !typing { HomeBar() }
                }
                // La liste s'éteint derrière la saisie, au lieu de reparaître entre elle et les onglets.
                .background {
                    if kind != nil {
                        LinearGradient(stops: [.init(color: .clear, location: 0), .init(color: Color.ground, location: 0.45)], startPoint: .top, endPoint: .bottom)
                            .allowsHitTesting(false)
                    }
                }
                .animation(.snappy(duration: 0.2), value: typing)
            }
    }
}

/// La liaison coupée, ou le poste distant qu'on pilote.
private struct HomeNotice: View {
    @Environment(Store.self) private var store

    var body: some View {
        Unreachable()
        if let name = store.hostName {
            Button { store.switchHost(nil) } label: {
                Label("Poste « \(name) » · Revenir ici", systemImage: "arrow.uturn.backward")
                    .font(.footnote.weight(.semibold)).foregroundStyle(Color.accentText)
                    .padding(.horizontal, 14).frame(minHeight: 34).glassEffect(.regular.interactive(), in: .capsule)
            }
            .buttonStyle(.plain)
        }
    }
}

// ── le tiroir ──

/// Les deux traits du bouton, le second plus court. Une image, et non des formes : iOS grise les formes dans une barre.
struct MenuGlyph: View {
    private static let image = UIGraphicsImageRenderer(size: .init(width: 22, height: 22)).image { _ in
        for (y, width) in [(6.5, 20.0), (13.5, 13.0)] { UIBezierPath(roundedRect: .init(x: 1, y: y, width: width, height: 1.8), cornerRadius: 0.9).fill() }
    }.withRenderingMode(.alwaysTemplate)

    var body: some View { Image(uiImage: Self.image) }
}

extension View {
    /// Le bouton du tiroir, en haut à gauche de chaque onglet.
    func drawerButton() -> some View { modifier(DrawerButton()) }
}

private struct DrawerButton: ViewModifier {
    @Environment(Store.self) private var store

    func body(content: Content) -> some View {
        content.toolbar {
            ToolbarItem(placement: .topBarLeading) {
                Button { withAnimation(.snappy) { store.drawer = true } } label: { MenuGlyph() }.accessibilityLabel("Menu")
            }
        }
    }
}

/// Pose le tiroir par-dessus les onglets, et l'ouvre aussi d'un glissement depuis le bord.
struct DrawerHost: ViewModifier {
    @Environment(Store.self) private var store
    @State private var settings = false
    @GestureState private var pulled: CGFloat = 0

    func body(content: Content) -> some View {
        content.accessibilityHidden(store.drawer).overlay { GeometryReader { geo in
            let width = min(330, geo.size.width * 0.86)
            ZStack(alignment: .leading) {
                if store.drawer {
                    Color.black.opacity(0.5).ignoresSafeArea()
                        .onTapGesture { close() }
                        .accessibilityLabel("Fermer le menu").accessibilityAddTraits(.isButton)
                        .transition(.opacity)
                    Drawer(close: close, settings: {
                        close()
                        settings = true
                    })
                    .frame(width: width)
                    .background(Color.card.ignoresSafeArea())
                    .offset(x: min(0, pulled))
                    .gesture(
                        DragGesture(minimumDistance: 20)
                            .updating($pulled) { now, at, _ in if abs(now.translation.width) > abs(now.translation.height) { at = now.translation.width } }
                            .onEnded { if $0.translation.width < -60, abs($0.translation.width) > abs($0.translation.height) { close() } }
                    )
                    .transition(.move(edge: .leading))
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        } }
        .sheet(isPresented: $settings) { SettingsSheet() }
    }

    private func close() { withAnimation(.snappy) { store.drawer = false } }
}

/// Tous les agents, les conversations, et les réglages au pied.
private struct Drawer: View {
    let close: () -> Void
    let settings: () -> Void
    @Environment(Store.self) private var store

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LogoView(width: 74).padding(.horizontal, 20).padding(.top, 14).padding(.bottom, 10)
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 0) {
                    let blocks = store.blocks
                    if let waiting = blocks.first(where: { $0.id == "waiting" }) {
                        caption(waiting.title)
                        ForEach(waiting.rows) { line($0.session, $0.label) }
                    }
                    caption("Agents")
                    ForEach(blocks.filter { $0.id != "waiting" }) { block in
                        let folded = store.folded.contains(block.id)
                        if !block.title.isEmpty { FolderLine(block: block, folded: folded, height: 42) }
                        if !folded { ForEach(block.rows) { line($0.session, $0.label, depth: $0.depth) } }
                    }
                    let chats = Listing.conversations(store.sessions)
                    if !chats.isEmpty {
                        caption("Conversations")
                        ForEach(chats) { line($0, $0.title) }
                    }
                }
                .padding(.horizontal, 20).padding(.bottom, 16)
            }
            Button(action: settings) {
                HStack(spacing: 14) {
                    Image(systemName: "gearshape").fontWeight(.light).frame(width: 22)
                    Text("Réglages")
                    Spacer()
                    Circle().fill(store.unreachable ? Color.amber : Color.ok).frame(width: 7, height: 7)
                    Text(store.unreachable ? "Injoignable" : store.hostName ?? "Connecté").font(.footnote).foregroundStyle(Color.muted).lineLimit(1)
                }
                .padding(.horizontal, 20).frame(minHeight: 54).contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Réglages")
        }
        .accessibilityAddTraits(.isModal)
    }

    private func caption(_ text: String) -> some View {
        Text(text).font(.subheadline).foregroundStyle(Color.muted).padding(.top, 16).padding(.bottom, 4)
    }

    private func line(_ s: Session, _ name: String, depth: Int = 0) -> some View {
        let here = store.openId == s.id
        return Button {
            store.open(s.id)
            close()
        } label: {
            HStack(spacing: 14) {
                AgentLogo(provider: s.provider).frame(width: 22)
                Text(name).lineLimit(1)
                Spacer(minLength: 6)
                SessionLine.StateMark(session: s, unread: store.seen.unread(s))
            }
            .padding(.leading, CGFloat(depth) * 20)
            .frame(minHeight: 42)
            .background { if here { RoundedRectangle(cornerRadius: 12).fill(Color.raised).padding(.horizontal, -10) } }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
    }
}

// ── les postes ──

/// Ce Mac, les autres postes HUD, et de quoi en ajouter un.
struct HostLines: View {
    @Environment(Store.self) private var store
    @State private var hosts: [RemoteHost] = []
    @State private var adding = false

    var body: some View {
        ListCaption(text: "Postes")
        line("Ce Mac", current: store.hostName == nil) { store.switchHost(nil) }
            .task { await load() }
            .sheet(isPresented: $adding) { AddHostSheet { _ in Task { await load() } } }
        ForEach(hosts) { h in line(h.name, current: store.hostName == h.name) { store.switchHost(h.id, name: h.name) } }
        Button { adding = true } label: {
            FlatLabel(text: "Ajouter un poste", symbol: "plus").frame(minHeight: 40).frame(maxWidth: .infinity, alignment: .leading).contentShape(.rect)
        }
        .buttonStyle(.plain).flat()
    }

    private func line(_ name: String, current: Bool, _ go: @escaping () -> Void) -> some View {
        Button { if !current { go() } } label: {
            HStack {
                FlatLabel(text: name, symbol: "desktopcomputer")
                Spacer()
                if current {
                    Text(store.unreachable ? "Injoignable" : "Connecté").font(.footnote).foregroundStyle(Color.muted)
                    Circle().fill(store.unreachable ? Color.amber : Color.ok).frame(width: 8, height: 8)
                }
            }
            .frame(minHeight: 40).contentShape(.rect)
        }
        .buttonStyle(.plain).flat()
        .accessibilityLabel(name)
        .accessibilityValue(current ? (store.unreachable ? "Injoignable" : "Connecté") : "")
    }

    private func load() async { if let found = try? await store.client?.remoteHosts() { hosts = found } }
}
