// Passer un agent d'un moteur à l'autre (Claude, Antigravity, OpenCode) : d'un bouton en haut de sa conversation, ou à
// plusieurs depuis l'Atelier, qui dit aussi qui est sur quel abonnement.
import HudKit
import SwiftUI

/// Ce que la bascule va faire, dit avant de le faire.
func swapEffect(_ sessions: [Session]) -> String {
    let outside = sessions.count { $0.outside == true }
    let tasks = sessions.reduce(0) { $0 + ($1.tasks?.count ?? 0) }
    var parts: [String] = []
    if outside > 0 {
        let closed = outside > 1 ? "\(outside) agents ouverts dans l’app Claude y seront fermés : HUD les mènera" : "Il sera fermé dans l’app Claude : HUD le mènera"
        parts.append("\(closed) ensuite, même de retour sur Claude.")
    }
    if tasks > 0 {
        parts.append(tasks > 1 ? "\(tasks) tâches en fond seront coupées par la bascule." : "La tâche en fond sera coupée par la bascule.")
    }
    parts.append("La conversation reste, son contexte récent est repris au prochain message.")
    return parts.joined(separator: " ")
}

/// Le bouton en haut de la conversation : ouvre la feuille compacte de bascule (Famille 4).
struct SwapButton: View {
    let sessionId: String
    @Environment(Store.self) private var store
    @State private var asking = false
    @State private var moving = false

    var body: some View {
        if let session = store.session(sessionId), session.kind != "chat" {
            let targets = Engines.others(than: session.provider, ready: store.engines)
            Button(targets.count == 1 ? "Passer sur \(providerName(targets[0]))" : "Changer de moteur", systemImage: "arrow.left.arrow.right") { asking = true }
                .fontWeight(.light)
                .foregroundStyle(Color.ink)
                .disabled(moving)
                .sheet(isPresented: $asking) {
                    SwapSheet(session: session, targets: targets, moving: moving) { target, force in
                        Task {
                            moving = true
                            await store.switchAgent(sessionId, to: target, force: force)
                            moving = false
                            asking = false
                        }
                    }
                }
        }
    }
}

/// Famille 4 : Bascule Claude ↔ Antigravity en feuille compacte (~245 pt).
struct SwapSheet: View {
    let session: Session
    let targets: [String]
    let moving: Bool
    let confirm: (String, Bool) -> Void
    @State private var picked: String?
    private var target: String { picked ?? targets[0] }
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme

    private var activeTasks: Int {
        (session.tasks ?? []).filter { $0.kind != "serve" }.count
    }

