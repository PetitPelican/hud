// Les réglages d'une session, et ce qu'on décide d'elle : changer d'agent, l'exporter, la suivre ailleurs, la fermer.
import HudKit
import SwiftUI

struct SessionSettingsView: View {
    let sessionId: String
    @Environment(Store.self) private var store
    @State private var world: SessionWorld?
    @State private var problem: String?
    @State private var failure: String?
    @State private var dangerous: Named?
    @State private var moving: SessionWorld.Provider?
    @State private var switching = false

    private var session: Session? { store.session(sessionId) }
    private var turning: Bool { session?.working == true || session?.waits == true }

    var body: some View {
        List { Group {
            if let session {
                let models = Labels.models(session.models ?? [], current: session.model)
                Section {
                    if !models.list.isEmpty {
                        Picker("Modèle", selection: Binding(get: { models.checked ?? "" }, set: { store.setModel(sessionId, $0) })) {
                            ForEach(models.list) { Text($0.name).tag($0.id) }
                        }
                        .pickerStyle(.navigationLink)
                    }
                    ForEach(session.options ?? []) { option in
                        Picker(Labels.isEffort(option) ? "Effort" : option.name, selection: Binding(get: { option.value }, set: { store.setOption(sessionId, option.id, $0) })) {
                            ForEach(option.choices) { Text(Labels.choice($0)).tag($0.id) }
                        }
                        .pickerStyle(.navigationLink)
                    }
                    agents(session)
                }
                .listRowBackground(Color.clear)
                if session.kind != "chat" { modes(session) }
            }
            if let problem { Section { SessionRetry(message: problem) { Task { await load() } } }.listRowBackground(Color.clear) }
            }.unruled()
        }
        .sessionList()
        .ground()
        .navigationTitle("Réglages de la session")
        .task { await load() }
        .sessionAlert($failure)
        .confirmationDialog("Laisser cet agent tout faire sans demander ?", isPresented: Binding(get: { dangerous != nil }, set: { if !$0 { dangerous = nil } }), titleVisibility: .visible, presenting: dangerous) { m in
            Button("Sans aucune demande", role: .destructive) { store.setMode(sessionId, m.id) }
            Button("Annuler", role: .cancel) {}
        }
        .confirmationDialog("Basculer vers \(moving?.name ?? "") ?", isPresented: Binding(get: { moving != nil }, set: { if !$0 { moving = nil } }), titleVisibility: .visible, presenting: moving) { p in
            Button("Basculer") { Task { await change(to: p.id) } }
            Button("Annuler", role: .cancel) {}
        } message: { _ in
            Text(store.session(sessionId).map { swapEffect([$0]) } ?? "")
        }
    }

    @ViewBuilder private func modes(_ session: Session) -> some View {
        let allowed = world?.agentPrefs?.allowBypassMode == true
        let list = (session.modes ?? []).filter { !Labels.dangerous($0.id) || allowed || $0.id == session.mode }
        if !list.isEmpty {
            Section(caption: "Autorisation") {
                ForEach(list) { m in
                    let risky = Labels.dangerous(m.id)
                    CheckLine(name: Labels.mode(m).name, hint: Labels.mode(m).hint, checked: m.id == session.mode) {
                        if risky { dangerous = m } else { store.setMode(sessionId, m.id) }
                    }
                    .foregroundStyle(risky ? Color.bad : Color.ink)
                }
            }
            .listRowBackground(Color.clear)
        }
    }

    /// L'agent du fil : on en change d'un toucher, jamais pendant un tour.
    @ViewBuilder private func agents(_ session: Session) -> some View {
        let providers = world?.providers ?? []
        if providers.count(where: \.available) >= 2 {
            let current = providers.first { $0.id == session.provider }?.name ?? session.provider
            if turning {
                LabeledContent("Agent", value: "\(current), fixé pendant le tour")
            } else {
                LabeledContent("Agent") {
                    Menu {
                        ForEach(providers) { p in
                            Button { if p.id != session.provider { moving = p } } label: {
                                Text(p.name)
                                if !p.available { Text(p.reason ?? "Indisponible") }
                                if p.id == session.provider { Image(systemName: "checkmark") }
                            }
                            .disabled(!p.available || switching)
                        }
                    } label: { Text(current) }
                }
            }
        }
    }

