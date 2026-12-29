// Profils et contexte : plafonds et auto-compactage, par catégorie puis agent par agent.
import HudKit
import SwiftUI

private let categories: [(id: String, plural: String, one: String, hint: String)] = [
    ("conseiller", "Conseillers", "Conseiller", "CTO, Archi, Designer, PO, QA, VIZ, Harness"),
    ("executant", "Exécutants", "Exécutant", "OPS, PBI, NXT, dev et exécution"),
    ("autre", "Autres", "Autre", "Projets sans profil détecté"),
]

private let caps = [200_000, 250_000, 300_000, 350_000, 400_000, 500_000, 750_000]
private let idles = [15, 30, 60, 120]

private func capLabel(_ tokens: Int?) -> String {
    guard let tokens else { return "Du modèle" }
    let style = FloatingPointFormatStyle<Double>(locale: Locale(identifier: "fr_FR")).precision(.fractionLength(0...1))
    if tokens >= 1_000_000 { return (Double(tokens) / 1_000_000).formatted(style) + " M" }
    return tokens >= 1000 ? (Double(tokens) / 1000).formatted(style) + " k" : "\(tokens)"
}

private func idleLabel(_ minutes: Int?) -> String {
    guard let minutes else { return "Inactivité : Off" }
    return "Inactif " + (minutes >= 60 && minutes % 60 == 0 ? "\(minutes / 60) h" : "\(minutes) min")
}

/// « 300 k · auto-compact · inactif 30 min »
private func summary(_ cap: Int?, _ auto: Bool, _ idle: Int?) -> String {
    var parts = [capLabel(cap), auto ? "auto-compact" : "manuel"]
    if let idle { parts.append(idleLabel(idle).lowercased()) }
    return parts.joined(separator: " · ")
}

/// Les valeurs proposées, plus celle en place si elle vient d'ailleurs.
private func offered(_ base: [Int], _ current: Int?) -> [Int] {
    guard let current, !base.contains(current) else { return base }
    return (base + [current]).sorted()
}

@MainActor @Observable
private final class ContextModel {
    var state: ContextPolicyState?
    var error: String?
    var failure: String?
    var saving = false

    func load(_ client: HudClient?) async {
        guard let client else { return }
        do {
            state = try await client.contextPolicy()
            error = nil
        } catch {
            if !Task.isCancelled { self.error = settingsErrorText(error) }
        }
    }

    func commit(_ client: HudClient?, _ change: (inout ContextPolicy) -> Void) {
        guard let client, let before = state else { return }
        var next = before.policy
        change(&next)
        let wanted = next
        state?.policy = wanted
        saving = true
        Task {
            failure = await settingsAttempt { try await client.saveContextPolicy(wanted) }
            if failure != nil { state = before }
            await load(client)
            saving = false
        }
    }

    func override(of agent: ContextAgent) -> ContextOverride { state?.policy.agents[agent.key] ?? ContextOverride() }

    func custom(_ agent: ContextAgent) -> Bool {
        let o = override(of: agent)
        return o.maxContextTokens != nil || o.autoCompact != nil || o.idleCompactMinutes != nil || (o.profileClass != nil && o.profileClass != agent.detectedClass)
    }
}

struct ContextSettings: View {
    @Environment(Store.self) private var store
    @State private var model = Memory.kept("contexte") { ContextModel() }
    @State private var query = ""

    /// Le plafond des exécutants, les plus nombreux.
    static func state(_ state: ContextPolicyState) -> String? {
        state.policy.categories["executant"].map { "Plafond " + capLabel($0.maxContextTokens).lowercased() }
    }

    var body: some View {
        SettingsList(title: "Profils et contexte", intro: "Jusqu'où une conversation grossit avant d'être résumée.") {
            if let state = model.state {
                Section(caption: "Par catégorie") {
                    ForEach(categories, id: \.id) { category in
                        if let policy = state.policy.categories[category.id] {
                            NavigationLink { CategoryPage(model: model, id: category.id) } label: {
                                LabeledContent(category.plural, value: capLabel(policy.maxContextTokens))
                            }
                        }
                    }
                }
                agents(state)
            } else if let error = model.error {
                Section { SettingsRetry(message: error) { Task { await model.load(store.client) } } }
            } else {
                Section { SettingsWaiting(text: "Lecture des profils d'agents…") }
            }
        }
        .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Filtrer un agent")
        .task { await model.load(store.client) }
        .refreshable { await model.load(store.client) }
    }

    @ViewBuilder private func agents(_ state: ContextPolicyState) -> some View {
        let q = query.trimmingCharacters(in: .whitespaces)
        let found = state.agents.filter { q.isEmpty || $0.name.localizedCaseInsensitiveContains(q) || $0.path.localizedCaseInsensitiveContains(q) }
        // Rangés comme les catégories : les conseillers, les exécutants, puis les autres.
        let ordered = categories.flatMap { category in found.filter { $0.profileClass == category.id } }
        if !ordered.isEmpty {
            Section(caption: "Par agent") {
                ForEach(ordered) { agent in
                    NavigationLink { AgentContextPage(model: model, id: agent.id) } label: { line(agent) }
                }
            }
        }
    }

