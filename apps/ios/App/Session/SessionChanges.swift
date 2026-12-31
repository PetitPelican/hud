// Les modifications git : ce qui a changé, puis faire un commit et pousser.
import HudKit
import SwiftUI

struct SessionChangesView: View {
    let sessionId: String
    @Environment(Store.self) private var store
    @Environment(\.closePanel) private var closePanel
    @State private var repo: Repo?
    @State private var patches: [SessionGit.Patch] = []
    @State private var choice: [String: Bool] = [:]
    /// Chaque feuille reçoit ce qu'elle montre à l'ouverture et tient son propre état : sur iPad, une feuille lue
    /// sur l'écran d'en dessous reste figée sur ses valeurs d'avant.
    @State private var committing: CommitDraft?
    @State private var pushing: PushDraft?
    /// Le message d'un commit refusé se retrouve.
    @State private var kept = ""
    @State private var refused: (title: String, why: String)?
    @State private var busy = false
    @State private var problem: String?
    @State private var failure: String?

    private var session: Session? { store.session(sessionId) }
    private var files: [Repo.File] { repo?.fichiers ?? [] }
    private var picked: [Repo.File] { files.filter { choice[$0.path] ?? $0.ticked } }
    private var outgoing: Int { repo?.envoi?.total ?? 0 }
    private var working: Bool { repo?.travail == true }

