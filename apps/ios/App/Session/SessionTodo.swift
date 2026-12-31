// « À faire » : la todo de l'agent, en court dans le Suivi, en entier dans sa page. Chaque geste part au service,
// qui rend la liste relue ; un refus se dit, et la liste se relit.
import HudKit
import SwiftUI

@MainActor @Observable
final class TodoModel {
    struct Said: Equatable { var text: String; var undo: String?; var bad = false }

    let sessionId: String
    private(set) var list: TodoList?
    private(set) var problem: String?
    private(set) var said: Said?
    private(set) var busy = false
    private var line: Task<Void, Never>?

    init(_ sessionId: String) { self.sessionId = sessionId }

    func load(_ client: HudClient?) async {
        guard let client, !busy else { return }
        await read(client)
    }

    private func read(_ client: HudClient) async {
        do {
            list = try await client.todo(sessionId)
            problem = nil
        } catch {
            // Un service d'avant ne connaît pas la todo : rien à montrer, ni à reprocher.
            if (error as? HudError)?.status == 404 { list = TodoList() } else if !Task.isCancelled { problem = sessionSay(error) }
        }
    }

    /// Un geste après l'autre : aucun n'est perdu parce que le précédent est en route.
    private func queue(_ client: HudClient?, _ work: @escaping @MainActor (HudClient) async throws -> Void) {
        guard let client else { return }
        let before = line
        busy = true
        line = Task {
            await before?.value
            busy = true
            do { try await work(client) } catch {
                said = Said(text: sessionSay(error), bad: true)
                await read(client)
            }
            busy = false
        }
    }

    private func take(_ r: TodoReply) {
        withAnimation(.snappy) {
            list = r.list
            said = Said(text: r.said, undo: (r.undo ?? "").isEmpty ? nil : r.undo)
        }
    }

    func act(_ client: HudClient?, _ gesture: TodoGesture, then: @escaping @MainActor () -> Void = {}) {
        queue(client) { [self] in
            take(try await $0.todoDo(sessionId, gesture))
            then()
        }
    }

    /// Le glisser se voit tout de suite ; la liste relue le confirme.
    func move(_ client: HudClient?, from: Int, to: Int) {
        guard let list, let gesture = TodoGesture.move(list.lines(.next).map(\.key), from: from, to: to) else { return }
        var next = list.lines(.next)
        next.move(fromOffsets: [from], toOffset: to)
        self.list?.lines = list.lines.filter { $0.state != .next } + next
        act(client, gesture)
    }

    func undo(_ client: HudClient?) {
        guard let gesture = said?.undo else { return }
        // Le bouton s'efface au toucher : on n'annule pas deux fois le même geste.
        said?.undo = nil
        queue(client) { [self] in
            let now = try await $0.todoUndo(sessionId, gesture)
            withAnimation(.snappy) { (list, said) = (now, nil) }
        }
    }

    func archive(_ client: HudClient?) { queue(client) { [self] in take(try await $0.todoArchive(sessionId)) } }

    func preview(_ client: HudClient?, _ got: @escaping @MainActor (TodoArchive) -> Void) {
        queue(client) { [self] in got(try await $0.todoArchivePreview(sessionId)) }
    }

    func dismiss() { withAnimation(.snappy) { said = nil } }
}

/// Une tâche : sa case, son texte ; un toucher la déplie, avec ses étapes et ses gestes.
struct TodoRow: View {
    let model: TodoModel
    let line: TodoLine
    var first = false
    @Binding var open: String?
    let answer: (TodoLine) -> Void
    @Environment(Store.self) private var store

    private var unfolded: Bool { open == line.key }
    private var done: Bool { line.state == .done }