    var body: some View {
        CompactSheet(
            title: "Passer sur \(providerName(target))",
            horizontalPadding: 16,
            leading: { AgentLogo(provider: target, size: 16) }
        ) {
            VStack(alignment: .leading, spacing: 14) {
                if targets.count > 1 {
                    Picker("Moteur", selection: Binding(get: { target }, set: { picked = $0 })) {
                        ForEach(targets, id: \.self) { Text(providerName($0)).tag($0) }
                    }
                    .pickerStyle(.segmented)
                    .disabled(moving)
                }
                Text(summaryText)
                    .font(.subheadline)
                    .foregroundStyle(Color.muted)
                    .fixedSize(horizontal: false, vertical: true)

                if activeTasks > 0 {
                    HStack(alignment: .top, spacing: 8) {
                        Image(systemName: "exclamationmark.triangle.fill")
                            .font(.footnote)
                            .foregroundStyle(Color.bad)
                            .padding(.top, 2)
                        Text(activeTasks > 1
                             ? "\(activeTasks) tâches de fond actives seront coupées par la bascule."
                             : "1 tâche de fond active sera coupée par la bascule.")
                            .font(.footnote.weight(.medium))
                            .foregroundStyle(Color.bad)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .padding(.vertical, 10)
                    .padding(.horizontal, 12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(compactDangerSurface(scheme), in: .rect(cornerRadius: 12))
                }

                HStack(spacing: 8) {
                    Button("Annuler") { dismiss() }
                        .buttonStyle(CompactActionButton(kind: .secondary, height: 40))
                        .disabled(moving)
                    Button(activeTasks > 0 ? "Couper et basculer" : "Passer sur \(providerName(target))") {
                        confirm(target, activeTasks > 0)
                    }
                    .lineLimit(1)
                    .minimumScaleFactor(0.82)
                    .buttonStyle(CompactActionButton(kind: activeTasks > 0 ? .destructive : .primary, height: 40))
                    .accessibilityIdentifier("swap-confirm")
                    .disabled(moving)
                }
            }
        }
    }

    private var summaryText: String {
        if session.outside == true {
            return "L'agent sera fermé dans l'app Claude : HUD le mènera ensuite. La conversation reste intacte."
        }
        return "La conversation reste intacte ; son contexte récent est repris au prochain message sur \(providerName(target))."
    }
}

/// Les agents rangés par section ; on coche par agent ou par section entière, et ils changent de moteur l'un après l'autre.
struct SubscriptionsView: View {
    @Environment(Store.self) private var store
    @State private var picked: Set<String> = []
    @State private var filter: String?
    @State private var target: String?
    @State private var tuning = false
    @State private var progress: String?
    @State private var failures: [String] = []

    private var agents: [Session] {
        store.sessions.filter { $0.archived != true && $0.kind != "chat" }.sorted { $0.title.localizedStandardCompare($1.title) == .orderedAscending }
    }

    private func subKey(_ s: Session) -> String {
        [providerName(s.provider), s.account].compactMap(\.self).joined(separator: " · ")
    }

    private var totals: [(key: String, provider: String, count: Int)] {
        Dictionary(grouping: agents, by: subKey)
            .map { (key: $0.key, provider: $0.value.first?.provider ?? "claude", count: $0.value.count) }
            .sorted { $0.key.localizedStandardCompare($1.key) == .orderedAscending }
    }

    private var visible: [Session] {
        guard let filter else { return agents }
        return agents.filter { subKey($0) == filter }
    }

    private var sections: [(id: String, name: String, list: [Session])] {
        var out: [(id: String, name: String, list: [Session])] = []
        let byId = Dictionary(uniqueKeysWithValues: store.sections.map { ($0.id, $0) })
        let ordered = store.sections.sorted { $0.position < $1.position }
        for sec in ordered {
            let list = visible.filter { $0.sectionId == sec.id }
            if !list.isEmpty { out.append((id: "sec:\(sec.id)", name: sec.name, list: list)) }
        }
        let loose = visible.filter { $0.sectionId == nil || byId[$0.sectionId!] == nil }
        let folders = Dictionary(grouping: loose) {
            let g = Listing.place($0.worktree?.origin ?? $0.cwd, projects: store.projects).group
            return g.isEmpty ? "Autres" : g
        }
        for (name, list) in folders.sorted(by: { $0.key.localizedStandardCompare($1.key) == .orderedAscending }) {
            out.append((id: "dir:\(name)", name: name, list: list))
        }
        return out
    }

    var body: some View {
        VStack(spacing: 0) {
            filterBar
            List {
                ForEach(sections, id: \.id) { sec in
                    Section {
                        ForEach(sec.list) { row($0) }
                    } header: {
                        sectionHeader(sec.name, list: sec.list)
                    }
                    .listRowBackground(Color.card)
                }
                if !failures.isEmpty {
                    Section("Pas basculés") {
                        ForEach(failures, id: \.self) { Text($0).font(.footnote).foregroundStyle(Color.bad) }
                    }
                    .listRowBackground(Color.card)
                }
            }
            .listStyle(.insetGrouped)
            .scrollContentBackground(.hidden)
        }
        .atelierPage("Moteurs, modèles et effort", .agents)
        .safeAreaInset(edge: .bottom, spacing: 0) { bar }
        .sheet(isPresented: $tuning) {
            BulkTuneSheet(sessions: agents.filter { picked.contains($0.id) }) {
                picked.removeAll()
            }
        }
        .confirmationDialog("Passer \(concerned.count > 1 ? "\(concerned.count) agents" : "« \(concerned.first?.title ?? "") »") sur \(providerName(target ?? "")) ?",
                            isPresented: Binding(get: { target != nil }, set: { if !$0 { target = nil } }), titleVisibility: .visible, presenting: target) { to in
            let hasTasks = concerned.contains { !($0.tasks ?? []).isEmpty }
            Button(hasTasks ? "Couper les tâches et passer sur \(providerName(to))" : "Passer sur \(providerName(to))", role: hasTasks ? .destructive : nil) { Task { await move(to) } }
            Button("Annuler", role: .cancel) {}
        } message: { _ in
            Text(swapEffect(concerned))
        }
    }

    private var filterBar: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                filterPill(title: "Tous", count: agents.count, provider: nil, active: filter == nil) { filter = nil }
                ForEach(totals, id: \.key) { item in
                    filterPill(title: item.key, count: item.count, provider: item.provider, active: filter == item.key) {
                        filter = filter == item.key ? nil : item.key
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
        }
        .background(Color.ground)
    }

    private func filterPill(title: String, count: Int, provider: String?, active: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 6) {
                if let provider { AgentLogo(provider: provider, size: 11) }
                Text(title).font(.footnote.weight(active ? .semibold : .regular))
                Text("\(count)").font(.caption.weight(.semibold)).monospacedDigit()
                    .foregroundStyle(active ? Color.ground.opacity(0.8) : Color.muted)
            }
            .foregroundStyle(active ? Color.ground : Color.ink)
            .padding(.horizontal, 12).padding(.vertical, 7)
            .background(active ? Color.ink : Color.card, in: .capsule)
        }
        .buttonStyle(.plain)
    }

