// L'assistant d'import : sessions Claude (app et terminal) ou conversations Antigravity.
import HudKit
import SwiftUI

struct ImportSettings: View {
    @Environment(Store.self) private var store
    @State private var source = "claude"
    @State private var busy = false
    @State private var error: String?
    @State private var done: String?

    @State private var includeCli = false
    @State private var preview: ClaudeImportPreview?

    @State private var conversations: [AntigravityItem]?
    @State private var available = true
    @State private var chosen: Set<String> = []
    /// Pour une conversation cochée : la session à laquelle la relier, ou rien pour l'importer à part.
    @State private var merge: [String: String] = [:]

    var body: some View {
        SettingsList(title: "Importer des sessions") {
            Section {
                Picker("Origine", selection: $source) {
                    Text("Claude").tag("claude")
                    Text("Antigravity").tag("antigravity")
                }
                .pickerStyle(.segmented)
                .listRowBackground(Color.clear)
            }
            if let done { Section { Text(done) } }
            if let error {
                Section { SettingsRetry(message: error) { Task { await load(force: true) } } }
            }
            if source == "claude" { claude } else { antigravity }
        }
        .task(id: source + (includeCli ? "+" : "")) { await load() }
        .onChange(of: source) { done = nil; error = nil }
    }

    @ViewBuilder private var claude: some View {
        Section {
            if let preview {
                Text(summary(preview))
                Text("Reprend le rangement exact de l'app Claude Desktop (sections, épinglés, sessions actives). Leur historique est relu directement depuis le disque en arrière-plan.")
                    .font(.footnote).foregroundStyle(Color.muted)
            } else if error == nil {
                SettingsWaiting(text: "Lecture des sessions Claude (app Desktop + CLI / tmux)…")
            }
            SettingsToggle(name: "Inclure aussi les sessions Claude CLI / tmux hors app", hint: "Au plus la dernière de chaque dossier", isOn: $includeCli)
        }
        Section {
            Button(busy ? "Import en cours…" : "Importer les sessions Claude") { importClaude() }
                .disabled(busy || preview == nil)
        }
    }

    private func summary(_ p: ClaudeImportPreview) -> String {
        let names = p.sections ?? []
        var text = Labels.pluriel(p.sessions, "session trouvée", "sessions trouvées") + " dans " + Labels.pluriel(names.count, "section")
        if !names.isEmpty { text += " (\(names.joined(separator: ", ")))" }
        if let cli = p.cliSessions, cli > 0 { text += " · dont " + Labels.pluriel(cli, "session") + " CLI (terminal / tmux)" }
        return text + "."
    }

    @ViewBuilder private var antigravity: some View {
        if let conversations {
            if !available {
                Section { Text("Aucune base de conversations Antigravity trouvée sur cette machine.").foregroundStyle(Color.muted) }
            } else if conversations.isEmpty {
                Section { Text("Aucune conversation Antigravity trouvée dans les dossiers autorisés de HUD.").foregroundStyle(Color.muted) }
            } else {
                Section {
                    ForEach(conversations) { item in
                        row(item)
                        if chosen.contains(item.id), let matches = item.matches, !matches.isEmpty {
                            Picker("Action", selection: Binding(get: { merge[item.id] ?? "" }, set: { merge[item.id] = $0 })) {
                                ForEach(matches) { m in Text("Relier à « \(m.title) » (\(providerName(m.provider))) — sans doublon").tag(m.id) }
                                Text("Importer comme session séparée").tag("")
                            }
                            .pickerStyle(.navigationLink)
                            .font(.footnote)
                        }
                    }
                } header: { Group {
                    HStack {
                        Text(Labels.pluriel(conversations.count, "conversation") + " dans tes dossiers autorisés")
                        Spacer()
                        Button(allChosen ? "Rien" : "Tout cocher") {
                            chosen = allChosen ? [] : Set(conversations.filter { $0.imported != true }.map(\.id))
                        }
                        .font(.footnote)
                    }
                    }.captioned()
                }
                Section {
                    Button(busy ? "Import en cours…" : "Importer la sélection (\(chosen.count))") { importAntigravity() }
                        .disabled(busy || chosen.isEmpty)
                }
            }
        } else if error == nil {
            Section { SettingsWaiting(text: "Recherche des conversations Antigravity sur cette machine…") }
        }
    }

