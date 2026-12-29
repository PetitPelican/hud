// Les réglages, ouverts depuis le tiroir (iPhone) ou la colonne (iPad) : une liste de sujets, une page par sujet.
import HudKit
import SwiftUI

struct SettingsSheet: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var leaving = false
    @Environment(PadState.self) private var pad: PadState?

    var body: some View {
        if pad != nil { PadSettings() } else { phone }
    }

    private var phone: some View {
        NavigationStack {
            SettingsList(title: "Réglages") {
                Section {
                    topic("Comptes", "person.crop.circle") { AccountsSettings() }
                    topic("Accès distant", "antenna.radiowaves.left.and.right") { RemoteSettings() }
                }
                Section {
                    topic("Apparence", "circle.lefthalf.filled") { AppearanceSettings() }
                    topic("Système et notifications", "bell.badge") { SystemSettings() }
                }
                Section { LabeledContent("Adresse", value: store.client?.base.host() ?? "") }
                Section("Version") { VersionRows() }
                Section {
                    Button("Se déconnecter", role: .destructive) { leaving = true }
                        .tint(Color.bad)
                        .confirmationDialog("Se déconnecter de ce Mac ?", isPresented: $leaving, titleVisibility: .visible) {
                            Button("Se déconnecter", role: .destructive) { store.disconnect() }
                            Button("Annuler", role: .cancel) {}
                        }
                }
            }
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Fermer", systemImage: "xmark") { dismiss() }.fontWeight(.light).foregroundStyle(Color.ink) } }
        }
        .presentationDetents([.large])
        // Le verre d'iOS laisserait paraître le bouton de la liste à travers la feuille.
        .presentationBackground(Color.ground)
    }

    private func topic<Page: View>(_ title: String, _ symbol: String, @ViewBuilder page: () -> Page) -> some View {
        NavigationLink(destination: page()) { Label { Text(title) } icon: { Image(systemName: symbol).fontWeight(.light).foregroundStyle(Color.ink) } }
    }
}

/// La version de l'app, avec sa date de fabrication, et celle du service qui tourne sur le Mac.
struct VersionRows: View {
    @Environment(Store.self) private var store
    @State private var service = "…"

    static var app: String {
        let info = Bundle.main.infoDictionary
        let version = info?["CFBundleShortVersionString"] as? String ?? "?"
        // Le numéro de fabrication est la date de signature : aaMMjjHHmm.
        let format = DateFormatter()
        format.locale = Locale(identifier: "en_US_POSIX")
        format.dateFormat = "yyMMddHHmm"
        guard let build = info?["CFBundleVersion"] as? String, build.count == 10, let date = format.date(from: build) else { return version }
        format.dateFormat = "dd/MM HH:mm"
        return "\(version) · \(format.string(from: date))"
    }

    var body: some View {
        LabeledContent("Cette app", value: Self.app)
        LabeledContent("Service du Mac", value: service)
            .task { service = (try? await store.client?.serviceVersion()) ?? "injoignable" }
    }
}

struct DensityApplied: ViewModifier {
    @AppStorage(Density.key) private var density = Density.normal

    func body(content: Content) -> some View {
        content
            // La densité choisie se repose à chaque lancement : les onglets sont là avant tout le reste.
            .onAppear { density.apply() }
            .onChange(of: density) { _, now in now.apply() }
            .onReceive(NotificationCenter.default.publisher(for: UIContentSizeCategory.didChangeNotification)) { _ in density.apply() }
    }
}
