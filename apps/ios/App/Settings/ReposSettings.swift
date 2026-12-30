// Les dépôts git de la machine, et les agents qui y travaillent.
import HudKit
import SwiftUI

private let forges: [(id: String, name: String)] = [
    ("github", "GitHub"), ("gitlab", "GitLab"), ("gerrit", "Gerrit"), ("bitbucket", "Bitbucket"),
    ("azure", "Azure DevOps"), ("other", "Git distant"), ("local", "Sur ce poste seulement"),
]

private func forgeName(_ id: String) -> String { forges.first { $0.id == id }?.name ?? id }

private func dirtyText(_ repo: GitRepo) -> String {
    let n = repo.dirty ?? 0
    return n > 0 ? Labels.pluriel(n, "modification") : "Tout est enregistré"
}

struct ReposSettings: View {
    /// Ferme la feuille des réglages, pour aller à une session.
    let close: () -> Void
    @Environment(Store.self) private var store
    @Kept("depots") private var repos: [GitRepo]?
    @State private var error: String?
    @State private var scanning = false
    @State private var query = ""
    @State private var forge = ""

    private var found: [GitRepo] {
        let q = query.trimmingCharacters(in: .whitespaces)
        return (repos ?? []).filter { repo in
            guard forge.isEmpty || repo.forge == forge else { return false }
            if q.isEmpty { return true }
            let words = [repo.name, repo.path, repo.branch ?? ""] + (repo.remotes ?? []).map(\.url) + (repo.agents ?? []).map(\.title)
            return words.contains { $0.localizedCaseInsensitiveContains(q) }
        }
    }

    var body: some View {
        SettingsList(title: "Dépôts Git", intro: repos.map { all in
            let dirty = all.count { ($0.dirty ?? 0) > 0 }
            return "\(all.count) dépôt\(all.count > 1 ? "s" : "")" + (dirty > 0 ? ", dont \(dirty) avec des changements." : ".")
        } ?? "Les dépôts que tes agents touchent.") {
            if let repos {
                Section {
                    Picker("Forge", selection: $forge) {
                        Text("Tous (\(repos.count))").tag("")
                        ForEach(forges, id: \.id) { f in
                            let count = repos.count { $0.forge == f.id }
                            if count > 0 { Text("\(f.name) (\(count))").tag(f.id) }
                        }
                    }
                }
                Section {
                    if found.isEmpty { Text("Aucun dépôt Git ne correspond.").foregroundStyle(Color.muted) }
                    ForEach(found) { repo in
                        NavigationLink { RepoPage(repo: repo, close: close) } label: {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(repo.name).lineLimit(1)
                                Text([forgeName(repo.forge), repo.branch, dirtyText(repo)].compactMap { $0 }.joined(separator: " · "))
                                    .font(.footnote).foregroundStyle(Color.muted).lineLimit(1)
                            }
                        }
                    }
                }
            } else if let error {
                Section { SettingsRetry(message: error) { Task { await scan() } } }
            } else {
                Section { SettingsWaiting(text: "Scan des dépôts Git…") }
            }
        }
        .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Dépôt, remote, branche ou agent")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                if scanning { ProgressView() } else { Button("Actualiser", systemImage: "arrow.clockwise") { Task { await scan() } }.fontWeight(.light).foregroundStyle(Color.ink) }
            }
        }
        .task { await scan() }
        .refreshable { await scan() }
    }

    private func scan() async {
        guard let client = store.client else { return }
        scanning = true
        defer { scanning = false }
        do {
            repos = try await client.gitRepos()
            error = nil
        } catch {
            if !Task.isCancelled { self.error = settingsErrorText(error) }
        }
    }
}

private struct RepoPage: View {
    let repo: GitRepo
    let close: () -> Void
    @Environment(Store.self) private var store

    var body: some View {
        SettingsList(title: repo.name) {
            Section {
                LabeledContent("Forge", value: forgeName(repo.forge))
                if let branch = repo.branch { LabeledContent("Branche", value: branch) }
                LabeledContent("État", value: dirtyText(repo))
                Text(repo.path).font(.footnote.monospaced()).foregroundStyle(Color.muted).textSelection(.enabled)
            }
            if let remotes = repo.remotes, !remotes.isEmpty {
                Section(caption: "Remotes") {
                    ForEach(remotes, id: \.self) { remote in
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(remote.name)
                                Text(remote.url).font(.caption.monospaced()).foregroundStyle(Color.muted).lineLimit(1).truncationMode(.middle)
                            }
                            Spacer()
                            CopyButton(text: remote.url)
                        }
                    }
                }
            }
            Section(caption: "Agents") {
                if (repo.agents ?? []).isEmpty { Text("Aucune session liée").foregroundStyle(Color.muted) }
                ForEach(repo.agents ?? []) { agent in
                    Button {
                        close()
                        store.open(agent.id)
                    } label: {
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(agent.title).lineLimit(2)
                                Text(providerName(agent.provider) + (agent.archived == true ? " · archivé" : "")).font(.footnote).foregroundStyle(Color.muted)
                            }
                            Spacer()
                            Image(systemName: "arrow.up.forward").font(.footnote).foregroundStyle(Color.muted)
                        }
                        .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }
}