    private var allChosen: Bool {
        let fresh = (conversations ?? []).filter { $0.imported != true }.map(\.id)
        return !fresh.isEmpty && fresh.allSatisfy(chosen.contains)
    }

    private func row(_ item: AntigravityItem) -> some View {
        let checked = chosen.contains(item.id)
        return Button {
            if checked { chosen.remove(item.id) } else { chosen.insert(item.id) }
        } label: {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: checked ? "checkmark.circle.fill" : "circle").foregroundStyle(checked ? Color.amber : Color.muted)
                VStack(alignment: .leading, spacing: 2) {
                    Text(item.title).lineLimit(2)
                    Text([item.source == "cli" ? "CLI" : "App", state(item)].compactMap { $0 }.joined(separator: " · ")).font(.footnote).foregroundStyle(Color.muted).lineLimit(1)
                    Text(item.cwd).font(.caption.monospaced()).foregroundStyle(Color.muted).lineLimit(1).truncationMode(.head)
                    Text(dateLine(item)).font(.caption).foregroundStyle(Color.muted)
                }
                Spacer(minLength: 0)
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(checked ? .isSelected : [])
    }

    private func state(_ item: AntigravityItem) -> String? {
        if let linked = item.linkedTo { return "Liée à \(linked.title)" }
        if item.imported == true { return "Déjà dans HUD" }
        if let match = item.matches?.first { return "Même dossier que \(match.title)" }
        return nil
    }

    private func dateLine(_ item: AntigravityItem) -> String {
        var parts: [String] = []
        if let at = item.updatedAt {
            parts.append("Modifiée le " + Date(timeIntervalSince1970: at / 1000).formatted(.dateTime.day(.twoDigits).month(.twoDigits).year().locale(Locale(identifier: "fr_FR"))))
        }
        if let steps = item.stepCount { parts.append("\(steps) étapes") }
        return parts.joined(separator: " · ")
    }

    private func load(force: Bool = false) async {
        guard let client = store.client else { return }
        error = nil
        do {
            if source == "claude" {
                preview = nil
                preview = try await client.claudeImportPreview(includeCli: includeCli)
            } else if conversations == nil || force {
                try await readConversations(client)
            }
        } catch {
            if !Task.isCancelled { self.error = settingsErrorText(error) }
        }
    }

    private func readConversations(_ client: HudClient) async throws {
        let list = try await client.antigravityConversations()
        let found = list.conversations ?? []
        available = list.available ?? true
        conversations = found
        // Ce qui n'est pas encore là est coché, relié à la première session qui lui ressemble.
        chosen = Set(found.filter { $0.imported != true }.map(\.id))
        merge = Dictionary(found.compactMap { item in
            item.imported != true ? item.matches?.first.map { (item.id, $0.id) } : nil
        }, uniquingKeysWith: { first, _ in first })
    }

    private func importClaude() {
        guard let client = store.client else { return }
        busy = true
        error = nil
        Task {
            error = await settingsAttempt {
                let r = try await client.importClaude(includeCli: includeCli)
                done = "Import terminé : " + [Labels.pluriel(r.created, "ajoutée"), Labels.pluriel(r.updated, "mise à jour", "mises à jour"), Labels.pluriel(r.sections ?? 0, "section créée", "sections créées")].joined(separator: ", ") + "."
            }
            busy = false
        }
    }

    private func importAntigravity() {
        guard let client = store.client else { return }
        busy = true
        error = nil
        let ids = (conversations ?? []).map(\.id).filter(chosen.contains)
        let links = merge.filter { chosen.contains($0.key) && !$0.value.isEmpty }
        Task {
            error = await settingsAttempt {
                let r = try await client.importAntigravity(ids: ids, mergeInto: links)
                let linked = r.linked ?? 0
                done = [Labels.pluriel(linked, "reliée"), Labels.pluriel(r.created, "ajoutée"), Labels.pluriel(max(0, r.updated - linked), "mise à jour", "mises à jour")].joined(separator: ", ") + "."
                try await readConversations(client)
                chosen = []
            }
            busy = false
        }
    }
}