    private func load() async {
        guard let client = store.client else { return }
        do {
            world = try await client.sessionWorld()
            problem = nil
        } catch { problem = sessionSay(error) }
    }

    private func change(to provider: String) async {
        guard let client = store.client else { return }
        switching = true
        defer { switching = false }
        do { try await client.sessionSwitch(sessionId, provider: provider) }
        catch { failure = sessionSay(error) }
    }
}

struct SessionExportView: View {
    let sessionId: String
    @Environment(Store.self) private var store
    @State private var text: String?
    @State private var file: URL?
    @State private var problem: String?
    @State private var copied = false
    @State private var attempt = 0

    var body: some View {
        CompactSheet(title: "Exporter la conversation", horizontalPadding: 16) {
            VStack(alignment: .leading, spacing: 14) {
                if let file, let text {
                    Text(file.lastPathComponent)
                        .font(.footnote.monospaced())
                        .foregroundStyle(Color.muted)
                        .lineLimit(2)
                    HStack(spacing: 8) {
                        Button(copied ? "Copié" : "Copier") {
                            UIPasteboard.general.string = text
                            copied = true
                        }
                        .buttonStyle(CompactActionButton(kind: .secondary, height: 40))
                        ShareLink(item: file) { Text("Partager") }
                            .buttonStyle(CompactActionButton(kind: .primary, height: 40))
                    }
                } else if let problem {
                    SessionRetry(message: problem) { attempt += 1 }
                } else {
                    HStack(spacing: 10) {
                        ProgressView().controlSize(.small)
                        Text("Préparation…").font(.subheadline).foregroundStyle(Color.muted)
                    }
                    .padding(.vertical, 6)
                }
            }
        }
        .task(id: attempt) { await prepare() }
    }

    private func prepare() async {
        guard let client = store.client, let session = store.session(sessionId) else { return }
        problem = nil
        var log = SessionLog()
        do {
            var whole = false
            for try await chunk in client.sessionEvents(sessionId, live: false) {
                log.apply(chunk.events)
                if chunk.replayed { whole = true }
            }
            if Task.isCancelled { return }
            guard whole else { throw HudError("La liaison s'est coupée avant la fin.") }
            let markdown = log.markdown(session)
            let url = URL.temporaryDirectory.appending(path: SessionLog.fileName(session.title))
            try Data(markdown.utf8).write(to: url, options: .completeFileProtection)
            text = markdown
            file = url
        } catch {
            if !Task.isCancelled { problem = sessionSay(error) }
        }
    }
}

struct SessionRemoteView: View {
    let sessionId: String
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var failure: String?
    @State private var sending = false

    var body: some View {
        CompactSheet(title: "Accès à distance", horizontalPadding: 16) {
            VStack(alignment: .leading, spacing: 14) {
                Text("Rend cette session pilotable depuis l'app Claude. La demande part à l'agent comme un message.")
                    .font(.subheadline)
                    .foregroundStyle(Color.muted)
                    .fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 8) {
                    Button("Couper") { send("/remote-control off") }
                        .buttonStyle(CompactActionButton(kind: .secondary, height: 40))
                        .disabled(sending)
                    Button("Activer") { send("/remote-control") }
                        .buttonStyle(CompactActionButton(kind: .primary, height: 40))
                        .disabled(sending)
                }
            }
        }
        .sessionAlert($failure)
    }

    private func send(_ command: String) {
        sending = true
        Task {
            if await store.send(sessionId, text: command, images: []) { dismiss() }
            else { failure = "HUD n'a pas reçu la demande : vérifie la liaison." }
            sending = false
        }
    }
}

struct SessionCloseView: View {
    let sessionId: String
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme
    @State private var failure: String?
    @State private var closing = false

