// Le suivi : où travaille l'agent, où la session est rangée, et ce qu'il a produit.
import HudKit
import SwiftUI

struct SessionFollowView: View {
    let sessionId: String
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var log = SessionLog()
    @State private var replayed = false
    @State private var logProblem: String?
    @State private var world: SessionWorld?
    @State private var copy: SessionCopy?
    @State private var git: SessionGit?
    @State private var gitProblem: String?
    @State private var harness: SessionHarness?
    @State private var pages: [PageEntry] = []
    @State private var allResults = false
    @State private var tidy: SessionToolRun?
    @State private var tidying = false
    @State private var applying = false
    @State private var tidied = false
    @State private var failure: String?
    @State private var attempt = 0
    @State private var todo: TodoModel
    @State private var openTask: String?
    @State private var openAsk: String?
    @Environment(\.closePanel) private var closePanel

    init(sessionId: String) {
        self.sessionId = sessionId
        _todo = State(initialValue: TodoModel(sessionId))
    }

    private var session: Session? { store.session(sessionId) }
    private var chat: Bool { session?.kind == "chat" }

    var body: some View {
        List { Group {
            if let logProblem {
                Section { SessionRetry(message: logProblem) { attempt += 1 }.listRowBackground(Color.clear) }
            }
            if let session {
                environment(session)
                questions
                if !chat { todoSection }
                if !chat { changes }
                if !chat { filing(session) }
                if !chat, let harness, harness.shown { harnessSection(harness, session) }
                plan
                if chat || todo.list == nil { tasks }
                subagents
                results
                pageList
            }
            }.unruled()
        }
        .sessionList()
        .ground()
        .navigationTitle("Suivi")
        .safeAreaInset(edge: .bottom, spacing: 0) { TodoSaid(model: todo) }
        // Relue quand l'agent marque une pause : pas à chaque mot qu'il écrit.
        .task(id: store.timelines[sessionId]?.lastSeq) {
            guard !chat else { return }
            if todo.list != nil { try? await Task.sleep(for: .seconds(2)) }
            if !Task.isCancelled { await todo.load(store.client) }
        }
        .sessionAlert($failure)
        .refreshable { await load() }
        .task(id: attempt) { await follow() }
        .task(id: session?.status) { await load() }
        .confirmationDialog("Ranger la todo de ce dossier ?", isPresented: $applying, titleVisibility: .visible) {
            Button("Appliquer le rangement") { Task { await tidyUp(apply: true) } }
            Button("Annuler", role: .cancel) {}
        }
    }

    // ── les chargements ──

    private func follow() async {
        guard let client = store.client else { return }
        logProblem = nil
        // Au retour d'un écran poussé, on reprend où on en était.
        do {
            for try await chunk in client.sessionEvents(sessionId, after: log.lastSeq) {
                log.apply(chunk.events)
                if chunk.replayed { replayed = true }
            }
        } catch {
            if !Task.isCancelled { logProblem = "L'activité de la session n'a pas pu être lue en entier." }
        }
    }

    private func load() async {
        guard let client = store.client, let session else { return }
        world = (try? await client.sessionWorld()) ?? world
        pages = ((try? await client.pages()) ?? pages).filter { $0.sessionId == sessionId }.sorted { $0.updatedAt > $1.updatedAt }
        guard session.kind != "chat" else { return }
        await todo.load(client)
        if session.worktree != nil { copy = (try? await client.sessionCopy(sessionId)) ?? copy }
        do {
            git = try await client.sessionGit(sessionId)
            gitProblem = nil
        } catch { gitProblem = sessionSay(error) }
        harness = (try? await client.sessionHarness(cwd: session.cwd)) ?? harness
    }

    // ── l'environnement et le rangement ──

    @ViewBuilder private func environment(_ session: Session) -> some View {
        Section {
            LabeledContent("Machine", value: world?.machine ?? "machine du service")
            LabeledContent("Dossier", value: folder(session))
            if let branch = git?.branch { LabeledContent("Branche", value: branch) }
            if session.worktree != nil { LabeledContent("Copie isolée", value: copy?.base.map { "partie de \($0)" } ?? "oui") }
            LabeledContent("Modèle", value: agentLine(session))
            if let mode = session.modes?.first(where: { $0.id == session.mode }) { LabeledContent("Autorisation", value: Labels.mode(mode).name) }
            ForEach(session.options ?? [], id: \.id) { option in
                LabeledContent(Labels.isEffort(option) ? "Effort" : option.name, value: option.choices.first { $0.id == option.value }.map { Labels.choice($0) } ?? option.value)
            }
        }
    }

