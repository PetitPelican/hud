// Le terminal d'une session : les terminaux ouverts dans son dossier, et les touches qu'un téléphone n'a pas.
import HudKit
import SwiftUI

struct SessionTerminalView: View {
    let sessionId: String
    // Créé une fois, à l'ouverture : l'écran du terminal ne se refait pas à chaque redessin.
    @State private var link: SessionTermLink?

    var body: some View {
        Group {
            if let link { SessionTerminalScreen(sessionId: sessionId, link: link) }
            else { ProgressView().navigationTitle("Terminal") }
        }
        .onAppear { if link == nil { link = SessionTermLink() } }
    }
}

private struct SessionTerminalScreen: View {
    let sessionId: String
    @Bindable var link: SessionTermLink
    @Environment(Store.self) private var store
    @Environment(\.scenePhase) private var phase
    @State private var loaded = false
    @State private var opening = false
    @State private var closing = false
    @State private var problem: String?

    private var current: SessionTerminal? { link.terminals.first { $0.id == link.termId } }

    var body: some View {
        VStack(spacing: 0) {
            if let problem {
                SessionRetry(message: problem) { Task { await load() } }
                Spacer()
            } else if !loaded {
                ProgressView().frame(maxHeight: .infinity)
            } else if link.terminals.isEmpty {
                VStack(spacing: 14) {
                    Text("Aucun terminal ouvert pour cette session.").font(.subheadline).foregroundStyle(Color.muted).multilineTextAlignment(.center)
                    Button("Ouvrir un terminal") { Task { await open() } }.buttonStyle(PrimaryButton(wide: false)).disabled(opening)
                }
                .padding(24)
                .frame(maxHeight: .infinity)
            } else {
                if !link.online { Text("Reconnexion…").font(.footnote).foregroundStyle(Color.accentText).padding(.vertical, 4) }
                SessionTermScreen(link: link).padding(.horizontal, 6)
                if let current {
                    Text(current.alive ? current.cwd ?? "" : "Terminal fini" + (current.exitCode.map { " · \($0)" } ?? ""))
                        .font(.caption2.monospaced()).foregroundStyle(Color.muted).lineLimit(1).truncationMode(.head)
                        .padding(.horizontal, 12).padding(.vertical, 3)
                }
                keys
            }
        }
        // Une commande venue du fil s'écrit sans partir : « Entrée » reste à l'humain.
        .onChange(of: link.online && current?.alive == true ? store.commandToType[sessionId] : nil, initial: true) { _, command in
            guard let command else { return }
            link.type(command)
            store.commandToType[sessionId] = nil
        }
        .ground()
        .navigationTitle(current?.title ?? "Terminal")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu("Terminaux", systemImage: "rectangle.stack") {
                    Picker("Terminal", selection: Binding(get: { link.termId ?? "" }, set: { link.show($0) })) {
                        ForEach(link.terminals) { t in
                            Text(t.alive ? t.title : "\(t.title) (fini · \(t.exitCode.map(String.init) ?? "?"))").tag(t.id)
                        }
                    }
                    Button("Nouveau terminal") { Task { await open() } }.disabled(opening)
                    if link.termId != nil { Button("Fermer ce terminal", role: .destructive) { closing = true } }
                }
            }
        }
        .confirmationDialog("Fermer ce terminal ?", isPresented: $closing, titleVisibility: .visible) {
            Button("Fermer le terminal", role: .destructive) { Task { await close() } }
            Button("Annuler", role: .cancel) {}
        } message: {
            Text("Ce qui tourne dedans s'arrête.")
        }
        .sessionAlert($link.failure)
        .task {
            guard let client = store.client else { return }
            link.start(client, sessionId: sessionId)
            await load()
        }
        .onDisappear { link.stop() }
        // Au retour dans l'app, la liaison est peut-être morte sans le dire : on la refait.
        .onChange(of: phase) { _, new in
            if new == .background { link.stop() }
            else if new == .active, !link.running, let client = store.client { link.start(client, sessionId: sessionId) }
        }
        // Liaison revenue : la liste a pu changer pendant la coupure.
        .onChange(of: link.online) { _, on in if on && loaded { Task { await refresh() } } }
        .onChange(of: link.terminals) { _, list in
            if !list.contains(where: { $0.id == link.termId }) { link.show(list.last?.id) }
        }
    }

    private var keys: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 6) {
                key("Échap") { link.type("\u{1b}") }
                key("Tab") { link.type("\t") }
                Button("Ctrl") { link.control.toggle() }
                    .buttonStyle(SessionKey(on: link.control))
                    .accessibilityAddTraits(link.control ? .isSelected : [])
                key("^C") { link.type("\u{3}") }
                icon("arrow.left", "Flèche gauche") { link.arrow("D") }
                icon("arrow.down", "Flèche bas") { link.arrow("B") }
                icon("arrow.up", "Flèche haut") { link.arrow("A") }
                icon("arrow.right", "Flèche droite") { link.arrow("C") }
                key("|") { link.type("|") }
                key("~") { link.type("~") }
                key("/") { link.type("/") }
                key("-") { link.type("-") }
                icon("doc.on.clipboard", "Coller") { link.screen.paste(nil) }
                icon("keyboard", "Clavier") { link.keyboard() }
            }
            .padding(.horizontal, 8)
        }
        .scrollIndicators(.hidden)
        .padding(.vertical, 6)
    }

    private func key(_ name: String, _ press: @escaping () -> Void) -> some View {
        Button(name, action: press).buttonStyle(SessionKey())
    }

    private func icon(_ symbol: String, _ label: String, _ press: @escaping () -> Void) -> some View {
        Button(action: press) { Image(systemName: symbol) }.buttonStyle(SessionKey()).accessibilityLabel(label)
    }

    private func load() async {
        guard let client = store.client else { return }
        do {
            let list = try await client.sessionTerminals(sessionId)
            problem = nil
            link.terminals = list
            link.show(list.first { $0.id == link.termId }?.id ?? list.last { $0.alive }?.id ?? list.last?.id)
            loaded = true
            // Ouvrir l'écran sans rien de vivant, c'est en vouloir un.
            if !list.contains(where: \.alive) { await open() }
        } catch {
            if !Task.isCancelled { problem = sessionSay(error) }
        }
    }

    private func refresh() async {
        guard let client = store.client, let list = try? await client.sessionTerminals(sessionId) else { return }
        link.terminals = list
    }

    private func open() async {
        guard let client = store.client, !opening else { return }
        opening = true
        defer { opening = false }
        do {
            let t = try await client.sessionOpenTerminal(sessionId, cols: 46, rows: 30)
            if !link.terminals.contains(where: { $0.id == t.id }) { link.terminals.append(t) }
            link.show(t.id)
        } catch { link.failure = sessionSay(error) }
    }

    private func close() async {
        guard let client = store.client, let id = link.termId else { return }
        do {
            try await client.sessionCloseTerminal(id)
            link.terminals.removeAll { $0.id == id }
        } catch { link.failure = sessionSay(error) }
    }
}

private struct SessionKey: ButtonStyle {
    var on = false

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.footnote.weight(.semibold))
            .foregroundStyle(on ? Color.ground : Color.ink)
            .frame(minWidth: 40, minHeight: 36)
            .padding(.horizontal, 4)
            .background(on ? Color.amber : Color.raised, in: .rect(cornerRadius: 9))
            .opacity(configuration.isPressed ? 0.6 : 1)
    }
}
