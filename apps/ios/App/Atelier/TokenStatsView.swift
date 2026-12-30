// Analyse de la consommation réelle de jetons par agent, moteur et période (1 h, 24 h, 7 j, 30 j).
import HudKit
import SwiftUI

struct AtelierTokenStatsView: View {
    @Environment(Store.self) private var store
    @State private var period = "24h"
    @State private var provider = "all"
    @State private var selectedKeys: Set<String> = []
    @State private var pickingAgents = false
    @State private var report: AtelierTokenStats?
    @State private var loading = false
    @State private var error: String?

    private static let periods: [(id: String, label: String)] = [
        ("1h", "1 h"),
        ("24h", "24 h"),
        ("7d", "7 j"),
        ("30d", "30 j"),
    ]

    private static let providers: [(id: String, label: String)] = [
        ("all", "Tous"),
        ("claude", "Claude"),
        ("antigravity", "Antigravity"),
        ("opencode", "OpenCode"),
    ]

    private var allAgents: [AtelierAgentTokenStat] { report?.agents ?? [] }

    private var shownAgents: [AtelierAgentTokenStat] {
        guard !selectedKeys.isEmpty else { return allAgents }
        return allAgents.filter { selectedKeys.contains($0.key) }
    }

    private var totalFresh: Int { shownAgents.reduce(0) { $0 + $1.freshTokens } }
    private var totalNewInput: Int { shownAgents.reduce(0) { $0 + $1.inputTokens + $1.cachedWriteTokens } }
    private var totalOutput: Int { shownAgents.reduce(0) { $0 + $1.outputTokens } }
    private var totalCachedRead: Int { shownAgents.reduce(0) { $0 + $1.cachedReadTokens } }
    private var totalTurns: Int { shownAgents.reduce(0) { $0 + $1.turns } }
    private var claudeFresh: Int { shownAgents.filter { $0.provider == "claude" }.reduce(0) { $0 + $1.freshTokens } }
    private var agyFresh: Int { shownAgents.filter { $0.provider == "antigravity" }.reduce(0) { $0 + $1.freshTokens } }

    var body: some View {
        AtelierScroll {
            AtelierIntro("Analyse les jetons neufs (entrée et sortie) séparément du cache relu, par agent et sur la période choisie.")
            controls
            if let error {
                Text(error).font(.footnote).foregroundStyle(Color.bad)
            }
            if loading && report == nil {
                AtelierWaiting(text: "Calcul de la consommation…") {}
            } else if report != nil {
                summary
                if provider == "all", claudeFresh > 0 || agyFresh > 0 {
                    providerSplit
                }
                if shownAgents.isEmpty {
                    Text("Aucune consommation enregistrée sur cette période.")
                        .font(.subheadline).foregroundStyle(Color.muted)
                        .padding(.top, 12)
                } else {
                    AtelierHeading("Par agent", "\(shownAgents.count) agent\(shownAgents.count > 1 ? "s" : "")")
                    let maxFresh = max(1, shownAgents.map(\.freshTokens).max() ?? 1)
                    AtelierGroup {
                        ForEach(Array(shownAgents.enumerated()), id: \.element.id) { rank, agent in
                            agentRow(agent, rank: rank, maxFresh: maxFresh)
                        }
                    }
                }
            }
        }
        .refreshable { await load() }
        .atelierPage("Consommation de tokens", .upkeep)
        .task(id: "\(period)-\(provider)") { await load() }
        .sheet(isPresented: $pickingAgents) {
            AgentFilterSheet(agents: allAgents, selected: $selectedKeys)
        }
    }