    private func folder(_ session: Session) -> String {
        if chat { return "Conversation, sans projet" }
        let place = Listing.place(session.worktree?.origin ?? session.cwd, projects: store.projects)
        return [place.group, place.label].filter { !$0.isEmpty }.joined(separator: " / ")
    }

    private func agentLine(_ session: Session) -> String {
        let model = Labels.model(session.models ?? [], current: session.model)
        if session.provider != "claude" { return [providerName(session.provider), model].filter { !$0.isEmpty }.joined(separator: " · ") }
        return model.isEmpty ? "Claude" : model
    }

    /// Les sessions qui peuvent gérer celle-ci : ni elle, ni ce qu'elle gère déjà.
    private func managers(of session: Session) -> [Session] {
        var excluded: Set<String> = [sessionId]
        var grew = true
        while grew {
            grew = false
            for s in store.sessions where !excluded.contains(s.id) {
                if let parent = s.parentId, excluded.contains(parent) {
                    excluded.insert(s.id)
                    grew = true
                }
            }
        }
        return store.sessions.filter { s in s.id == session.parentId || (s.archived != true && s.kind != "chat" && !excluded.contains(s.id)) }
            .sorted { $0.title.localizedStandardCompare($1.title) == .orderedAscending }
    }

    private func filing(_ session: Session) -> some View {
        Section {
            Picker("Section", selection: Binding(get: { session.sectionId ?? "" }, set: { patch("sectionId", $0) })) {
                Text("Récents").tag("")
                ForEach(store.sections.sorted { $0.position < $1.position }) { Text($0.name).tag($0.id) }
            }
            Picker("Gérée par", selection: Binding(get: { session.parentId ?? "" }, set: { patch("parentId", $0) })) {
                Text("Personne").tag("")
                ForEach(managers(of: session)) { Text($0.title).tag($0.id) }
            }
            .pickerStyle(.navigationLink)
        } header: { Group {
            Text("Rangement")
            }.captioned()
        } footer: {
            if let parent = session.parentId { Text("Ses fins de tour remontent à \(store.session(parent)?.title ?? "sa session mère").") }
        }
        .listRowBackground(Color.clear)
    }

    private func patch(_ field: String, _ value: String) {
        guard let client = store.client else { return }
        Task {
            do { try await client.patch(sessionId, field, value.isEmpty ? JSONField.none : JSONField.text(value)) }
            catch { failure = sessionSay(error) }
        }
    }

    // ── le harnais et le parcours ──

    @ViewBuilder private func harnessSection(_ h: SessionHarness, _ session: Session) -> some View {
        Section(caption: "Harnais & Parcours") {
            if let version = h.harnaisVersion {
                LabeledContent("Harnais") { Text(version).foregroundStyle(h.upToDate == false ? Color.amber : Color.muted) }
            }
            Text(profileLine(h)).font(.footnote).foregroundStyle(Color.muted)
            if let journey = h.parcours {
                VStack(alignment: .leading, spacing: 4) {
                    Text(journey.title)
                    Text((journey.finished ? "fini " : "") + "\(journey.done)/\(journey.total)").font(.footnote).foregroundStyle(Color.muted)
                    if let current = journey.current { Text(current).font(.footnote).foregroundStyle(Color.muted) }
                    else if journey.finished { Text("Plus rien en cours : à fermer, ou ouvrir le chantier suivant.").font(.footnote).foregroundStyle(Color.muted) }
                }
                if let tidy {
                    Text((tidy.output ?? "").isEmpty ? "Rien à ranger." : tidy.output ?? "").font(.footnote.monospaced())
                    if !(tidy.output ?? "").isEmpty { Button("Appliquer le rangement") { applying = true } }
                    Button("Fermer l'aperçu") { self.tidy = nil }
                } else {
                    Button(tidying ? "Lecture…" : "Ranger la todo") { Task { await tidyUp(apply: false) } }.disabled(tidying)
                    if tidied { Text("Todo rangée.").font(.footnote).foregroundStyle(Color.muted) }
                }
            }
            Button("Atelier") {
                dismiss()
                store.tab = .atelier
            }
        }
        .listRowBackground(Color.clear)
    }