    var body: some View {
        HStack(alignment: .top, spacing: 2) {
            mark
            VStack(alignment: .leading, spacing: 10) {
                Button { withAnimation(.snappy) { open = unfolded ? nil : line.key } } label: { head }
                    .buttonStyle(.plain)
                    .accessibilityHint(unfolded ? "Replier" : "Voir le détail et les gestes")
                if unfolded { more }
            }
        }
        .listRowInsets(EdgeInsets(top: 0, leading: 8, bottom: 0, trailing: 16))
        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
            if !line.fixed, line.state != .waiting, !done {
                Button("Retirer", systemImage: "trash") { act(.remove(key: line.key)) }.tint(Color.bad)
            }
        }
    }

    private func act(_ gesture: TodoGesture) {
        open = nil
        model.act(store.client, gesture)
    }

    @ViewBuilder private var mark: some View {
        if line.state == .waiting || line.fixed {
            Group {
                if line.state == .waiting { Circle().fill(Color.accentText).frame(width: 8, height: 8) }
                else { Image(systemName: "circle.lefthalf.filled").foregroundStyle(Color.amber) }
            }
            .frame(width: 40, height: 44).accessibilityHidden(true)
        } else {
            let name = done ? "Remettre à faire" : line.stepKey != nil ? "Marquer l'étape comme faite" : "Marquer comme fait"
            Button { act(.check(key: line.tick, done: !done)) } label: {
                Image(systemName: done ? "checkmark.circle.fill" : line.state == .next ? "circle" : "circle.lefthalf.filled")
                    .foregroundStyle(line.state == .now ? Color.amber : Color.muted)
                    .frame(width: 40, height: 44).contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("\(name) : \(line.title)")
        }
    }

    private var head: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(line.title).foregroundStyle(done ? Color.muted : Color.ink)
            if line.state == .waiting { Text("Attend ta réponse").font(.footnote).foregroundStyle(Color.accentText) }
            if line.state == .now, let steps = line.steps {
                HStack(spacing: 3) {
                    ForEach(Array(steps.enumerated()), id: \.offset) { _, s in
                        Capsule().fill(s.state == .done ? Color.muted : s.state == .here ? Color.amber : Color.raised).frame(height: 4)
                    }
                }
                .frame(maxWidth: 220).padding(.top, 4)
                .accessibilityHidden(true)
                if !unfolded, let text = line.stepLine { Text(text).font(.footnote).foregroundStyle(Color.muted) }
            }
        }
        .multilineTextAlignment(.leading)
        .padding(.vertical, 11)
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
        .contentShape(.rect)
    }

    private var more: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let steps = line.steps {
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(Array(steps.enumerated()), id: \.offset) { _, s in
                        HStack(alignment: .firstTextBaseline, spacing: 8) {
                            Image(systemName: s.state == .done ? "checkmark" : s.state == .here ? "circle.fill" : "circle")
                                .font(.caption2).foregroundStyle(s.state == .here ? Color.amber : Color.muted).frame(width: 14)
                                .accessibilityLabel(s.state == .done ? "Fait" : s.state == .here ? "En cours" : "À faire")
                            Text(s.title).foregroundStyle(s.state == .here ? Color.ink : Color.muted)
                        }
                    }
                }
            }
            if !line.detail.isEmpty { Text(line.detail) }
            if !line.doneWhen.isEmpty { Text("Fini quand : \(line.doneWhen)") }
            if !line.fixed, !done {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 8) { gestures }
                    VStack(alignment: .leading, spacing: 8) { gestures }
                }
            }
        }
        .font(.footnote).foregroundStyle(Color.muted)
        .padding(.bottom, 14)
    }

    @ViewBuilder private var gestures: some View {
        if line.state == .waiting {
            pill("Répondre") { answer(line) }
        } else {
            if line.state != .now { pill("Faire maintenant") { act(.now(key: line.key)) } }
            if line.state == .next, !first { pill("En premier") { act(.first(key: line.key)) } }
            pill("Retirer", quiet: true) { act(.remove(key: line.key)) }
        }
    }

    private func pill(_ name: String, quiet: Bool = false, _ run: @escaping () -> Void) -> some View {
        Button(action: run) {
            Text(name).font(.subheadline.weight(.medium)).lineLimit(1).fixedSize()
                .foregroundStyle(quiet ? Color.muted : Color.ink)
                .padding(.horizontal, 14).frame(height: 40)
                .background(quiet ? .clear : Color.raised, in: .capsule)
                .contentShape(.capsule)
        }
        .buttonStyle(.plain)
    }
}