    private var controls: some View {
        VStack(alignment: .leading, spacing: 10) {
            Picker("Période", selection: $period) {
                ForEach(Self.periods, id: \.id) { Text($0.label).tag($0.id) }
            }
            .pickerStyle(.segmented)

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(Self.providers, id: \.id) { item in
                        let on = provider == item.id
                        Button {
                            provider = item.id
                            selectedKeys.removeAll()
                        } label: {
                            HStack(spacing: 5) {
                                if item.id != "all" { AgentLogo(provider: item.id, size: 11) }
                                Text(item.label).font(.footnote.weight(on ? .semibold : .regular))
                            }
                            .foregroundStyle(on ? Color.ground : Color.ink)
                            .padding(.horizontal, 12).frame(height: 34)
                            .background(on ? Color.ink : Color.card, in: .capsule)
                        }
                        .buttonStyle(.plain)
                    }

                    Button {
                        pickingAgents = true
                    } label: {
                        let active = !selectedKeys.isEmpty
                        HStack(spacing: 5) {
                            Image(systemName: "line.3.horizontal.decrease").font(.caption.weight(.medium))
                            Text(active ? "\(selectedKeys.count) agent\(selectedKeys.count > 1 ? "s" : "")" : "Filtrer les agents")
                                .font(.footnote.weight(active ? .semibold : .regular))
                        }
                        .foregroundStyle(active ? Color.accentText : Color.ink)
                        .padding(.horizontal, 12).frame(height: 34)
                        .background(active ? Color.amber.opacity(0.14) : Color.card, in: .capsule)
                    }
                    .buttonStyle(.plain)
                    .disabled(allAgents.isEmpty)
                }
            }
        }
    }

    private var summary: some View {
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 10, alignment: .top), GridItem(.flexible(), spacing: 10, alignment: .top)], spacing: 10) {
            VStack(alignment: .leading, spacing: 3) {
                Text("Jetons neufs").font(.caption).foregroundStyle(Color.muted)
                Text(Self.formatTokens(totalFresh))
                    .font(.title.weight(.bold)).monospacedDigit()
                    .foregroundStyle(Color.ink)
                    .lineLimit(1).minimumScaleFactor(0.65)
                Text("\(totalTurns) tour\(totalTurns > 1 ? "s" : "")").font(.caption).foregroundStyle(Color.muted)
            }
            .atelierCard(padding: 14)

            VStack(alignment: .leading, spacing: 4) {
                detailLine("Entrée", totalNewInput)
                detailLine("Sortie", totalOutput)
                detailLine("Cache relu", totalCachedRead)
            }
            .atelierCard(padding: 14)
        }
    }

    private func detailLine(_ label: String, _ value: Int) -> some View {
        HStack {
            Text(label).font(.caption).foregroundStyle(Color.muted)
            Spacer(minLength: 4)
            Text(Self.formatTokens(value)).font(.caption.weight(.semibold)).monospacedDigit().foregroundStyle(Color.ink)
        }
    }

    private var providerSplit: some View {
        let codeFresh = shownAgents.filter { $0.provider == "opencode" }.reduce(0) { $0 + $1.freshTokens }
        let sum = max(1, claudeFresh + agyFresh + codeFresh)
        let parts: [(Double, Color)] = [
            (Double(claudeFresh) / Double(sum), Color.claudeTone),
            (Double(agyFresh) / Double(sum), Color.live),
            (Double(codeFresh) / Double(sum), Color.ink),
        ].filter { $0.0 > 0 }
        return VStack(alignment: .leading, spacing: 8) {
            AtelierTrack(parts: parts, height: 7)
            HStack {
                HStack(spacing: 5) {
                    AgentLogo(provider: "claude", size: 11)
                    Text("Claude · \(Self.formatTokens(claudeFresh))").font(.caption).foregroundStyle(Color.muted).monospacedDigit()
                }
                Spacer()
                HStack(spacing: 5) {
                    AgentLogo(provider: "antigravity", size: 11)
                    Text("Antigravity · \(Self.formatTokens(agyFresh))").font(.caption).foregroundStyle(Color.muted).monospacedDigit()
                }
                if codeFresh > 0 {
                    Spacer()
                    HStack(spacing: 5) {
                        AgentLogo(provider: "opencode", size: 11)
                        Text("OpenCode · \(Self.formatTokens(codeFresh))").font(.caption).foregroundStyle(Color.muted).monospacedDigit()
                    }
                }
            }
        }
        .atelierCard(padding: 14)
    }

    private func agentRow(_ agent: AtelierAgentTokenStat, rank: Int, maxFresh: Int) -> some View {
        let ratio = Double(agent.freshTokens) / Double(maxFresh)
        let newInput = agent.inputTokens + agent.cachedWriteTokens
        let breakdown = "E \(Self.formatTokens(newInput)) · S \(Self.formatTokens(agent.outputTokens)) · Cache relu \(Self.formatTokens(agent.cachedReadTokens)) · \(agent.turns) t."
        return VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                AgentLogo(provider: agent.provider, size: 12)
                Text(agent.name).font(.body.weight(.semibold)).foregroundStyle(Color.ink).lineLimit(1)
                Spacer(minLength: 8)
                Text(Self.formatTokens(agent.freshTokens))
                    .font(.subheadline.weight(.semibold)).monospacedDigit()
                    .foregroundStyle(rank == 0 ? Color.accentText : Color.ink)
            }
            AtelierTrack(parts: [(ratio, rank == 0 ? Color.amber : Color.faint)], height: 5)
            Text(breakdown).font(.caption).foregroundStyle(Color.muted).monospacedDigit().lineLimit(1)
        }
        .padding(.horizontal, 14).padding(.vertical, 10)
    }

    private func load() async {
        guard let client = store.client else { return }
        loading = true
        error = nil
        do {
            report = try await client.atelierTokenStats(period: period, provider: provider)
        } catch {
            if !Task.isCancelled { self.error = error.localizedDescription }
        }
        loading = false
    }

    static func formatTokens(_ n: Int) -> String {
        if n >= 1_000_000 {
            let v = Double(n) / 1_000_000.0
            return "\(v.formatted(.number.precision(.fractionLength(0...1)).locale(Locale(identifier: "fr_FR")))) M"
        }
        if n >= 1_000 {
            let v = Double(n) / 1_000.0
            return "\(v.formatted(.number.precision(.fractionLength(0...1)).locale(Locale(identifier: "fr_FR")))) k"
        }
        return "\(n)"
    }
}

private struct AgentFilterSheet: View {
    let agents: [AtelierAgentTokenStat]
    @Binding var selected: Set<String>
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        CompactSheet(title: "Filtrer les agents") {
            VStack(alignment: .leading, spacing: 12) {
                HStack {
                    Text(selected.isEmpty ? "Tous les agents sont inclus." : "\(selected.count) sélectionné\(selected.count > 1 ? "s" : "")")
                        .font(.footnote).foregroundStyle(Color.muted)
                    Spacer()
                    if !selected.isEmpty {
                        Button("Tous") { selected.removeAll() }
                            .font(.footnote.weight(.medium)).foregroundStyle(Color.accentText)
                    }
                }
                ScrollView {
                    VStack(spacing: 4) {
                        ForEach(agents) { agent in
                            let on = selected.contains(agent.key)
                            CompactCheckLine(
                                name: agent.name,
                                hint: "\(providerName(agent.provider)) · \(AtelierTokenStatsView.formatTokens(agent.freshTokens)) neufs",
                                checked: on
                            ) {
                                if on { selected.remove(agent.key) } else { selected.insert(agent.key) }
                            }
                        }
                    }
                }
                .frame(maxHeight: 320)

                Button("Appliquer") { dismiss() }
                    .buttonStyle(CompactActionButton(kind: .primary))
            }
        }
    }
}