    private func profileLine(_ h: SessionHarness) -> String {
        var parts: [String] = []
        if let name = h.profileName { parts.append(name) }
        if h.harnaisProfil == "expert" { parts.append("Expert") }
        else if h.profileClass == "conseiller" { parts.append("Conseiller") }
        else if h.profileClass == "executant" { parts.append("Exécutant") }
        else { parts.append("Standard") }
        let denied = h.deniedTools?.count ?? 0
        if denied > 0 {
            parts.append(Labels.pluriel(denied, "outil filtré", "outils filtrés"))
        }
        return parts.joined(separator: " · ")
    }

    private func tidyUp(apply: Bool) async {
        guard let client = store.client, let session else { return }
        tidying = true
        defer { tidying = false }
        tidied = false
        do {
            let run = try await client.sessionTidy(cwd: session.cwd, apply: apply)
            tidy = apply ? nil : run
            tidied = apply
            if apply { await load() }
        } catch { failure = sessionSay(error) }
    }

    // ── ce que l'agent attend, et ce qu'il a fait ──

    /// Le fil ne charge que sa fin : le journal retrouve aussi les questions plus anciennes.
    private var asks: [Ask] { store.unanswered((replayed ? log.asks : nil) ?? store.timelines[sessionId]?.asks ?? []) }

    @ViewBuilder private var questions: some View {
        let awaited = asks.filter(\.awaited), aside = asks.filter { !$0.awaited }
        if !awaited.isEmpty { Section(caption: "L'agent attend · \(awaited.count)") { ForEach(awaited) { question($0) } } }
        if !aside.isEmpty {
            Section {
                ForEach(aside) { question($0) }
            } header: { Text("Mises de côté · \(aside.count)").captioned()
            } footer: { Text("L'agent a continué sans elles. Ta réponse lui part en message.") }
        }
    }

    @ViewBuilder private func question(_ ask: Ask) -> some View {
        if openAsk == ask.requestId {
            AskPanel(sessionId: sessionId, ask: ask, fold: { withAnimation(.snappy) { openAsk = nil } })
                .listRowInsets(EdgeInsets(top: 4, leading: 4, bottom: 4, trailing: 4))
        } else {
            Button { withAnimation(.snappy) { openAsk = ask.requestId } } label: {
                HStack(alignment: .top, spacing: 12) {
                    Circle().fill(ask.awaited ? Color.accentText : Color.muted.opacity(0.5)).frame(width: 8, height: 8).padding(.top, 7).accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(ask.questions.first?.question ?? "Question").lineLimit(2).multilineTextAlignment(.leading)
                        let about = [(ask.deferredAt ?? ask.askedAt).map { Date.short($0) }, ask.questions.count > 1 ? "\(ask.questions.count) questions" : nil].compactMap(\.self)
                        if !about.isEmpty { Text(about.joined(separator: " · ")).font(.footnote).foregroundStyle(Color.muted) }
                    }
                    Spacer(minLength: 8)
                    Text("Répondre").font(.subheadline.weight(.medium)).foregroundStyle(Color.accentText)
                }
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
        }
    }

    // ── « À faire », en court ──

    /// Répondre à une tâche : à sa question si elle est posée, sinon par un message commencé pour toi.
    private func answer(_ line: TodoLine) {
        if let ask = asks.same(as: line.title) { return withAnimation(.snappy) { openAsk = ask.requestId } }
        let draft = store.drafts[sessionId] ?? ""
        store.drafts[sessionId] = draft + (draft.isEmpty || draft.hasSuffix("\n") ? "" : "\n") + "À propos de « \(line.title) » : "
        closePanel?()
    }

    @ViewBuilder private var todoSection: some View {
        let list = (todo.list ?? TodoList()).with(store.timelines[sessionId]?.tasks ?? [])
        if list.present || !list.lines.isEmpty || todo.problem != nil {
            let waiting = list.lines(.waiting).filter { asks.same(as: $0.title) == nil }
            let next = list.lines(.next), now = list.lines(.now)
            let left = max(0, next.count - 3) + list.lines(.started).count
            Section(caption: "À faire") {
                if let problem = todo.problem { Text("La todo ne se lit pas : \(problem)").font(.footnote).foregroundStyle(Color.bad) }
                ForEach(Array((waiting + now + next.prefix(3)).enumerated()), id: \.offset) { _, line in
                    TodoRow(model: todo, line: line, first: line.key == next.first?.key, open: $openTask, answer: answer)
                }
                if list.present, waiting.isEmpty, now.isEmpty, next.isEmpty { TodoAdd(model: todo) }
                NavigationLink { TodoPage(model: todo, answer: answer) } label: {
                    Text(left > 1 ? "Tout voir, et \(left) autres" : left == 1 ? "Tout voir, et une autre" : "Tout voir").foregroundStyle(Color.muted)
                }
            }
        }
    }