    var body: some View {
        CompactSheet(title: "Fermer la session ?", horizontalPadding: 16) {
            VStack(alignment: .leading, spacing: 14) {
                Text("L'agent s'arrête, tour en cours compris. L'historique de la conversation reste conservé.")
                    .font(.subheadline)
                    .foregroundStyle(Color.muted)
                    .fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 8) {
                    Button("Annuler") { dismiss() }
                        .buttonStyle(CompactActionButton(kind: .secondary, height: 40))
                        .disabled(closing)
                    Button(closing ? "Fermeture…" : "Fermer la session") { Task { await close() } }
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(Color.bad)
                        .frame(maxWidth: .infinity)
                        .frame(height: 40)
                        .background(compactDangerSurface(scheme), in: .capsule)
                        .disabled(closing)
                }
            }
        }
        .sessionAlert($failure)
    }

    private func close() async {
        guard let client = store.client else { return }
        closing = true
        defer { closing = false }
        do {
            try await client.sessionClose(sessionId)
            dismiss()
        } catch { failure = sessionSay(error) }
    }
}

/// Une décision sur l'agent, dite avant d'être prise : ce qu'elle fait, ou pourquoi elle ne se peut pas maintenant.
private struct SessionDecision: View {
    let title: String
    let text: String
    var blocked: String?
    var danger: String?
    let button: String
    let going: String
    let run: () async throws -> Void
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme
    @State private var failure: String?
    @State private var busy = false

    var body: some View {
        CompactSheet(title: title, horizontalPadding: 16) {
            VStack(alignment: .leading, spacing: 14) {
                Text(text).font(.subheadline).foregroundStyle(Color.muted).fixedSize(horizontal: false, vertical: true)
                if let warning = blocked ?? danger {
                    Text(warning).font(.footnote.weight(.medium)).foregroundStyle(blocked == nil ? Color.bad : Color.ink)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(12).frame(maxWidth: .infinity, alignment: .leading)
                        .background(blocked == nil ? compactDangerSurface(scheme) : Color.raised, in: .rect(cornerRadius: 12))
                }
                HStack(spacing: 8) {
                    Button(blocked == nil ? "Annuler" : "Fermer") { dismiss() }
                        .buttonStyle(CompactActionButton(kind: .secondary, height: 40)).disabled(busy)
                    if blocked == nil {
                        Button(busy ? going : button) {
                            busy = true
                            Task {
                                do { try await run(); dismiss() } catch { failure = sessionSay(error) }
                                busy = false
                            }
                        }
                        .buttonStyle(CompactActionButton(kind: danger == nil ? .primary : .destructive, height: 40)).disabled(busy)
                        .accessibilityIdentifier("decision")
                    }
                }
            }
        }
        .sessionAlert($failure)
    }
}

struct SessionClearView: View {
    let sessionId: String
    @Environment(Store.self) private var store

    var body: some View {
        let session = store.session(sessionId)
        SessionDecision(
            title: "Vider la conversation ?",
            text: "L'agent repart de zéro. L'ancienne conversation reste dans ce fil.",
            blocked: session?.waits == true ? "Il attend ta réponse : réponds d'abord." : session?.working == true ? "Il travaille : attends la fin de son tour, ou arrête-le." : nil,
            button: "Vider", going: "Vidage…"
        ) {
            guard let client = store.client else { return }
            if try await client.sessionClear(sessionId) { store.notice = "La conversation est déjà vide." }
        }
    }
}

struct SessionRestartView: View {
    let sessionId: String
    @Environment(Store.self) private var store

    var body: some View {
        let session = store.session(sessionId)
        SessionDecision(
            title: "Redémarrer l'agent ?",
            text: "Il se relance avec sa dernière version et reprend sa conversation.",
            blocked: session.flatMap(Restart.blocked),
            danger: session.flatMap(Restart.stops),
            button: "Redémarrer", going: "Redémarrage…"
        ) {
            guard let client = store.client, let session else { return }
            store.notice = Restart.said(store.label(session), try await client.sessionRestart(sessionId))
        }
    }
}
