// « En parallèle » : la liste, le détail d'un sous-agent ou d'une commande, et la pastille au-dessus de la saisie.
import HudKit
import SwiftUI

private func clock(_ date: Date) -> Double { date.timeIntervalSince1970 * 1000 }

private struct ParallelMark: View {
    let state: ParallelLine.State

    var body: some View {
        Group {
            switch state {
            case .working: Spinner()
            case .done: Image(systemName: "checkmark").foregroundStyle(Color.muted)
            case .unknown: Image(systemName: "terminal").foregroundStyle(Color.muted)
            case .failed: Image(systemName: "xmark").foregroundStyle(Color.bad)
            case .stopped: Image(systemName: "xmark").foregroundStyle(Color.muted)
            }
        }
        .font(.footnote.weight(.semibold))
        .frame(width: 18)
    }
}

/// Au travail et en échec devant ; les finis se replient, sauf s'il n'y a plus qu'eux.
struct ParallelSection: View {
    let sessionId: String
    /// Faux sous un écran qui porte déjà ce titre.
    var titled = true
    @Environment(Store.self) private var store
    @State private var allDone = false

    var body: some View {
        let lines = store.timelines[sessionId]?.parallel ?? []
        if !lines.isEmpty {
            let front = lines.filter { $0.state != .done }, done = lines.filter { $0.state == .done }
            let working = lines.count { $0.state == .working }
            Section(caption: [titled ? "En parallèle" : nil, working > 0 ? "\(working) au travail" : nil].compactMap(\.self).joined(separator: " · ")) {
                ForEach(front) { row($0) }
                if allDone || front.isEmpty { ForEach(done) { row($0) } }
                else if !done.isEmpty {
                    Button(done.count > 1 ? "Voir les \(done.count) finis" : "Voir celui qui a fini") { allDone = true }.foregroundStyle(Color.muted)
                }
            }
            .listRowBackground(Color.clear)
        }
    }

    private func row(_ line: ParallelLine) -> some View {
        NavigationLink { ParallelDetail(sessionId: sessionId, id: line.id) } label: { ParallelRow(line: line) }
            .accessibilityIdentifier("parallele")
    }
}

private struct ParallelRow: View {
    let line: ParallelLine

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { time in
            HStack(spacing: 10) {
                ParallelMark(state: line.state)
                VStack(alignment: .leading, spacing: 2) {
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        Text(line.name).lineLimit(1)
                        if !line.model.isEmpty { Text(line.model).font(.caption).foregroundStyle(Color.muted).lineLimit(1) }
                    }
                    Text(line.says).font(.footnote).lineLimit(1)
                        .foregroundStyle(line.state == .failed ? Color.bad : line.asks ? Color.accentText : Color.muted)
                }
                Spacer(minLength: 6)
                if line.state != .unknown {
                    Text(ParallelLine.duration((line.end ?? clock(time.date)) - line.start)).font(.footnote).monospacedDigit().foregroundStyle(Color.muted)
                }
            }
        }
    }
}

struct ParallelDetail: View {
    let sessionId: String
    let id: String
    @Environment(Store.self) private var store
    @State private var armed = false
    @State private var sent = false
    @State private var all = false
    @State private var output: CommandOutput?
    @State private var read = false