/// Ajouter une tâche, au bout de la liste.
struct TodoAdd: View {
    let model: TodoModel
    @Environment(Store.self) private var store
    @State private var text = ""

    private var clean: String { String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(500)) }

    var body: some View {
        HStack(spacing: 2) {
            Image(systemName: "plus").foregroundStyle(Color.muted).frame(width: 40, height: 44).accessibilityHidden(true)
            TextField("Ajouter une tâche", text: $text).submitLabel(.done).onSubmit(add)
            if !clean.isEmpty { Button("Ajouter", action: add).buttonStyle(.borderless).fontWeight(.semibold) }
        }
        .listRowInsets(EdgeInsets(top: 0, leading: 8, bottom: 0, trailing: 16))
    }

    private func add() {
        guard !clean.isEmpty else { return }
        model.act(store.client, .add(clean)) { text = "" }
    }
}

/// Ce que le dernier geste a fait, avec « Annuler » ; un refus s'y dit aussi.
struct TodoSaid: View {
    let model: TodoModel
    @Environment(Store.self) private var store

    var body: some View {
        if let said = model.said {
            HStack(spacing: 12) {
                Text(said.text).font(.subheadline).foregroundStyle(said.bad ? Color.bad : Color.ink)
                    .frame(maxWidth: .infinity, alignment: .leading)
                if said.undo != nil {
                    Button("Annuler") { model.undo(store.client) }.font(.subheadline.weight(.semibold)).foregroundStyle(Color.accentText)
                        .buttonStyle(.plain)
                    // Jamais grisé : sur iPad, l'état grisé restait figé après l'arrivée du bandeau. La file garde l'ordre.
                }
                Button("Fermer ce message", systemImage: "xmark") { model.dismiss() }
                    .labelStyle(.iconOnly).font(.footnote).foregroundStyle(Color.muted).buttonStyle(.plain)
                    .frame(width: 32, height: 32).contentShape(.rect)
            }
            .padding(.leading, 16).padding(.trailing, 8).padding(.vertical, 10)
            .background(Color.raised, in: .rect(cornerRadius: 16))
            .padding(.horizontal, 16).padding(.bottom, 8)
            .transition(.move(edge: .bottom).combined(with: .opacity))
        }
    }
}

/// La page « À faire », en entier.
struct TodoPage: View {
    let model: TodoModel
    let answer: (TodoLine) -> Void
    @Environment(Store.self) private var store
    @State private var open: String?
    @State private var shown = 8
    @State private var unfolded: Set<String> = []
    @State private var archive: TodoArchive?

    private var list: TodoList { (model.list ?? TodoList()).with(store.timelines[model.sessionId]?.tasks ?? []) }