    var body: some View {
        List { Group {
            if let problem {
                SessionRetry(message: "Impossible de lire l'état du dossier. " + problem) { Task { await load() } }.listRowSeparator(.hidden)
            } else if let repo {
                if !repo.repo {
                    Text("Ce dossier n'est pas un dépôt git : rien à comparer.").foregroundStyle(Color.muted)
                } else {
                    waiting(repo)
                    if working { Text("L'agent travaille : commit et envoi attendent la fin de son tour.").font(.footnote).foregroundStyle(Color.accentText) }
                    if let why = repo.verification { Text("Dernière lecture du serveur impossible : \(why)").font(.footnote).foregroundStyle(Color.muted) }
                    if let address = repo.copie?.fusion, let url = URL(string: address), url.scheme == "https" {
                        Link("Ouvrir la demande de fusion", destination: url).foregroundStyle(Color.accentText)
                    }
                    if files.isEmpty { Text("Aucune modification en attente.").foregroundStyle(Color.muted) }
                    group("Écrits par cet agent", agent: true)
                    group("Modifiés par ailleurs", agent: false)
                }
            } else {
                Text("Lecture…").foregroundStyle(Color.muted)
            }
            }.unruled()
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .ground()
        .navigationTitle("Modifications")
        .toolbar {
            if let branch = repo?.branche {
                ToolbarItem(placement: .topBarTrailing) { Text(branch).font(.footnote.monospaced()).foregroundStyle(Color.muted).lineLimit(1).fixedSize() }
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) { bar }
        .refreshable { await load(check: true) }
        .task(id: session?.status) { await load() }
        .sessionAlert($failure)
        .sheet(item: $committing) { draft in
            CommitSheet(draft: draft) { text in await commit(draft.files, text) }
        }
        .sheet(item: $pushing) { draft in
            PushSheet(repo: draft.repo) { await push(draft.repo) }
        }
    }

    @ViewBuilder private func waiting(_ repo: Repo) -> some View {
        if let refused {
            banner(refused.title, refused.why, tint: Color.bad) {
                Button("Demander à l'agent") { ask("Sur la branche \(repo.branche ?? "(aucune)"), mon geste git a été refusé : « \(refused.why) ». Règle la cause sans envoi forcé et sans perdre de travail.") }
            }
        }
        if let late = repo.retard, late > 0 {
            banner(Labels.pluriel(late, "commit", "commits") + " à récupérer d'abord", "Quelqu'un a envoyé du travail sur \(repo.branche ?? "cette branche")", tint: Color.amber) {
                Button("Récupérer") { Task { await run("Récupération impossible") { try await $0.repoFetch(sessionId) } } }.disabled(working || busy)
            }
        } else if outgoing > 0, let host = repo.distant?.hote {
            banner(Labels.pluriel(outgoing, "commit", "commits") + " à envoyer", repo.envoi?.base == nil ? "La branche sera créée sur \(host)" : "Pas encore sur \(host)", tint: Color.amber) {
                Button("Pousser") { openPush() }.disabled(working || busy)
            }
        } else if repo.distant == nil, repo.head != nil {
            Text("Ce dépôt reste sur ce poste : aucun GitHub ou équivalent n'y est relié.").font(.footnote).foregroundStyle(Color.muted)
        }
    }

    private func banner(_ title: String, _ detail: String, tint: Color, @ViewBuilder button: () -> some View) -> some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.subheadline.weight(.semibold))
                Text(detail).font(.footnote).foregroundStyle(Color.muted)
            }
            Spacer(minLength: 4)
            button().buttonStyle(.bordered).tint(tint)
        }
        .padding(14)
        .background(tint.opacity(0.12), in: .rect(cornerRadius: 16))
        .listRowSeparator(.hidden)
    }

    @ViewBuilder private func group(_ title: String, agent: Bool) -> some View {
        let list = files.filter { $0.agent == agent }
        if !list.isEmpty {
            Section(caption: title) {
                ForEach(list) { row($0) }
            }
            .listRowSeparator(.hidden)
        }
    }

    private func row(_ file: Repo.File) -> some View {
        let on = choice[file.path] ?? file.ticked
        let name = SessionFile.baseName(file.path)
        return HStack(spacing: 12) {
            Button { choice[file.path] = !on } label: {
                Image(systemName: on ? "checkmark.square.fill" : "square").font(.title3).foregroundStyle(on ? Color.amber : Color.muted)
                    .frame(width: 32, height: 44).contentShape(.rect)
            }
            .buttonStyle(.plain)
            .disabled(file.etat == "conflit")
            .accessibilityLabel("Prendre \(name)")
            .accessibilityAddTraits(on ? .isSelected : [])
            NavigationLink {
                if let patch = patches.first(where: { $0.path == file.path }) { PatchView(sessionId: sessionId, patch: patch) }
                else { SessionFileViewer(sessionId: sessionId, path: file.path) }
            } label: {
                HStack(spacing: 8) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(name).strikethrough(file.etat == "supprimé").lineLimit(1)
                        let folder = String(file.path.dropLast(name.count + (file.path.count > name.count ? 1 : 0)))
                        if !folder.isEmpty { Text(folder).font(.caption).foregroundStyle(Color.muted).lineLimit(1).truncationMode(.head) }
                    }
                    Spacer(minLength: 4)
                    if file.secret { Text("secret possible").font(.caption2.weight(.semibold)).foregroundStyle(Color.accentText).padding(.horizontal, 7).padding(.vertical, 3).background(Color.amber.opacity(0.15), in: .capsule) }
                    else if file.etat != "modifié" { Text(file.etat == "conflit" ? "en conflit" : file.etat).font(.caption).foregroundStyle(Color.muted) }
                    if let plus = file.plus, plus > 0 { Text("+\(plus)").foregroundStyle(Color.ok) }
                    if let minus = file.moins, minus > 0 { Text("−\(minus)").foregroundStyle(Color.bad) }
                }
                .font(.subheadline).monospacedDigit()
            }
        }
    }

    @ViewBuilder private var bar: some View {
        if let repo, repo.repo, !files.isEmpty || outgoing > 0 {
            HStack(spacing: 10) {
                Button(picked.isEmpty ? "Commit" : "Commit (\(picked.count))") {
                    committing = CommitDraft(files: picked.map(\.path), branch: repo.branche ?? "", message: kept.isEmpty ? SessionGit.commitHint(session?.title ?? "") : kept)
                }
                .buttonStyle(PrimaryButton())
                .disabled(picked.isEmpty || working || busy || repo.blocked != nil)
                if outgoing > 0, (repo.retard ?? 0) == 0, repo.distant != nil {
                    Button("Pousser (\(outgoing))") { openPush() }.buttonStyle(SecondaryButton()).disabled(working || busy)
                }
            }
            .padding(.horizontal, 16).padding(.vertical, 10)
            .background(.bar)
        }
    }

    /// Ce qui va partir est figé à l'ouverture.
    private func openPush() {
        if let repo { pushing = PushDraft(repo: repo) }
    }

    private func ask(_ text: String) {
        let draft = store.drafts[sessionId] ?? ""
        store.drafts[sessionId] = draft + (draft.isEmpty || draft.hasSuffix("\n") ? "" : "\n") + text
        closePanel?()
    }

    private func load(check: Bool = false) async {
        guard let client = store.client else { return }
        if check { try? await client.repoCheck(sessionId) }
        do {
            repo = try await client.repo(sessionId)
            problem = nil
        } catch {
            if !Task.isCancelled { problem = sessionSay(error) }
        }
        patches = SessionGit.split((try? await client.sessionGit(sessionId))?.diff ?? "")
    }

    /// Un geste : un seul à la fois, son refus gardé à l'écran, puis le dépôt relu.
    @discardableResult private func run(_ title: String, _ gesture: (HudClient) async throws -> Void) async -> Bool {
        guard let client = store.client, !busy else { return false }
        busy = true
        defer { busy = false }
        refused = nil
        var done = false
        do {
            try await gesture(client)
            done = true
        } catch { refused = (title, sessionSay(error)) }
        await load()
        return done
    }

    private func commit(_ paths: [String], _ text: String) async {
        kept = text
        if await run("Commit refusé", { try await $0.repoCommit(sessionId, message: text, files: paths) }) { (kept, choice) = ("", [:]) }
        committing = nil
    }

    private func push(_ seen: Repo) async {
        guard let shown = seen.shown else { return }
        await run("L'envoi n'est pas parti") { try await $0.repoPush(sessionId, shown: shown) }
        pushing = nil
    }
}