    var body: some View {
        let timeline = store.timelines[sessionId]
        let agent = timeline?.agents.first { $0.id == id }
        let command = timeline?.commands.first { $0.id == id }
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                if let line = agent.map({ ParallelLine($0) }) ?? command.map({ ParallelLine($0) }) {
                    header(line, kind: agent?.kind)
                    if line.state == .failed { Text(agent?.error ?? line.says).font(.footnote).foregroundStyle(Color.bad) }
                    if line.asks { Text(line.says).font(.footnote).foregroundStyle(Color.accentText) }
                    if let agent { about(agent, working: line.state == .working) }
                    if let command { terminal(command) }
                } else {
                    Text("Il n'est plus dans ce fil.").foregroundStyle(Color.muted)
                }
            }
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .ground()
        .navigationBarTitleDisplayMode(.inline)
        // Tant qu'elle peut écrire, sa sortie se relit ; finie, une dernière fois.
        .task(id: command?.state) {
            guard command != nil else { return }
            repeat {
                if let client = store.client { output = (try? await client.commandOutput(sessionId, id)) ?? output }
                read = true
                try? await Task.sleep(for: .seconds(3))
            } while !Task.isCancelled && command?.endedAt == nil
        }
        // Toujours au travail après coup : l'arrêt n'a pas pris, on peut le redemander.
        .task(id: sent) {
            guard sent else { return }
            try? await Task.sleep(for: .seconds(10))
            if !Task.isCancelled { (sent, armed) = (false, false) }
        }
    }

    private func header(_ line: ParallelLine, kind: String?) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(line.name).font(.title3.weight(.semibold))
            TimelineView(.periodic(from: .now, by: 1)) { time in
                HStack(spacing: 8) {
                    ParallelMark(state: line.state)
                    Text(line.stateLine(now: clock(time.date), kind: kind)).monospacedDigit()
                    if !line.model.isEmpty { Text(line.model) }
                }
                .font(.footnote).foregroundStyle(Color.muted)
            }
            if line.stoppable {
                Button(sent ? "Arrêt demandé" : armed ? "Confirmer l'arrêt" : "Arrêter") {
                    if !armed { armed = true }
                    else if store.cancelSubagent(sessionId, id) { sent = true }
                }
                .buttonStyle(.bordered)
                .tint(armed && !sent ? Color.bad : Color.muted)
                .disabled(sent)
                .accessibilityIdentifier("arreter")
            }
        }
    }

    @ViewBuilder private func about(_ agent: SubAgent, working: Bool) -> some View {
        if let result = agent.result, !result.isEmpty {
            block("Ce qu'il a rendu", copy: result) { MarkdownView(text: result) }
        }
        if let request = agent.request, !request.isEmpty {
            block("Ce qu'on lui a demandé") {
                Text(request).font(.subheadline).foregroundStyle(Color.muted).lineLimit(all ? nil : 3)
                if request.count > 120 || request.contains("\n") { Button(all ? "Réduire" : "Tout lire") { all.toggle() }.font(.footnote) }
            }
        }
        if !agent.steps.isEmpty {
            // Au travail, ses gestes en direct ; fini, repliés.
            if working {
                block("Gestes en direct") { steps(agent) }
            } else {
                DisclosureGroup(agent.steps.count > 1 ? "\(agent.steps.count) gestes" : "1 geste") { steps(agent).padding(.top, 8) }
                    .font(.footnote).tint(Color.muted)
            }
        }
    }

    private func steps(_ agent: SubAgent) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(agent.steps) { ToolLine(tool: $0) }
        }
    }

    private func terminal(_ command: BackCommand) -> some View {
        block("Commande", copy: command.command) {
            let text = (output?.texte ?? "").replacingOccurrences(of: "\u{1B}\\[[0-9;?]*[A-Za-z]", with: "", options: .regularExpression).trimmingCharacters(in: .newlines)
            Text("$ " + command.command + (text.isEmpty ? "" : "\n\n" + text))
                .font(.footnote.monospaced()).textSelection(.enabled)
                .padding(12).frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.raised, in: .rect(cornerRadius: 12))
            if read, text.isEmpty { Text(command.endedAt == nil ? "Pas encore de sortie à lire." : output != nil ? "Elle n'a rien écrit." : "Sa sortie n'est plus sur le poste.").font(.footnote).foregroundStyle(Color.muted) }
            if output?.coupee == true { Text("Seule la fin de la sortie est montrée.").font(.footnote).foregroundStyle(Color.muted) }
        }
    }

    private func block(_ title: String, copy: String? = nil, @ViewBuilder content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(title).font(.footnote.weight(.medium)).foregroundStyle(Color.muted)
                Spacer()
                if let copy { Button("Copier") { UIPasteboard.general.string = copy }.font(.footnote) }
            }
            content()
        }
    }
}

/// Panneau fermé : qui travaille à côté, d'un coup d'œil. Un toucher ouvre la liste, ou le détail s'il est seul.
struct ParallelPill: View {
    let sessionId: String
    @Environment(Store.self) private var store
    @State private var open = false
    @State private var only: String?

    var body: some View {
        let working = (store.timelines[sessionId]?.parallel ?? []).filter { $0.state == .working }
        Group {
            if !working.isEmpty {
                Button {
                    only = working.count == 1 ? working[0].id : nil
                    open = true
                } label: {
                    TimelineView(.periodic(from: .now, by: 1)) { time in
                        HStack(spacing: 8) {
                            Spinner()
                            // Ce qu'il dit ne s'affiche que s'il tient en entier à côté du nom ; une question, toujours.
                            let name = Text(working.count == 1 ? working[0].name : "\(working.count) en parallèle").fontWeight(.medium).lineLimit(1)
                            let asks = working.count == 1 && working[0].asks
                            let says = Text(working.count == 1 ? working[0].says : working.map(\.name).joined(separator: ", "))
                                .foregroundStyle(asks ? Color.accentText : Color.muted).lineLimit(1)
                            if asks {
                                name.layoutPriority(1)
                                says
                            } else {
                                ViewThatFits(in: .horizontal) {
                                    HStack(spacing: 8) { name; says }
                                    name
                                }
                            }
                            Spacer(minLength: 4)
                            if working.count == 1 { Text(ParallelLine.duration(clock(time.date) - working[0].start)).monospacedDigit().foregroundStyle(Color.muted).lineLimit(1).fixedSize() }
                            Image(systemName: "chevron.right").font(.caption2).foregroundStyle(Color.muted)
                        }
                        .font(.footnote)
                        .padding(.horizontal, 14).frame(minHeight: 40)
                        .background(Color.card, in: .capsule)
                        .contentShape(.capsule)
                    }
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("pastille-parallele")
                .padding(.horizontal, 16).padding(.bottom, 6)
            }
        }
        .sheet(isPresented: $open) {
            NavigationStack {
                Group {
                    if let only { ParallelDetail(sessionId: sessionId, id: only) }
                    else { List { ParallelSection(sessionId: sessionId, titled: false).unruled() }.sessionList().ground().navigationTitle("En parallèle") }
                }
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Fermer") { open = false } } }
            }
            .presentationDetents([.medium, .large])
            .presentationBackground(Color.ground)
        }
    }
}