    var body: some View {
        let list = self.list
        let next = list.lines(.next)
        List { Group {
            if let problem = model.problem { Section { SessionRetry(message: "La todo ne se lit pas : \(problem)") { Task { await model.load(store.client) } } } }
            group("Attend ta réponse", list.lines(.waiting))
            group("Maintenant", list.lines(.now))
            Section(caption: next.isEmpty ? "Ensuite" : "Ensuite · \(next.count)") {
                ForEach(next.prefix(shown), id: \.key) { line in
                    row(line, first: line.key == next.first?.key)
                        .accessibilityAction(named: "Monter") { shift(line, by: -1) }
                        .accessibilityAction(named: "Descendre") { shift(line, by: 2) }
                }
                .onMove { from, to in
                    guard let from = from.first else { return }
                    open = nil
                    model.move(store.client, from: from, to: to)
                }
                if next.count > shown { Button("Voir les \(next.count - shown) suivantes") { withAnimation { shown = next.count } }.foregroundStyle(Color.muted) }
                if model.list?.present == true { TodoAdd(model: model) }
            }
            folded("Commencées, laissées de côté", list.lines(.started))
            let done = list.lines(.done)
            folded("Finies", done)
            if !done.isEmpty { Button("Archiver les finies") { model.preview(store.client) { archive = $0 } }.disabled(model.busy) }
            asleep(list)
            }.unruled()
        }
        .contextMenu(forSelectionType: String.self) { _ in } // sans lui, iOS ne soulève pas la ligne qu'on maintient
        .sessionList()
        .ground()
        .navigationTitle("À faire")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await model.load(store.client) }
        .safeAreaInset(edge: .bottom, spacing: 0) { TodoSaid(model: model) }
        .confirmationDialog("Archiver les finies", isPresented: Binding(get: { archive != nil }, set: { if !$0 { archive = nil } }), titleVisibility: .visible, presenting: archive) { a in
            if !a.nothing { Button("Archiver") { model.archive(store.client) } }
            Button(a.nothing ? "Fermer" : "Annuler", role: .cancel) {}
        } message: { Text($0.text) }
    }

    private func shift(_ line: TodoLine, by: Int) {
        guard let at = list.lines(.next).firstIndex(where: { $0.key == line.key }) else { return }
        model.move(store.client, from: at, to: at + by)
    }

    private func row(_ line: TodoLine, first: Bool = false) -> some View { TodoRow(model: model, line: line, first: first, open: $open, answer: answer) }

    // Deux blocs identiques portent la même clé : le rang les distingue à l'écran.
    @ViewBuilder private func group(_ title: String, _ lines: [TodoLine]) -> some View {
        if !lines.isEmpty { Section(caption: title) { ForEach(Array(lines.enumerated()), id: \.offset) { _, l in row(l) } } }
    }

    private func fold(_ title: String, _ count: Int) -> some View {
        Button { withAnimation(.snappy) { _ = unfolded.contains(title) ? unfolded.remove(title) : unfolded.insert(title).memberAfterInsert } } label: {
            HStack(spacing: 10) {
                Image(systemName: "chevron.right").font(.footnote).rotationEffect(.degrees(unfolded.contains(title) ? 90 : 0))
                Text(title)
                Spacer()
                Text("\(count)").monospacedDigit()
            }
            .foregroundStyle(Color.muted).frame(minHeight: 44).contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityValue(unfolded.contains(title) ? "Déplié" : "Replié")
    }

    @ViewBuilder private func folded(_ title: String, _ lines: [TodoLine]) -> some View {
        if !lines.isEmpty {
            Section {
                fold(title, lines.count)
                if unfolded.contains(title) { ForEach(Array(lines.enumerated()), id: \.offset) { _, l in row(l) } }
            }
        }
    }

    @ViewBuilder private func asleep(_ list: TodoList) -> some View {
        if let problem = list.asleepProblem { Text("Le sommeil ne se lit pas : \(problem)").font(.footnote).foregroundStyle(Color.bad) }
        if !list.asleep.isEmpty {
            Section {
                fold("En sommeil", list.asleep.count)
                if unfolded.contains("En sommeil") {
                    ForEach(Array(list.asleep.enumerated()), id: \.offset) { _, a in
                        HStack(spacing: 12) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(a.title)
                                Text(a.since).font(.footnote).foregroundStyle(Color.muted)
                            }
                            Spacer(minLength: 8)
                            Button("Reprendre") { model.act(store.client, .wake(key: a.key)) }
                                .buttonStyle(.borderless).fontWeight(.medium).disabled(model.busy)
                                .accessibilityLabel("Reprendre : \(a.title)")
                        }
                    }
                }
            }
        }
    }
}