private struct CommitDraft: Identifiable {
    let id = UUID()
    var files: [String]
    var branch: String
    var message: String
}

private struct PushDraft: Identifiable {
    let id = UUID()
    var repo: Repo
}

private struct CommitSheet: View {
    let draft: CommitDraft
    let send: (String) async -> Void
    @State private var message: String
    @State private var busy = false

    init(draft: CommitDraft, send: @escaping (String) async -> Void) {
        (self.draft, self.send) = (draft, send)
        _message = State(initialValue: draft.message)
    }

    var body: some View {
        let count = draft.files.count
        CompactSheet(title: "Faire un commit", horizontalPadding: 16) {
            VStack(alignment: .leading, spacing: 12) {
                TextField("Ce que ce travail apporte", text: $message, axis: .vertical).lineLimit(2...5)
                    .padding(12).background(Color.raised, in: .rect(cornerRadius: 14))
                Text("\(Labels.pluriel(count, "fichier coché", "fichiers cochés")) sur \(draft.branch) · rien ne quitte le Mac.").font(.footnote).foregroundStyle(Color.muted)
                Button(busy ? "Commit…" : "Commit de \(Labels.pluriel(count, "fichier", "fichiers"))") {
                    busy = true
                    Task { await send(message.trimmingCharacters(in: .whitespacesAndNewlines)) }
                }
                .buttonStyle(PrimaryButton())
                .disabled(busy || message.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }
    }
}

private struct PushSheet: View {
    let repo: Repo
    let send: () async -> Void
    @State private var busy = false

    var body: some View {
        let commits = repo.envoi?.commits ?? [], count = repo.envoi?.total ?? 0, listed = min(6, commits.count)
        CompactSheet(title: "Pousser sur \(repo.distant?.hote ?? "le serveur")", horizontalPadding: 16) {
            VStack(alignment: .leading, spacing: 10) {
                Text("Branche \(repo.branche ?? "")" + (repo.principale == true ? " : c'est la branche principale." : "")).font(.footnote).foregroundStyle(Color.muted)
                ForEach(commits.prefix(6)) { Text($0.sujet).font(.subheadline).lineLimit(1) }
                if count > listed { Text("et \(count - listed) autres").font(.footnote).foregroundStyle(Color.muted) }
                Button(busy ? "Envoi…" : "Pousser \(Labels.pluriel(count, "commit", "commits"))") {
                    busy = true
                    Task { await send() }
                }
                .buttonStyle(PrimaryButton())
                .disabled(busy || count == 0)
            }
        }
    }
}

/// Les différences d'un seul fichier.
private struct PatchView: View {
    let sessionId: String
    let patch: SessionGit.Patch
    @State private var failure: String?

    var body: some View {
        List { diff.unruled() }
            .listStyle(.plain)
            .environment(\.defaultMinListRowHeight, 12)
            .scrollContentBackground(.hidden)
            .ground()
            .navigationTitle(SessionFile.baseName(patch.path))
            .navigationBarTitleDisplayMode(.inline)
            .sessionAlert($failure)
    }

    @ViewBuilder private var diff: some View {
        // Le premier repère de position n'apprend rien ; les suivants séparent les passages.
        let lines = Array(patch.lines.drop { $0.hasPrefix("@@") })
        Text(patch.path).font(.footnote.monospaced().weight(.semibold))
            .padding(.horizontal, 14).frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .contextMenu { SessionFileActions(sessionId: sessionId, path: patch.path, failure: $failure) }
            .block(Color.raised, top: true, bottom: lines.isEmpty)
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

    private func tint(_ line: String) -> Color {
        if line.hasPrefix("+") { return Color.add }
        if line.hasPrefix("-") { return Color.del }
        return Color.raised.opacity(0.5)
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
