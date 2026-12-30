// Connecteurs MCP, plug-ins et règles d'autorisation, pour le dossier en cours.
import HudKit
import SwiftUI

struct ExtrasSettings: View {
    @Environment(Store.self) private var store
    @Kept("extras.plugins") private var plugins: [Extras.Plugin]?
    @State private var connectors: [Extras.Connector] = Memory.values["extras.connecteurs"] as? [Extras.Connector] ?? []
    @State private var rules: PermissionRules?
    @State private var error: String?
    @State private var failure: String?
    @State private var toggling: String?

    /// Comme l'écran web : le dossier de la session ouverte, sinon celui d'une nouvelle session.
    private var cwd: String? {
        if let id = store.openId, let s = store.session(id) { return s.cwd }
        let last = UserDefaults.standard.string(forKey: "dossier") ?? ""
        return last.isEmpty ? nil : last
    }

    var body: some View {
        SettingsList(title: "Services branchés et extensions", intro: plugins.map { all in
            Labels.pluriel(all.count { $0.enabled }, "extension active", "extensions actives") + ", " + Labels.pluriel(connectors.count, "service branché", "services branchés") + "."
        } ?? "Ce que tes agents peuvent appeler.") {
            if let plugins {
                Section(caption: "Extensions") {
                    if plugins.isEmpty { Text("Aucune extension détectée.").foregroundStyle(Color.muted) }
                    ForEach(plugins, id: \.key) { plugin in
                        SettingsToggle(name: plugin.name, hint: providerName(plugin.provider), isOn: Binding(get: { plugin.enabled }, set: { toggle(plugin, $0) }))
                            .disabled(toggling != nil)
                    }
                }
                Section(caption: "Services branchés") {
                    if connectors.isEmpty { Text("Aucun serveur MCP configuré.").foregroundStyle(Color.muted) }
                    ForEach(connectors) { c in
                        NavigationLink {
                            SettingsList(title: c.name) {
                                LabeledContent("Origine", value: origin(c))
                                LabeledContent("Transport", value: c.transport)
                                if let cwd { LabeledContent("Dossier", value: cwd) }
                            }
                        } label: {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(c.name).lineLimit(1)
                                Text(c.provider == "shared" ? "Partagé" : providerName(c.provider)).font(.footnote).foregroundStyle(Color.muted)
                            }
                        }
                    }
                }
                if let rules, rules.allowCount > 0 || rules.denyCount > 0 {
                    Section(caption: "Autorisations") {
                        rulesRow("Autorisées", rules.allowCount, rules.allow ?? [])
                        rulesRow("Refusées", rules.denyCount, rules.deny ?? [])
                    }
                }
            } else if let error {
                Section { SettingsRetry(message: error) { Task { await load() } } }
            } else {
                Section {
                    SettingsWaiting(text: "Lecture des extensions…")
                    SettingsWaiting(text: "Lecture des serveurs MCP…")
                }
            }
        }
        .task { await load() }
        .refreshable { await load() }
        .settingsFailure($failure)
    }

    private func origin(_ c: Extras.Connector) -> String {
        let who = c.provider == "shared" ? "Partagé (projet)" : providerName(c.provider)
        return who + " · " + (c.scope == "project" ? "projet" : "utilisateur")
    }

    @ViewBuilder private func rulesRow(_ title: String, _ count: Int, _ rules: [String]) -> some View {
        if rules.isEmpty {
            LabeledContent(title, value: "\(count)")
        } else {
            NavigationLink {
                SettingsList(title: title) {
                    ForEach(Array(rules.enumerated()), id: \.offset) { Text($0.element).font(.caption.monospaced()).textSelection(.enabled) }
                }
            } label: {
                LabeledContent(title, value: "\(count)")
            }
        }
    }

    private func load() async {
        guard let client = store.client else { return }
        do {
            let detail = try await client.extrasDetail(cwd: cwd)
            plugins = detail.extras.plugins
            connectors = detail.extras.connectors
            Memory.values["extras.connecteurs"] = connectors
            rules = detail.permissions
            error = nil
        } catch {
            if !Task.isCancelled { self.error = settingsErrorText(error) }
        }
    }

    private func toggle(_ plugin: Extras.Plugin, _ on: Bool) {
        guard let client = store.client else { return }
        toggling = plugin.key
        let folder = cwd
        Task {
            failure = await settingsAttempt {
                let fresh = try await client.togglePlugin(provider: plugin.provider, id: plugin.id, enabled: on, cwd: folder)
                plugins = fresh.plugins
                connectors = fresh.connectors
            }
            toggling = nil
        }
    }
}

private extension Extras.Plugin {
    /// Un même identifiant peut exister chez Claude et chez Antigravity.
    var key: String { provider + "/" + id }
}
