// Importer et espace : reprendre ses sessions d'ailleurs, ranger les sections, voir les dossiers autorisés.
import HudKit
import SwiftUI

/// « Repris : … » : ce qu'un rangement repris a changé.
private func arrangementReport(_ r: ImportOutcome) -> String {
    var text = "Repris : " + [Labels.pluriel(r.created, "session ajoutée", "sessions ajoutées"), Labels.pluriel(r.updated, "remise à sa place", "remises à leur place"), Labels.pluriel(r.sections ?? 0, "section créée", "sections créées")].joined(separator: ", ") + "."
    if let skipped = r.skipped, !skipped.isEmpty {
        text += " Laissées de côté : " + skipped.map { "\($0.title) (\($0.reason))" }.joined(separator: " ; ")
    }
    return text
}

struct WorkspaceSettings: View {
    @Environment(Store.self) private var store
    @Kept("dossiers") private var folders: [FolderInfo]?
    @State private var foldersError: String?
    @State private var failure: String?
    @State private var confirmation: SettingsConfirmation?
    @State private var adding = false
    @State private var renaming: ListSection?
    @State private var name = ""
    @State private var looking = false
    @State private var done: String?

    private var sections: [ListSection] { store.sections.sorted { $0.position < $1.position } }

    var body: some View {
        SettingsList(title: "Importer et ranger", intro: Labels.pluriel(sections.count, "section") + " dans ta liste.") {
            Section {
                NavigationLink { ImportSettings() } label: { Text("Importer des sessions") }
                Button("Nouvelle section") {
                    name = ""
                    adding = true
                }
                .foregroundStyle(Color.accentText)
                if looking {
                    SettingsWaiting(text: "Lecture de l'app Claude…")
                } else {
                    Button { look() } label: {
                        Text("Reprendre le rangement de Claude").frame(maxWidth: .infinity, alignment: .leading).contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                }
            } footer: { if let done { Text(done) } }

            if !sections.isEmpty {
                Section(caption: "Sections") {
                    ForEach(sections) { section in
                        Button {
                            name = section.name
                            renaming = section
                        } label: {
                            Text(section.name).frame(maxWidth: .infinity, alignment: .leading).contentShape(.rect)
                        }
                        .buttonStyle(.plain)
                        .swipeActions {
                            Button("Supprimer") { remove(section) }.tint(Color.bad)
                        }
                    }
                    .onMove { move(from: $0, to: $1) }
                }
            }

            Section(caption: "Dossiers autorisés") {
                if let folders {
                    if folders.isEmpty { Text("Aucun projet trouvé dans les racines configurées.").foregroundStyle(Color.muted) }
                    ForEach(folders) { folder in
                        NavigationLink(folder.name) {
                            SettingsList(title: folder.name) {
                                Section {
                                    Text(folder.path).font(.callout.monospaced()).textSelection(.enabled)
                                    if folder.git == true { LabeledContent("Git", value: "Oui") }
                                }
                            }
                        }
                    }
                } else if let foldersError {
                    SettingsRetry(message: foldersError) { Task { await load() } }
                } else {
                    SettingsWaiting(text: "Lecture des dossiers…")
                }
            }
        }
        .toolbar { if !sections.isEmpty { ToolbarItem(placement: .topBarTrailing) { EditButton() } } }
        .task { await load() }
        .alert("Nouvelle section", isPresented: $adding) {
            TextField("Nouvelle section", text: $name)
            Button("Ajouter") { add() }
            Button("Annuler", role: .cancel) {}
        }
        .alert("Renommer la section", isPresented: Binding(get: { renaming != nil }, set: { if !$0 { renaming = nil } }), presenting: renaming) { section in
            TextField("Nom", text: $name)
            Button("Renommer") { rename(section) }
            Button("Annuler", role: .cancel) {}
        }
        .settingsFailure($failure)
        .settingsConfirm($confirmation)
    }

    private func load() async {
        guard let client = store.client else { return }
        if let fresh = try? await client.listSections() { store.sections = fresh }
        do {
            folders = try await client.serviceInfo().projects ?? []
            foldersError = nil
        } catch {
            if !Task.isCancelled { foldersError = settingsErrorText(error) }
        }
    }

    /// Un geste sur les sections, puis on relit ce que HUD a gardé.
    private func perform(_ work: @escaping @MainActor (HudClient) async throws -> Void) {
        guard let client = store.client else { return }
        Task {
            failure = await settingsAttempt { try await work(client) }
            if let fresh = try? await client.listSections() { store.sections = fresh }
        }
    }

    private func add() {
        let clean = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty else { return }
        perform { try await $0.addSection(clean) }
    }

    private func rename(_ section: ListSection) {
        let clean = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty, clean != section.name else { return }
        perform { try await $0.renameSection(section.id, name: clean) }
    }

    private func remove(_ section: ListSection) {
        confirmation = SettingsConfirmation(title: "Supprimer « \(section.name) » ?", message: "Ses sessions retournent dans Récents ; aucune n'est supprimée.", button: "Supprimer") {
            perform { try await $0.removeSection(section.id) }
        }
    }

    /// La section déplacée prend une position entre ses deux voisines : un seul envoi.
    private func move(from source: IndexSet, to destination: Int) {
        let before = sections
        guard let index = source.first, before.indices.contains(index) else { return }
        let moved = before[index]
        var list = before
        list.move(fromOffsets: source, toOffset: destination)
        guard let i = list.firstIndex(where: { $0.id == moved.id }), i != index else { return }
        let above = i > 0 ? list[i - 1].position : nil
        let below = i + 1 < list.count ? list[i + 1].position : nil
        let position: Double = if let above, let below { (above + below) / 2 } else if let above { above + 1 } else if let below { below - 1 } else { moved.position }
        list[i].position = position
        store.sections = list
        perform { try await $0.moveSection(moved.id, position: position) }
    }

    private func look() {
        guard let client = store.client else { return }
        looking = true
        done = nil
        Task {
            failure = await settingsAttempt {
                let p = try await client.claudeImportPreview(includeCli: false)
                let names = p.sections ?? []
                let launched = (p.linked ?? 0) > 0 ? " (" + Labels.pluriel(p.linked ?? 0, "lancée") + " par une autre)" : ""
                confirmation = SettingsConfirmation(
                    title: "Reprendre le rangement ?",
                    message: "L'app Claude de cette machine a \(Labels.pluriel(p.sessions, "session"))\(launched) dans \(Labels.pluriel(names.count, "section")) : \(names.joined(separator: ", ")).\n\nHUD reprend les sections et chaque session avec sa section et sa conversation. Rien n'est changé dans l'app Claude. Ne fais pas travailler un même agent dans les deux à la fois.",
                    button: "Reprendre", destructive: false
                ) {
                    perform { done = arrangementReport(try await $0.importClaude(includeCli: false)) }
                }
            }
            looking = false
        }
    }
}