    private func line(_ agent: ContextAgent) -> some View {
        let parts = agent.name.components(separatedBy: " · ")
        return LabeledContent {
            Text(capLabel(agent.maxContextTokens))
        } label: {
            HStack {
                Text(parts.count > 1 ? parts.dropFirst().joined(separator: " · ") : agent.name).lineLimit(1)
                if model.custom(agent) { Text("Perso").font(.caption.weight(.semibold)).foregroundStyle(Color.accentText) }
            }
            if parts.count > 1 { Text(parts[0]) }
        }
    }
}

private struct CategoryPage: View {
    @Bindable var model: ContextModel
    let id: String
    @Environment(Store.self) private var store

    private var meta: (id: String, plural: String, one: String, hint: String)? { categories.first { $0.id == id } }

    var body: some View {
        SettingsList(title: meta?.plural ?? id) {
            if let policy = model.state?.policy.categories[id] {
                Section {
                    Picker("Plafond de contexte", selection: Binding(get: { policy.maxContextTokens ?? 0 }, set: { v in set { $0.maxContextTokens = v == 0 ? nil : v } })) {
                        Text("Natif (modèle)").tag(0)
                        ForEach(offered(caps, policy.maxContextTokens), id: \.self) { Text(capLabel($0)).tag($0) }
                    }
                    Picker("Auto-compact après inactivité", selection: Binding(get: { policy.idleCompactMinutes ?? 0 }, set: { v in set { $0.idleCompactMinutes = v == 0 ? nil : v } })) {
                        Text("Off").tag(0)
                        ForEach(offered(idles, policy.idleCompactMinutes), id: \.self) { Text(idleLabel($0)).tag($0) }
                    }
                    SettingsToggle(name: "Auto-compact", isOn: Binding(get: { policy.autoCompact }, set: { v in set { $0.autoCompact = v } }))
                } footer: {
                    Text("\(meta?.hint ?? ""). L'inactivité ne compacte que les contextes d'au moins 30 k.")
                }
                .disabled(model.saving)
            }
        }
        .settingsFailure($model.failure)
    }

    private func set(_ change: (inout ContextCategoryPolicy) -> Void) {
        model.commit(store.client) { policy in
            guard var category = policy.categories[id] else { return }
            change(&category)
            policy.categories[id] = category
        }
    }
}

private struct AgentContextPage: View {
    @Bindable var model: ContextModel
    let id: String
    @Environment(Store.self) private var store

    /// -1 : hériter de la catégorie ; 0 : « null » (natif, ou coupé) ; sinon la valeur.
    private func choice(_ value: Int??) -> Int {
        guard let value else { return -1 }
        return value ?? 0
    }

    private func value(_ choice: Int) -> Int?? {
        if choice < 0 { return nil }
        return .some(choice == 0 ? nil : choice)
    }

    var body: some View {
        let agent = model.state?.agents.first { $0.id == id }
        SettingsList(title: agent?.name ?? "Agent") {
            if let agent, let category = model.state?.policy.categories[agent.profileClass] {
                let over = model.override(of: agent)
                Section {
                    Picker("Catégorie", selection: Binding(get: { agent.profileClass }, set: { v in set(agent) { $0.profileClass = v == agent.detectedClass ? nil : v } })) {
                        ForEach(categories, id: \.id) { Text($0.one).tag($0.id) }
                    }
                    Picker("Plafond de contexte", selection: Binding(get: { choice(over.maxContextTokens) }, set: { v in set(agent) { $0.maxContextTokens = value(v) } })) {
                        Text("Hériter (\(capLabel(category.maxContextTokens)))").tag(-1)
                        Text("Natif").tag(0)
                        ForEach(offered(caps, over.maxContextTokens ?? nil), id: \.self) { Text(capLabel($0)).tag($0) }
                    }
                    Picker("Auto-compact", selection: Binding(get: { over.autoCompact.map { $0 ? 1 : 0 } ?? -1 }, set: { v in set(agent) { $0.autoCompact = v < 0 ? nil : v == 1 } })) {
                        Text("Hériter (\(category.autoCompact ? "Auto" : "Manuel"))").tag(-1)
                        Text("Auto").tag(1)
                        Text("Manuel").tag(0)
                    }
                    Picker("Après inactivité", selection: Binding(get: { choice(over.idleCompactMinutes) }, set: { v in set(agent) { $0.idleCompactMinutes = value(v) } })) {
                        Text("Hériter (\(category.idleCompactMinutes == nil ? "Off" : idleLabel(category.idleCompactMinutes)))").tag(-1)
                        Text("Off").tag(0)
                        ForEach(offered(idles, over.idleCompactMinutes ?? nil), id: \.self) { Text(idleLabel($0)).tag($0) }
                    }
                } footer: {
                    Text("Effectif : " + summary(agent.maxContextTokens, agent.autoCompact, agent.idleCompactMinutes) + "\n" + agent.path)
                }
                .disabled(model.saving)
                if model.custom(agent) {
                    Section {
                        Button("Réinitialiser aux valeurs de la catégorie") {
                            model.commit(store.client) { $0.agents[agent.key] = nil }
                        }
                        .disabled(model.saving)
                    }
                }
            }
        }
        .settingsFailure($model.failure)
    }

    private func set(_ agent: ContextAgent, _ change: (inout ContextOverride) -> Void) {
        model.commit(store.client) { policy in
            var over = policy.agents[agent.key] ?? ContextOverride()
            change(&over)
            policy.agents[agent.key] = over.isEmpty ? nil : over
        }
    }
}
