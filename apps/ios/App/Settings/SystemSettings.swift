// Système et notifications : les alertes de l'iPhone, la machine du service, l'état des sessions.
import HudKit
import SwiftUI
import UserNotifications

private func alertPermission() async -> UNAuthorizationStatus {
    await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
}

struct SystemSettings: View {
    @Environment(Store.self) private var store
    @Environment(\.scenePhase) private var phase
    @Environment(\.openURL) private var openURL
    @Kept("systeme.permission") private var permission: UNAuthorizationStatus?
    @Kept("systeme.machine") private var machine: String?

    var body: some View {
        let live = store.sessions.filter { $0.archived != true }
        let busy = live.count { $0.working || $0.waits }
        SettingsList(title: "Système et notifications", intro: "Notifications \(permissionText.lowercased()), service \(store.online ? "relié" : "injoignable").") {
            Section {
                LabeledContent("Alertes iPhone", value: store.alertState)
                LabeledContent("Autorisation iOS", value: permissionText)
                Button("Ouvrir les réglages d'iOS") {
                    if let url = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(url) }
                }
            } header: { Group {
                Text("Notifications")
                }.captioned()
            }
            Section(caption: "Service et machine") {
                LabeledContent(machine ?? "Machine du service", value: store.online ? "Relié en temps réel" : "Injoignable")
                LabeledContent("Adresse", value: store.client?.base.host() ?? "")
                VersionRows()
                if !store.online { Text("Reconnexion automatique.").font(.footnote).foregroundStyle(Color.muted) }
            }
            Section(caption: "État des sessions") {
                HStack {
                    Text(busy == 0 ? Labels.pluriel(live.count, "session active, au repos", "sessions actives, toutes au repos") : Labels.pluriel(busy, "session") + " au travail ou en attente sur \(live.count)")
                    Spacer()
                    Text(busy == 0 ? "Au repos" : "\(busy) en cours").font(.footnote.weight(.semibold)).foregroundStyle(busy == 0 ? Color.muted : Color.amber)
                }
            }
        }
        // De retour des réglages d'iOS, l'autorisation a pu changer.
        .task(id: phase) { permission = await alertPermission() }
        .task { machine = try? await store.client?.serviceInfo().machine }
    }

    private var permissionText: String {
        switch permission {
        case .authorized, .provisional, .ephemeral: "Autorisées"
        case .denied: "Refusées"
        case .notDetermined: "Pas encore demandée"
        default: "…"
        }
    }
}
