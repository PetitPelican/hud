// Les réglages sur iPad : les rubriques à gauche, la page choisie à droite.
import HudKit
import SwiftUI
import UserNotifications

struct PadSettings: View {
    private enum Topic: String, CaseIterable, Identifiable {
        case accounts, remote, appearance, shortcuts, system
        var id: String { rawValue }
        var name: String {
            switch self {
            case .accounts: "Comptes"
            case .remote: "Accès distant"
            case .appearance: "Apparence"
            case .shortcuts: "Raccourcis"
            case .system: "Système, notifications"
            }
        }
        var symbol: String {
            switch self {
            case .accounts: "person.crop.circle"
            case .remote: "antenna.radiowaves.left.and.right"
            case .appearance: "circle.lefthalf.filled"
            case .shortcuts: "keyboard"
            case .system: "bell.badge"
            }
        }
    }

    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var topic = Topic.accounts
    @State private var leaving = false
    /// L'état dit sous chaque rubrique ; une rubrique pas encore lue n'en montre pas.
    @State private var states: [Topic: String] = [:]
    @AppStorage("appearance") private var appearance = "system"
    @AppStorage(Density.key) private var density = Density.normal

    private static let groups: [(String, [Topic])] = [
        ("Toi", [.accounts, .appearance, .shortcuts]),
        ("Appareil et accès", [.remote, .system]),
    ]

    private func state(_ t: Topic) -> String? {
        switch t {
        case .appearance: (appearance == "light" ? "Clair" : appearance == "dark" ? "Sombre" : "Automatique") + (density == .compact ? ", compacte" : ", confortable")
        case .shortcuts: "\(ShortcutsSettings.count) raccourcis"
        default: states[t]
        }
    }

    var body: some View {
        HStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Réglages").font(.title2.bold()).padding(.horizontal, 14).padding(.bottom, 12)
                ScrollView {
                    VStack(alignment: .leading, spacing: 2) {
                        ForEach(Self.groups, id: \.0) { title, topics in
                            Text(title).font(.footnote).foregroundStyle(Color.muted).padding(.horizontal, 14).padding(.top, 8)
                            ForEach(topics) { t in row(t.name, t.symbol, state: state(t), selected: topic == t) { topic = t } }
                        }
                        row("Se déconnecter", "xmark", selected: false) { leaving = true }.foregroundStyle(Color.bad).padding(.top, 14)
                            .confirmationDialog("Se déconnecter de ce Mac ?", isPresented: $leaving, titleVisibility: .visible) {
                                Button("Se déconnecter", role: .destructive) { store.disconnect() }
                                Button("Annuler", role: .cancel) {}
                            }
                    }
                }
            }
            .padding(.horizontal, 12).padding(.vertical, 20)
            .frame(width: 280)
            .background(Color.card)
            NavigationStack {
                page.toolbar { ToolbarItem(placement: .topBarTrailing) { Button("Fermer", systemImage: "xmark") { dismiss() }.fontWeight(.light).foregroundStyle(Color.ink) } }
            }
            .id(topic)
        }
        .task { await readStates() }
        .onChange(of: topic) { _, _ in recall() }
        .presentationSizing(.page)
        .presentationBackground(Color.ground)
    }

    private func row(_ name: String, _ symbol: String, state: String? = nil, selected: Bool, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 14) {
                Image(systemName: symbol).fontWeight(.light).frame(width: 24).foregroundStyle(selected ? Color.amber : Color.muted).accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 1) {
                    Text(name).lineLimit(1).minimumScaleFactor(0.85)
                    if let state { Text(state).font(.caption).foregroundStyle(Color.muted).lineLimit(1) }
                }
            }
                .padding(.horizontal, 14).padding(.vertical, 4).frame(maxWidth: .infinity, minHeight: 42, alignment: .leading)
                .background(selected ? Color.raised : .clear, in: .rect(cornerRadius: 12))
                .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .hoverEffect()
        .accessibilityLabel(name)
        .accessibilityValue(state ?? "")
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    /// Lit ce que disent les rubriques, et le garde : la page s'ouvre ensuite sans attendre.
    private func readStates() async {
        guard let client = store.client else { return }
        recall()
        let accounts = Memory.kept("comptes") { AccountsModel() }
        await accounts.loadProfiles(client)
        recall()
        if let status = try? await client.remoteStatus() { Memory.values["distant.etat"] = status }
        recall()
        let permission = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
        Memory.values["systeme.permission"] = permission
        recall()
    }

    private func recall() {
        if let model = Memory.values["comptes"] as? AccountsModel, let book = model.book {
            let active = book.profiles.first { $0.provider == "claude" && book.isActive($0) }
            let used = active.flatMap { model.usage(of: $0)?.limits.mainWeek?.used }
            states[.accounts] = "\(book.profiles.count) compte\(book.profiles.count > 1 ? "s" : "")" + (used.map { " · \(Int($0.rounded())) %" } ?? "")
        }
        if let hud = (Memory.values["distant.etat"] as? RemoteStatus)?.hud {
            states[.remote] = hud.tailscale?.ip != nil ? "Réseau privé actif" : hud.tunnel?.running == true ? "Accès protégé actif" : "Réseau local"
        }
        if let permission = Memory.values["systeme.permission"] as? UNAuthorizationStatus {
            states[.system] = permission == .authorized || permission == .provisional ? "Notifications actives" : "Notifications coupées"
        }
    }

    @ViewBuilder private var page: some View {
        switch topic {
        case .accounts: AccountsSettings()
        case .remote: RemoteSettings()
        case .appearance: AppearanceSettings()
        case .shortcuts: ShortcutsSettings()
        case .system: SystemSettings()
        }
    }
}