    @ViewBuilder private var plan: some View {
        if let doc = log.plan {
            let state = doc.state == "approved" ? "approuvé" : doc.state == "rejected" ? "renvoyé" : "à approuver"
            Section(caption: "Plan") {
                if let path = doc.path {
                    NavigationLink { SessionFileViewer(sessionId: sessionId, path: path) } label: { LabeledContent(doc.title, value: state) }
                } else {
                    LabeledContent(doc.title, value: state)
                }
            }
            .listRowBackground(Color.clear)
        }
    }

    @ViewBuilder private var tasks: some View {
        let list = store.timelines[sessionId]?.tasks ?? []
        if !list.isEmpty {
            Section(caption: "Tâches · \(list.count { $0.status == "completed" })/\(list.count)") {
                ForEach(Array(list.enumerated()), id: \.offset) { _, task in
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        Image(systemName: task.status == "completed" ? "checkmark.circle.fill" : task.status == "in_progress" ? "circle.dotted" : "circle")
                            .foregroundStyle(task.status == "in_progress" ? Color.amber : Color.muted)
                        Text(task.title).foregroundStyle(task.status == "completed" ? Color.muted : Color.ink)
                    }
                }
            }
            .listRowBackground(Color.clear)
        }
    }

    @ViewBuilder private var subagents: some View {
        let live = log.subagents
        if !live.isEmpty && session?.working == true {
            Section(caption: "\(live.count) sous-agent\(live.count > 1 ? "s" : "") au travail") {
                ForEach(live) { tool in
                    HStack(spacing: 10) {
                        Spinner()
                        VStack(alignment: .leading, spacing: 2) {
                            Text(tool.title).lineLimit(2)
                            if let kind = tool.subagent { Text(kind).font(.footnote).foregroundStyle(Color.muted) }
                        }
                    }
                }
            }
            .listRowBackground(Color.clear)
        }
    }

    @ViewBuilder private var results: some View {
        let all = log.results
        if !all.isEmpty { Section(caption: "Résultats") {
            ForEach(allResults ? all : Array(all.prefix(5))) { made in
                let look = SessionFile.looksLike(made.path)
                NavigationLink { SessionFileViewer(sessionId: sessionId, path: made.path) } label: {
                    HStack {
                        Text(made.name).lineLimit(1)
                        Spacer()
                        if look == "page" { Text("Aperçu").font(.footnote).foregroundStyle(Color.muted) }
                    }
                }
            }
            if all.count > 5 {
                Button(allResults ? "Afficher moins" : "Afficher les \(all.count - 5) autres") { allResults.toggle() }
            }
        } }
    }

    @ViewBuilder private var pageList: some View {
        if !pages.isEmpty {
            Section(caption: "Pages") {
                ForEach(pages) { page in
                    NavigationLink { SessionFileViewer(sessionId: sessionId, path: page.path) } label: {
                        Text(page.title ?? page.name).lineLimit(1)
                    }
                }
            }
            .listRowBackground(Color.clear)
        }
    }

    @ViewBuilder private var changes: some View {
        if let gitProblem {
            Section {
                Text(gitProblem).font(.footnote).foregroundStyle(Color.muted)
                Button("Réessayer") { Task { await load() } }
            }
        } else if let git, git.repo, !git.files.isEmpty || git.worktree != nil {
            Section {
                NavigationLink { SessionChangesView(sessionId: sessionId) } label: {
                    HStack(spacing: 8) {
                        Text("Fichiers modifiés")
                        Spacer()
                        Text("+\(git.added)").foregroundStyle(Color.ok)
                        Text("−\(git.removed)").foregroundStyle(Color.bad)
                        Text("\(git.files.count) fichier\(git.files.count > 1 ? "s" : "")").foregroundStyle(Color.muted)
                    }
                    .monospacedDigit()
                }
            }
        }
    }
}