    private func sectionHeader(_ name: String, list: [Session]) -> some View {
        let selected = list.count { picked.contains($0.id) }
        let all = selected == list.count && !list.isEmpty
        let some = selected > 0 && !all
        return Button {
            let ids = list.map(\.id)
            if all { picked.subtract(ids) } else { picked.formUnion(ids) }
        } label: {
            HStack(spacing: 8) {
                Image(systemName: all ? "checkmark.circle.fill" : some ? "minus.circle.fill" : "circle")
                    .font(.subheadline)
                    .foregroundStyle(all || some ? Color.amber : Color.muted)
                Text(name).font(.footnote.weight(.semibold)).foregroundStyle(Color.ink)
                Text(selected > 0 ? "\(selected)/\(list.count)" : "\(list.count)")
                    .font(.caption).monospacedDigit().foregroundStyle(Color.muted)
                Spacer()
                Text(all ? "Aucun" : "Tout").font(.caption.weight(.medium)).foregroundStyle(Color.muted)
            }
            .textCase(nil)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(all ? "Décocher \(name)" : "Cocher \(name)")
    }

    private var concerned: [Session] { agents.filter { picked.contains($0.id) && $0.provider != target } }

    private func modelAndEffort(_ session: Session) -> String {
        var parts: [String] = []
        if let models = session.models, !models.isEmpty {
            let name = Labels.model(models, current: session.model)
            if !name.isEmpty { parts.append(name) }
        } else if let m = session.model, !m.isEmpty {
            parts.append(m)
        }
        if let opt = session.options?.first(where: Labels.isEffort),
           let choice = opt.choices.first(where: { $0.id == opt.value }) {
            parts.append(Labels.choice(choice))
        }
        let state = session.working ? "au travail" : session.waits ? "attend ta réponse" : session.outside == true ? "dans l’app Claude" : "au repos"
        if parts.isEmpty { return state }
        return parts.joined(separator: " · ") + (session.working || session.waits ? " · \(state)" : "")
    }

    private func row(_ session: Session) -> some View {
        let on = picked.contains(session.id)
        let detail = modelAndEffort(session)
        let badge = session.account ?? providerName(session.provider)
        return Button {
            if on { picked.remove(session.id) } else { picked.insert(session.id) }
        } label: {
            HStack(spacing: 12) {
                Image(systemName: on ? "checkmark.circle.fill" : "circle")
                    .font(.title3)
                    .foregroundStyle(on ? Color.amber : Color.muted.opacity(0.5))
                VStack(alignment: .leading, spacing: 2) {
                    Text(session.title).foregroundStyle(Color.ink).lineLimit(1)
                    Text(detail).font(.caption).foregroundStyle(Color.muted).lineLimit(1)
                }
                Spacer(minLength: 8)
                HStack(spacing: 5) {
                    AgentLogo(provider: session.provider, size: 11)
                    Text(badge).font(.caption2.weight(.medium)).foregroundStyle(Color.muted).lineLimit(1)
                }
                .padding(.horizontal, 8).padding(.vertical, 4)
                .background(Color.raised, in: .capsule)
            }
            .padding(.vertical, 2)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(session.title), \(detail), \(subKey(session))")
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    private var bar: some View {
        VStack(spacing: 10) {
            Divider()
            HStack {
                Text(progress ?? (picked.isEmpty ? "Coche les agents à modifier." : "\(picked.count) coché\(picked.count > 1 ? "s" : "")"))
                    .font(.footnote).foregroundStyle(Color.muted)
                Spacer()
                if !picked.isEmpty && progress == nil {
                    Button("Tout décocher") { picked.removeAll() }
                        .font(.footnote.weight(.medium))
                        .foregroundStyle(Color.accentText)
                }
            }
            .padding(.horizontal, 16)
            Button {
                tuning = true
            } label: {
                let canTune = progress == nil && !picked.isEmpty
                HStack(spacing: 6) {
                    Image(systemName: "slider.horizontal.3").font(.subheadline.weight(.medium))
                    Text(picked.isEmpty ? "Modèle et effort" : "Modèle et effort (\(picked.count))")
                        .font(.subheadline.weight(.semibold))
                }
                .foregroundStyle(canTune ? Color.ink : Color.muted.opacity(0.45))
                .frame(maxWidth: .infinity)
                .frame(height: 40)
                .background(Color.raised, in: .capsule)
            }
            .buttonStyle(.plain)
            .disabled(progress != nil || picked.isEmpty)
            .padding(.horizontal, 16)
            HStack(spacing: 10) {
                ForEach(Engines.offered(store.engines), id: \.self) { to in
                    let count = agents.count { picked.contains($0.id) && $0.provider != to }
                    let enabled = progress == nil && count > 0
                    Button {
                        target = to
                    } label: {
                        HStack(spacing: 6) {
                            AgentLogo(provider: to, size: 12).opacity(enabled ? 1 : 0.35)
                            Text("Sur \(providerName(to))")
                                .font(.subheadline.weight(.semibold))
                                .lineLimit(1).minimumScaleFactor(0.7)
                            if count > 0 {
                                Text("(\(count))")
                                    .font(.caption.weight(.semibold)).monospacedDigit()
                                    .opacity(0.75)
                            }
                        }
                        .foregroundStyle(enabled ? Color.ground : Color.muted.opacity(0.45))
                        .frame(maxWidth: .infinity)
                        .frame(height: 44)
                        .background(enabled ? Color.ink : Color.raised, in: .capsule)
                    }
                    .buttonStyle(.plain)
                    .disabled(!enabled)
                    .accessibilityLabel("Sur \(providerName(to))")
                }
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 10)
        }
        .background(Color.ground)
    }

    /// L'un après l'autre : chaque bascule ferme un terminal et démarre un agent.
    private func move(_ to: String) async {
        guard let client = store.client else { return }
        let todo = agents.filter { picked.contains($0.id) && $0.provider != to }
        var failed: [String] = []
        var kept: Set<String> = []
        failures = []
        for (i, session) in todo.enumerated() {
            progress = "\(i + 1) sur \(todo.count) : \(session.title)…"
            do { try await client.sessionSwitch(session.id, provider: to, force: !(session.tasks ?? []).isEmpty) }
            catch {
                failed.append("\(session.title) : \(error.localizedDescription)")
                kept.insert(session.id)
            }
        }
        progress = nil
        failures = failed
        picked = kept
    }
}

/// Feuille compacte pour changer le modèle et/ou le niveau d'effort de plusieurs agents d'un coup.
private struct BulkTuneSheet: View {
    let sessions: [Session]
    let onDone: () -> Void
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var chosenModel: String?
    @State private var chosenEffort: String?

    private var providers: Set<String> { Set(sessions.map(\.provider)) }

    private var commonModels: [Named] {
        guard providers.count == 1 else { return [] }
        var seen = Set<String>()
        var out: [Named] = []
        for s in sessions {
            for m in s.models ?? [] where seen.insert(m.id).inserted {
                out.append(m)
            }
        }
        return out
    }

    private var commonEfforts: [Named] {
        var seen = Set<String>()
        var out: [Named] = []
        for s in sessions {
            if let opt = s.options?.first(where: Labels.isEffort) {
                for c in opt.choices where seen.insert(c.id).inserted {
                    out.append(c)
                }
            }
        }
        return out
    }

    var body: some View {
        CompactSheet(title: "Modèle et effort") {
            VStack(alignment: .leading, spacing: 14) {
                Text("\(sessions.count) agent\(sessions.count > 1 ? "s" : "") sélectionné\(sessions.count > 1 ? "s" : "").")
                    .font(.subheadline).foregroundStyle(Color.muted)
                modelsBlock
                effortBlock
                Button("Appliquer à \(sessions.count) agent\(sessions.count > 1 ? "s" : "")") {
                    apply()
                }
                .buttonStyle(CompactActionButton(kind: .primary))
                .disabled(chosenModel == nil && chosenEffort == nil)
            }
        }
    }

    @ViewBuilder private var modelsBlock: some View {
        if !commonModels.isEmpty {
            VStack(alignment: .leading, spacing: 6) {
                Text("Modèle").font(.footnote.weight(.medium)).foregroundStyle(Color.muted)
                VStack(spacing: 4) {
                    ForEach(commonModels) { model in
                        CompactCheckLine(
                            name: Labels.choice(model),
                            hint: nil,
                            checked: chosenModel == model.id
                        ) {
                            chosenModel = chosenModel == model.id ? nil : model.id
                        }
                    }
                }
            }
        } else if providers.count > 1 {
            Text("Sélectionne des agents d'un même moteur (Claude ou Antigravity) pour changer leur modèle ; l'effort reste modifiable pour tous.")
                .font(.caption).foregroundStyle(Color.muted)
        }
    }

    @ViewBuilder private var effortBlock: some View {
        if !commonEfforts.isEmpty {
            VStack(alignment: .leading, spacing: 6) {
                Text("Effort de réflexion").font(.footnote.weight(.medium)).foregroundStyle(Color.muted)
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(commonEfforts) { choice in
                            let on = chosenEffort == choice.id
                            Button {
                                chosenEffort = on ? nil : choice.id
                            } label: {
                                Text(Labels.choice(choice))
                                    .font(.footnote.weight(on ? .semibold : .regular))
                                    .foregroundStyle(on ? Color.ground : Color.ink)
                                    .padding(.horizontal, 12).frame(height: 34)
                                    .background(on ? Color.ink : Color.raised, in: .capsule)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
        }
    }

    private func apply() {
        for s in sessions {
            if let m = chosenModel, s.models?.contains(where: { $0.id == m }) == true {
                store.setModel(s.id, m)
            }
            if let e = chosenEffort,
               let opt = s.options?.first(where: Labels.isEffort),
               opt.choices.contains(where: { $0.id == e }) {
                store.setOption(s.id, opt.id, e)
            }
        }
        onDone()
        dismiss()
    }
}
