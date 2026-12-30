// Les modifications git : ce qui a changé, et pour une copie isolée, valider puis pousser.
import HudKit
import SwiftUI

struct SessionChangesView: View {
    let sessionId: String
    @Environment(Store.self) private var store
    @State private var git: SessionGit?
    @State private var patches: [SessionGit.Patch] = []
    @State private var copy: SessionCopy?
    @State private var closed: Set<Int> = []
    @State private var message = ""
    @State private var published: SessionPublished?
    @State private var pushing = false
    @State private var busy = false
    @State private var problem: String?
    @State private var failure: String?

    private var session: Session? { store.session(sessionId) }
    private var turning: Bool { session?.working == true || session?.waits == true }

    var body: some View {
        List { Group {
            if let problem {
                SessionRetry(message: "Impossible de lire l'état du dossier. " + problem) { Task { await load() } }.listRowSeparator(.hidden)
            } else if let git {
                if !git.repo {
                    Text("Ce dossier n'est pas un dépôt git : rien à comparer.").foregroundStyle(Color.muted)
                } else {
                    Section {
                        HStack(spacing: 8) {
                            if let branch = git.branch { Text("Branche \(branch)").lineLimit(1).foregroundStyle(Color.muted) }
                            Spacer()
                            Text("+\(git.added)").foregroundStyle(Color.ok).fontWeight(.semibold)
                            Text("−\(git.removed)").foregroundStyle(Color.bad).fontWeight(.semibold)
                        }
                        .font(.subheadline).monospacedDigit()
                    }
                    if let standing = git.worktree, let worktree = session?.worktree { copySection(standing, branch: worktree.branch) }
                    if patches.isEmpty && git.files.isEmpty { Text("Aucune modification en attente.").foregroundStyle(Color.muted) }
                    ForEach(patches) { patch in diff(patch, git.files.first { $0.path == patch.path }) }
                    // Ce que le diff ne porte pas : fichiers neufs, binaires, ou coupés par leur taille.
                    let others = git.files.filter { f in !patches.contains { $0.path == f.path } }
                    if !others.isEmpty {
                        Section(patches.isEmpty ? "Fichiers" : "Sans différences à montrer") {
                            ForEach(others) { f in
                                NavigationLink { SessionFileViewer(sessionId: sessionId, path: f.path) } label: { head(f.path, f) }
                            }
                        }
                    }
                }
            } else {
                Text("Lecture…").foregroundStyle(Color.muted)
            }
            }.unruled()
        }
        .listStyle(.plain)
        .environment(\.defaultMinListRowHeight, 12)
        .scrollContentBackground(.hidden)
        .ground()
        .navigationTitle("Fichiers modifiés")
        .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("Actualiser", systemImage: "arrow.clockwise") { Task { await load() } }.fontWeight(.light).foregroundStyle(Color.ink) } }
        .refreshable { await load() }
        .task(id: session?.status) { await load() }
        .sessionAlert($failure)
        .confirmationDialog(pushTitle + " ?", isPresented: $pushing, titleVisibility: .visible) {
            Button("Pousser") { Task { await publish() } }
            Button("Annuler", role: .cancel) {}
        } message: {
            Text("La branche \(session?.worktree?.branch ?? "") part vers le dépôt distant.")
        }
    }

    private var pushTitle: String { git?.worktree?.unpushed == nil ? "Pousser la branche et proposer la fusion" : "Pousser la branche" }

    private func copySection(_ standing: SessionGit.Standing, branch: String) -> some View {
        Section(caption: "Copie isolée \(branch)") {
            let text = standing.text(base: copy?.base)
            if !text.isEmpty { Text(text).font(.subheadline).foregroundStyle(Color.muted) }
            if turning {
                Text("L'agent travaille encore : valider et pousser attendent la fin du tour.").font(.footnote).foregroundStyle(Color.accentText)
            }
            switch standing.step {
            case .commit:
                TextField("Ce que ce travail apporte", text: $message, axis: .vertical)
                Button(busy ? "Validation…" : "Valider") { Task { await commit() } }
                    .buttonStyle(PrimaryButton())
                    .disabled(busy || turning || message.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            case .publish:
                Button(busy ? "Envoi…" : pushTitle) { pushing = true }.buttonStyle(PrimaryButton()).disabled(busy || turning)
            case .local:
                Text("Ce dépôt n'a pas de dépôt distant : la branche reste ici, à fusionner à la main.").font(.footnote).foregroundStyle(Color.muted)
            case .published, .nothing:
                EmptyView()
            }
            if let published {
                if let address = published.url, let url = URL(string: address), url.scheme == "https" {
                    Link("Ouvrir la demande de fusion", destination: url).foregroundStyle(Color.accentText)
                } else {
                    Text("La branche est poussée vers \(published.remote). Cet hébergeur n'a pas de page connue : ouvre la demande de fusion chez lui.").font(.footnote)
                }
            }
        }
        .listRowSeparator(.hidden)
    }

    private func head(_ path: String, _ file: SessionGit.File?) -> some View {
        HStack(spacing: 8) {
            Text(path).font(.footnote.monospaced().weight(.semibold)).lineLimit(1).truncationMode(.head)
            Spacer(minLength: 4)
            if let file {
                Text("+\(file.added)").foregroundStyle(Color.ok)
                Text("−\(file.removed)").foregroundStyle(Color.bad)
            }
        }
        .font(.footnote).monospacedDigit()
    }

    /// Une ligne de différence par rangée : la liste ne dessine que ce qu'on voit.
    /// Les rangées d'un fichier se joignent en un seul bloc arrondi.
    @ViewBuilder private func diff(_ patch: SessionGit.Patch, _ file: SessionGit.File?) -> some View {
        let open = !closed.contains(patch.id)
        // Le premier repère de position n'apprend rien ; les suivants séparent les passages.
        let lines = Array(patch.lines.drop { $0.hasPrefix("@@") })
        Section {
            Button {
                if open { closed.insert(patch.id) } else { closed.remove(patch.id) }
            } label: {
                head(patch.path, file)
                    .padding(.horizontal, 14).frame(minHeight: 44)
                    .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .contextMenu {
                SessionFileActions(sessionId: sessionId, path: patch.path, failure: $failure)
            }
            .block(Color.raised, top: true, bottom: !open || lines.isEmpty)
            if open {
                ForEach(Array(lines.enumerated()), id: \.offset) { index, line in
                    HStack(alignment: .top, spacing: 10) {
                        Text(line.hasPrefix("+") ? "+" : line.hasPrefix("-") ? "−" : " ").foregroundStyle(Color.muted)
                        Text(line.hasPrefix("@@") ? line : String(line.dropFirst()))
                            .foregroundStyle(line.hasPrefix("@@") ? Color.muted : Color.ink)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .font(.system(size: 11, design: .monospaced))
                    .padding(.horizontal, 14).padding(.vertical, 2)
                    .block(tint(line), top: false, bottom: index == lines.count - 1)
                }
            }
        }
    }

    private func tint(_ line: String) -> Color {
        if line.hasPrefix("+") { return Color.add }
        if line.hasPrefix("-") { return Color.del }
        return Color.raised.opacity(0.5)
    }

    private func load() async {
        guard let client = store.client else { return }
        do {
            let state = try await client.sessionGit(sessionId)
            patches = SessionGit.split(state.diff)
            git = state
            problem = nil
            if message.isEmpty, state.worktree?.step == .commit { message = SessionGit.commitHint(session?.title ?? "") }
        } catch {
            if !Task.isCancelled { problem = sessionSay(error) }
        }
        if session?.worktree != nil { copy = (try? await client.sessionCopy(sessionId)) ?? copy }
    }

    private func commit() async {
        guard let client = store.client else { return }
        busy = true
        defer { busy = false }
        do {
            try await client.sessionCommit(sessionId, message: message.trimmingCharacters(in: .whitespacesAndNewlines))
            message = ""
            published = nil
            await load()
        } catch { failure = sessionSay(error) }
    }

    private func publish() async {
        guard let client = store.client else { return }
        busy = true
        defer { busy = false }
        do {
            published = try await client.sessionPublish(sessionId)
            await load()
        } catch { failure = sessionSay(error) }
    }
}

private extension View {
    /// Un morceau de bloc : le fond suit la rangée, arrondi seulement aux deux bouts.
    func block(_ fill: Color, top: Bool, bottom: Bool) -> some View {
        let shape = UnevenRoundedRectangle(topLeadingRadius: top ? 16 : 0, bottomLeadingRadius: bottom ? 16 : 0,
                                           bottomTrailingRadius: bottom ? 16 : 0, topTrailingRadius: top ? 16 : 0)
        return background(fill, in: shape)
            .listRowInsets(EdgeInsets(top: 0, leading: 12, bottom: 0, trailing: 12))
            .listRowSeparator(.hidden)
            .listRowBackground(Color.clear)
    }
}
