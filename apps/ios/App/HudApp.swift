import HudKit
import SwiftUI

@main
struct HudApp: App {
    @UIApplicationDelegateAdaptor private var delegate: AppDelegate
    @Environment(\.scenePhase) private var phase
    @AppStorage("appearance") private var appearance = "system"
    @State private var pad = PadState()

    init() {
        // Le grand titre de l'iPhone : deux fois moins grand que celui du système, comme les maquettes.
        if UIDevice.current.userInterfaceIdiom == .phone {
            UINavigationBar.appearance().largeTitleTextAttributes = [.font: UIFont.systemFont(ofSize: 22, weight: .bold)]
        }
    }

    var body: some Scene {
        WindowGroup {
            RootView(pad: pad)
                .environment(delegate.store)
                // L'app est écrite en français : ses dates aussi.
                .environment(\.locale, Locale(identifier: "fr_FR"))
                .tint(Color.ink)
                .foregroundStyle(Color.ink, Color.muted)
                .preferredColorScheme(appearance == "light" ? .light : appearance == "dark" ? .dark : nil)
                .onChange(of: phase) { _, now in
                    if now == .active { delegate.store.resume() } else if now == .background {
                        delegate.store.stash()
                        delegate.store.pause()
                    }
                }
        }
        .commands { PadCommands(pad: pad, store: delegate.store) }
    }
}

struct RootView: View {
    let pad: PadState
    @Environment(Store.self) private var store

    var body: some View {
        if store.client == nil {
            ConnectView()
        } else {
            signedIn
                .overlay(alignment: .top) { UsageAlerts().animation(.snappy, value: store.usageAlert) }
                .alert("HUD", isPresented: Binding(get: { store.notice != nil }, set: { if !$0 { store.notice = nil } })) {
                    Button("OK", role: .cancel) {}
                } message: {
                    Text(store.notice ?? "").foregroundStyle(Color.ink)
                }
        }
    }

    /// Un iPad assez large montre trois colonnes ; l'iPhone, et l'iPad en Split View étroit, les onglets.
    @ViewBuilder private var signedIn: some View {
        if UIDevice.current.userInterfaceIdiom == .pad {
            GeometryReader { geo in
                if geo.size.width >= 700 { PadView(pad: pad) } else { HomeView() }
            }
        } else {
            HomeView()
        }
    }
}

struct HomeView: View {
    @Environment(Store.self) private var store

    var body: some View {
        @Bindable var store = store
        TabView(selection: $store.tab) {
            // L'ambre ne marque que l'onglet choisi : les écrans, eux, restent en blanc ou noir.
            Tab(value: AppTab.chats) { ChatsView().tint(Color.ink) } label: { icon("bubble", "Conversations") }
            Tab(value: AppTab.agents) { AgentsView().tint(Color.ink) } label: { icon("chevron.left.forwardslash.chevron.right", "Agents") }
            Tab(value: AppTab.pages) { PagesView().tint(Color.ink) } label: { icon("square.on.square", "Pages") }
            Tab(value: AppTab.atelier) { AtelierView().tint(Color.ink) } label: { icon("square.grid.2x2", "Atelier") }
        }
        .tint(.amber)
        .modifier(DrawerHost())
        .modifier(DensityApplied())
    }

    private func icon(_ name: String, _ label: String) -> some View {
        Image(systemName: name).environment(\.symbolVariants, .none).accessibilityLabel(label)
    }
}

/// Des icônes nues : seule la choisie a sa pastille grise et son ambre.
struct HomeBar: View {
    @Environment(Store.self) private var store

    private static let tabs: [(AppTab, String, String)] = [
        (.chats, "bubble", "Conversations"),
        (.agents, "chevron.left.forwardslash.chevron.right", "Agents"),
        (.pages, "square.on.square", "Pages"),
        (.atelier, "square.grid.2x2", "Atelier"),
    ]

    var body: some View {
        HStack(spacing: 0) {
            ForEach(Self.tabs, id: \.0) { tab, symbol, name in
                Button {
                    // Toucher l'onglet où l'on est ramène à sa liste.
                    if store.tab == tab {
                        if tab == .agents { store.path = [] }
                        if tab == .chats { store.chatPath = [] }
                    }
                    store.tab = tab
                } label: {
                    Image(systemName: symbol)
                        .font(.system(size: 18, weight: .light))
                        .foregroundStyle(store.tab == tab ? Color.amber : Color.muted)
                        .frame(width: 68, height: 40)
                        .background(store.tab == tab ? Color.ink.opacity(0.12) : .clear, in: .capsule)
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(name)
                .accessibilityAddTraits(store.tab == tab ? .isSelected : [])
            }
        }
        .padding(.horizontal, 46)
        .padding(.top, 2)
        .background(Color.ground)
    }
}

/// « Le Mac ne répond plus » : la liste reste lisible, rien ne part.
struct Unreachable: View {
    @Environment(Store.self) private var store

    var body: some View {
        if store.unreachable {
            HStack(spacing: 8) {
                Image(systemName: "exclamationmark.triangle.fill")
                Text("Le Mac ne répond plus")
            }
                .font(.subheadline).foregroundStyle(Color.accentText)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 24).padding(.vertical, 6)
        }
    }
}

struct ConnectView: View {
    @Environment(Store.self) private var store
    @State private var address = ""
    @State private var token = ""
    @State private var problem: String?
    @State private var busy = false

    var body: some View {
        VStack(spacing: 14) {
            Spacer()
            LogoView(width: 200).padding(.bottom, 36)
            TextField("Adresse de HUD", text: $address)
                .keyboardType(.URL).textContentType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                .modifier(Field())
            HStack {
                SecureField("Jeton d'accès", text: $token)
                // Le bouton du système : lire le presse-papiers ne pose pas de question.
                PasteButton(payloadType: String.self) { token = $0.first?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "" }
                    .labelStyle(.titleOnly).buttonBorderShape(.capsule).tint(.amber)
            }
            .modifier(Field())
            if let problem { Text(problem).font(.subheadline).foregroundStyle(Color.bad).multilineTextAlignment(.center) }
            Spacer()
            Spacer()
            Button(busy ? "Connexion…" : "Se connecter") {
                busy = true
                Task {
                    problem = await store.connect(address: address, token: token)
                    busy = false
                }
            }
            .buttonStyle(PrimaryButton())
            .disabled(busy || address.isEmpty || token.isEmpty)
        }
        .padding(24)
        .frame(maxWidth: 480)
        .frame(maxWidth: .infinity)
        .background(Color.ground)
    }

    private struct Field: ViewModifier {
        func body(content: Content) -> some View {
            content.padding(.horizontal, 18).frame(minHeight: 52).background(Color.card, in: .rect(cornerRadius: 16))
        }
    }
}
