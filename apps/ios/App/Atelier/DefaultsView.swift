// Atelier : « Agents » — chaque agent, puis les réglages par défaut par moteur et par rôle.
import HudKit
import SwiftUI

private let engines = [("claude", "Claude"), ("antigravity", "Antigravity"), ("opencode", "OpenCode")]
private let roles = [("conseiller", "Conseillers"), ("executant", "Exécutants"), ("autre", "Autres")]
private let permissions = ["default": "Manual", "acceptEdits": "Accept edits", "plan": "Plan", "auto": "Auto", "dontAsk": "Don't ask", "bypassPermissions": "Bypass permissions"]

/// Une case de réglage. Les valeurs voyagent en texte : « null », « suit », « agent », un nombre, « oui », « non ».
private struct SettingCell: Identifiable {
    var id: String { title }
    var title: String
    var options: [(value: String, label: String)]
    var value: String
    /// Personnalisée : à l'encre en gras ; sinon grise.
    var set: Bool
    /// Rien à choisir : ce qui se dit à la place.
    var fixed: String?
    var patch: (Any) -> [String: Any]

    var label: String { fixed ?? options.first { $0.value == value }?.label ?? value }

    static func wire(_ tag: String) -> Any {
        switch tag {
        case "null": NSNull()
        case "oui": true
        case "non": false
        default: Int(tag) ?? tag
        }
    }
}

/// La valeur reçue, dans la même écriture.
private func tag(_ value: JSONValue?) -> String? {
    switch value {
    case nil: nil
    case .null?: "null"
    case .bool(let b)?: b ? "oui" : "non"
    case .number(let n)?: String(Int(n))
    case .string(let s)?: s
    default: nil
    }
}

private func tokens(_ v: String) -> String {
    guard let n = Int(v) else { return "Maximum" }
    return n >= 1_000_000 ? String(format: "%.1f M", Double(n) / 1_000_000).replacingOccurrences(of: ".0 M", with: " M") : "\(n / 1000) k"
}
private func idle(_ v: String) -> String {
    guard let n = Int(v) else { return "Jamais" }
    return n >= 60 && n % 60 == 0 ? "\(n / 60) h" : "\(n) min"
}
private func ceilings(_ current: String?) -> [(String, String)] { numbers(["null", "200000", "250000", "300000", "350000", "400000", "500000", "750000"], current, tokens) }
private func idles(_ current: String?) -> [(String, String)] { numbers(["null", "15", "30", "60", "120"], current, idle) }
private func numbers(_ steps: [String], _ current: String?, _ say: (String) -> String) -> [(String, String)] {
    var all = steps
    if let current, current != "suit", !all.contains(current) { all.append(current) }
    return all.map { ($0, say($0)) }
}
private let compaction = [("oui", "Au plafond"), ("non", "Jamais")]

private struct Catalogue {
    let state: JSONValue

    func models(_ engine: String) -> [(String, String)] {
        (state["catalogue"]?[engine]?["modeles"]?.array ?? []).compactMap { m in
            m["id"]?.string.flatMap { $0 == "default" ? nil : ($0, m["name"]?.string ?? $0) }
        }
    }
    func efforts(_ engine: String, model: String?) -> [(String, String)] {
        let all = state["catalogue"]?[engine]?["efforts"]
        let list: [JSONValue]
        if let model, let mine = all?[model]?.array { list = mine }
        else if case .object(let byModel)? = all { list = byModel.keys.sorted().flatMap { byModel[$0]?.array ?? [] } }
        else { list = [] }
        var seen: Set<String> = ["default"]
        return list.compactMap { c in c["id"]?.string.flatMap { seen.insert($0).inserted ? ($0, c["name"]?.string ?? $0) : nil } }
    }
    func authorizations(_ engine: String) -> [(String, String)] {
        (state["catalogue"]?[engine]?["autorisations"]?.array ?? []).compactMap(\.string).map { mode in
            // OpenCode n'en a que deux, sous ses propres mots.
            if engine == "opencode", let name = ["default": "Ask", "bypassPermissions": "Allow all"][mode] { return (mode, name) }
            return (mode, permissions[mode] ?? mode)
        }
    }
    func open(_ engine: String, _ field: String) -> Bool { state["catalogue"]?[engine]?["sousAgents"]?[field]?.bool ?? true }
    func modelName(_ engine: String, _ id: String) -> String { models(engine).first { $0.0 == id }?.1 ?? id }

    /// Ce qui est retenu mais plus annoncé se montre quand même.
    private func keeping(_ options: [(String, String)], _ value: String) -> [(String, String)] {
        options.contains { $0.0 == value } ? options : options + [(value, value)]
    }

    private func field(_ title: String, _ options: [(String, String)], _ value: String, set: Bool, fixed: String? = nil, patch: @escaping (Any) -> [String: Any]) -> SettingCell {
        SettingCell(title: title, options: keeping(options, value), value: value, set: set, fixed: fixed, patch: patch)
    }

    func engine(_ engine: String) -> [SettingCell] {
        let line = state["reglages"]?["moteurs"]?[engine]
        let seen = state["enService"]?[engine]
        let model = tag(line?["modele"]) ?? "null"
        let used = model == "null" ? seen?["modele"]?["id"]?.string : model
        let own = seen?["modele"]?["name"]?.string.map { "Celui du moteur (\($0))" } ?? "Celui du moteur"
        func make(_ title: String, _ key: String, _ options: [(String, String)], fixed: String? = nil) -> SettingCell {
            let value = tag(line?[key]) ?? "null"
            return field(title, options, value, set: value != "null", fixed: fixed) { ["moteurs": [engine: [key: $0]]] }
        }
        let auth = authorizations(engine)
        return [
            make("Modèle", "modele", [("null", own)] + models(engine)),
            make("Effort", "effort", [("null", "Celui du moteur")] + efforts(engine, model: used)),
            make("Sous-agents", "sousModele", [("null", "Celui du moteur"), ("agent", "Comme leur agent")] + models(engine), fixed: open(engine, "modele") ? nil : "Choisi par le service"),
            make("Leur effort", "sousEffort", [("null", "Celui du moteur"), ("agent", "Comme leur agent")] + efforts(engine, model: nil), fixed: open(engine, "effort") ? nil : "Choisi par le service"),
            make("Autorisations", "autorisations", [("null", "Celles du moteur")] + auth, fixed: auth.isEmpty ? "Réglées par le moteur" : nil),
        ]
    }

    func everyone() -> [SettingCell] {
        let line = state["reglages"]?["tous"]
        func make(_ title: String, _ key: String, _ options: [(String, String)]) -> SettingCell {
            field(title, options, tag(line?[key]) ?? "null", set: true) { ["tous": [key: $0]] }
        }
        return [
            make("Plafond de contexte", "plafond", ceilings(tag(line?["plafond"]))),
            make("Compactage", "autocompact", compaction),
            make("Mise en veille", "inactivite", idles(tag(line?["inactivite"]))),
        ]
    }

    func role(_ role: String, newEngine: String) -> [SettingCell] {
        let line = state["reglages"]?["roles"]?[role]
        func make(_ title: String, _ key: String, _ options: [(String, String)], follow: String) -> SettingCell {
            let value = tag(line?[key]) ?? "suit"
            return field(title, [("suit", follow)] + options, value, set: value != "suit") { ["roles": [role: [key: $0]]] }
        }
        // Le moteur des nouveaux agents d'abord, puis ceux que ce rôle a réglés.
        let models = engines.filter { $0.0 == newEngine || line?["modeles"]?[$0.0] != nil || !self.models($0.0).isEmpty }
            .sorted { ($0.0 == newEngine ? 0 : 1) < ($1.0 == newEngine ? 0 : 1) }
            .map { engine, name in
                let value = line?["modeles"]?[engine]?.string ?? "suit"
                return field("Modèle \(name)", [("suit", "Suit le moteur")] + self.models(engine), value, set: value != "suit") { ["roles": [role: ["modeles": [engine: $0]]]] }
            }
        return models + [
            make("Effort", "effort", efforts(newEngine, model: nil), follow: "Suit le moteur"),
            make("Plafond de contexte", "plafond", ceilings(tag(line?["plafond"])), follow: "Par défaut"),
            make("Compactage", "autocompact", compaction, follow: "Par défaut"),
            make("Mise en veille", "inactivite", idles(tag(line?["inactivite"])), follow: "Par défaut"),
        ]
    }

    /// Un agent : ce qu'il a de réglé à part, sinon ce qu'il suit et qui s'applique.
    func agent(_ a: JSONValue) -> [SettingCell] {
        let key = a["cle"]?.string ?? "", engine = a["service"]?.string ?? "claude"
        let own = state["reglages"]?["agents"]?[key]
        func follow(_ applied: String?) -> String {
            guard let applied, !applied.isEmpty else { return "Suit le rôle" }
            return "Suit le rôle (\(applied))"
        }
        func make(_ title: String, _ name: String, _ value: String?, _ options: [(String, String)], _ applied: String?, fixed: String? = nil) -> SettingCell {
            field(title, [("suit", follow(value == nil ? applied : nil))] + options, value ?? "suit", set: value != nil, fixed: fixed) { ["agents": [key: [name: $0]]] }
        }
        func applied(_ k: String) -> String? { tag(a[k]?["valeur"]) }
        let model = a["modele"]?["valeur"]?["id"]?.string
        let detected = a["classeDetectee"]?.string
        let classes = [("conseiller", "Conseiller"), ("executant", "Exécutant"), ("autre", "Autre")]
        let ownModel = own?["modeles"]?[engine]?.string
        return [
            make("Rôle", "classe", own?["classe"]?.string, classes, classes.first { $0.0 == detected }?.1),
            field("Modèle", [("suit", follow(ownModel == nil ? model.map { modelName(engine, $0) } : nil))] + models(engine), ownModel ?? "suit", set: ownModel != nil) { ["agents": [key: ["modeles": [engine: $0]]]] },
            make("Effort", "effort", tag(own?["effort"]), efforts(engine, model: model), a["effort"]?["valeur"]?.string),
            make("Plafond de contexte", "plafond", tag(own?["plafond"]), ceilings(tag(own?["plafond"])), applied("plafond").map(tokens)),
            make("Compactage", "autocompact", tag(own?["autocompact"]), compaction, applied("autocompact").map { $0 == "oui" ? "au plafond" : "jamais" }),
            make("Mise en veille", "inactivite", tag(own?["inactivite"]), idles(tag(own?["inactivite"])), applied("inactivite").map(idle)),
            { let v = own?["sousModeles"]?[engine]?.string
              return field("Sous-agents", [("suit", "Suit le moteur"), ("agent", "Comme l'agent")] + models(engine), v ?? "suit", set: v != nil, fixed: open(engine, "modele") ? nil : "Choisi par le service") { ["agents": [key: ["sousModeles": [engine: $0]]]] } }(),
            make("Leur effort", "sousEffort", tag(own?["sousEffort"]), [("agent", "Comme l'agent")] + efforts(engine, model: nil), nil, fixed: open(engine, "effort") ? nil : "Choisi par le service"),
        ]
    }

    /// « Suit le rôle » partout : ce qu'il faut envoyer pour l'y ramener.
    func reset(_ a: JSONValue) -> [String: Any] {
        let key = a["cle"]?.string ?? "", engine = a["service"]?.string ?? "claude"
        return ["agents": [key: ["modeles": [engine: "suit"], "effort": "suit", "plafond": "suit", "autocompact": "suit", "inactivite": "suit", "sousModeles": [engine: "suit"], "sousEffort": "suit"]]]
    }
}

@MainActor @Observable private final class DefaultsModel {
    var state: JSONValue?
    var failure: String?
    var busy = false
    /// Ce qui vient de se faire, et de quoi le défaire.
    var done: String?
    var undo: JSONValue?

    func load(_ client: HudClient?) async {
        guard let client else { return }
        do { state = try await client.defaults() }
        catch { if !Task.isCancelled { failure = sessionSay(error) } }
    }

    func change(_ client: HudClient?, _ patch: [String: Any]) async {
        guard let client, !busy, let body = try? JSONSerialization.data(withJSONObject: patch) else { return }
        busy = true
        defer { busy = false }
        do {
            let next = try await client.changeDefaults(body)
            state = next
            undo = next["annulation"]
            done = undo == nil ? nil : "Réglage changé."
        } catch { failure = sessionSay(error) }
    }

    func several(_ client: HudClient?, _ agents: [String], _ changes: [String: Any]) async -> Bool {
        guard let client, !busy, let body = try? JSONSerialization.data(withJSONObject: ["agents": agents, "changements": changes]) else { return false }
        busy = true
        defer { busy = false }
        do {
            let result = try await client.changeSeveral(body)
            if let next = result["etat"] { state = next }
            undo = result["annulation"]
            let skipped = result["ignores"]?.array.compactMap { $0["raison"]?.string } ?? []
            done = ([Labels.pluriel(agents.count, "agent changé", "agents changés") + "."] + Set(skipped).sorted()).joined(separator: " ")
            return true
        } catch {
            failure = sessionSay(error)
            return false
        }
    }

    func cancel(_ client: HudClient?) async {
        guard let undo, let patch = undo.plain as? [String: Any] else { return }
        await change(client, patch)
        self.undo = nil
        done = nil
    }
}

private struct ValueMenu: View {
    let field: SettingCell
    let model: DefaultsModel
    @Environment(Store.self) private var store

    var body: some View {
        if let fixed = field.fixed {
            Text(fixed).foregroundStyle(Color.muted).lineLimit(1)
        } else {
            Menu {
                ForEach(field.options, id: \.value) { option in
                    Button {
                        Task { await model.change(store.client, field.patch(SettingCell.wire(option.value))) }
                    } label: {
                        if option.value == field.value { Label(option.label, systemImage: "checkmark") } else { Text(option.label) }
                    }
                }
            } label: {
                Text(field.label).fontWeight(field.set ? .semibold : .regular).foregroundStyle(field.set ? Color.ink : Color.muted).lineLimit(1)
            }
            .disabled(model.busy)
            .accessibilityLabel("\(field.title) : \(field.label)")
        }
    }
}

private struct SettingRows: View {
    let fields: [SettingCell]
    let model: DefaultsModel

    var body: some View {
        ForEach(fields) { field in
            HStack {
                Text(field.title).font(.subheadline)
                Spacer(minLength: 12)
                ValueMenu(field: field, model: model).font(.subheadline)
            }
            .frame(minHeight: 34)
        }
    }
}

/// Sur iPad, tout se lit d'un coup : une ligne par moteur ou par rôle, les cases encadrées quand elles sont réglées.
private struct SettingTable: View {
    let rows: [(name: String, fields: [SettingCell])]
    let model: DefaultsModel

    var body: some View {
        Grid(alignment: .leading, horizontalSpacing: 8, verticalSpacing: 8) {
            GridRow {
                Color.clear.gridCellUnsizedAxes([.horizontal, .vertical])
                ForEach(rows.first?.fields ?? []) { Text($0.title).font(.caption).foregroundStyle(Color.muted).lineLimit(1) }
            }
            ForEach(rows, id: \.name) { row in
                GridRow {
                    Text(row.name).font(.subheadline.weight(.medium)).lineLimit(1)
                    ForEach(row.fields) { field in
                        ValueMenu(field: field, model: model).font(.footnote)
                            .padding(.horizontal, 8).frame(maxWidth: .infinity, minHeight: 34, alignment: .leading)
                            .background(field.set && field.fixed == nil ? Color.raised : .clear, in: .rect(cornerRadius: 9))
                    }
                }
            }
        }
        .padding(12)
        .background(Color.card, in: .rect(cornerRadius: 16))
    }
}

struct AtelierDefaultsView: View {
    @Environment(Store.self) private var store
    @State private var model = DefaultsModel()
    @State private var tab = 0
    @State private var open: Set<String> = []
    @State private var prefs: AgentPreferences?
    @State private var width: CGFloat = 0
    /// « Changer plusieurs agents » : les cochés, et ce qu'on change ; une case vide ne change pas.
    @State private var selecting = false
    @State private var chosen: Set<String> = []
    @State private var lot: [String: String] = [:]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Picker("Vue", selection: $tab) {
                    Text("Tes agents").tag(0)
                    Text("Réglages par défaut").tag(1)
                }
                .pickerStyle(.segmented)
                if let state = model.state {
                    if tab == 0 { agents(state) } else { defaults(state) }
                } else {
                    Text(model.failure ?? "Lecture des réglages…").foregroundStyle(Color.muted)
                }
            }
            .padding(16)
            .frame(maxWidth: 980)
            .frame(maxWidth: .infinity)
        }
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
        .background(Color.ground)
        .safeAreaInset(edge: .bottom, spacing: 0) { bottom }
        .ground()
        .navigationTitle("Agents")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .refreshable { await load() }
        .sessionAlert($model.failure)
    }

    private func load() async {
        await model.load(store.client)
        if let client = store.client { prefs = (try? await client.agentPreferences()) ?? prefs }
    }

    @ViewBuilder private func agents(_ state: JSONValue) -> some View {
        let list = state["agents"]?.array ?? []
        if list.isEmpty { Text("Aucun agent pour l'instant.").foregroundStyle(Color.muted) }
        if list.count > 1 {
            HStack {
                Button(selecting ? "Terminer" : "Changer plusieurs agents") {
                    selecting.toggle()
                    chosen = []
                    lot = [:]
                }
                Spacer()
                if selecting { Button(chosen.count == list.count ? "Aucun" : "Tous") { chosen = chosen.count == list.count ? [] : Set(list.compactMap { $0["cle"]?.string }) } }
            }
            .font(.subheadline.weight(.medium)).foregroundStyle(Color.accentText).buttonStyle(.plain).frame(minHeight: 30)
        }
        ForEach(Array(list.enumerated()), id: \.offset) { _, a in
            let engine = a["service"]?.string ?? "claude"
            let key = a["cle"]?.string ?? ""
            let row = HStack(spacing: 10) {
                    if selecting { Image(systemName: chosen.contains(key) ? "checkmark.circle.fill" : "circle").foregroundStyle(chosen.contains(key) ? Color.amber : Color.muted) }
                    AgentLogo(provider: engine, size: 14)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(a["nom"]?.string ?? "").foregroundStyle(Color.ink).lineLimit(1)
                        let id = a["modele"]?["valeur"]?["id"]?.string
                        Text([id.map { Catalogue(state: state).modelName(engine, $0) }, a["effort"]?["valeur"]?.string].compactMap(\.self).joined(separator: " · "))
                            .font(.caption).foregroundStyle(Color.muted).lineLimit(1)
                    }
                    Spacer(minLength: 4)
                    if a["aPart"]?.bool == true { apart }
                    if !selecting { AtelierChevron() }
                }
                .padding(14).background(Color.card, in: .rect(cornerRadius: 16)).contentShape(.rect)
            if selecting {
                Button { if chosen.remove(key) == nil { chosen.insert(key) } } label: { row }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(chosen.contains(key) ? .isSelected : [])
            } else {
                NavigationLink { AgentDefaultsView(key: key, model: model) } label: { row }.buttonStyle(.plain)
            }
        }
    }

    /// La barre du changement groupé, ou ce qui vient de se faire avec « Annuler ».
    @ViewBuilder private var bottom: some View {
        if selecting, tab == 0, !chosen.isEmpty, let state = model.state {
            batch(state)
        } else if let done = model.done {
            HStack(spacing: 12) {
                Text(done).font(.footnote).foregroundStyle(Color.ink).frame(maxWidth: .infinity, alignment: .leading)
                if model.undo != nil { Button("Annuler") { Task { await model.cancel(store.client) } }.font(.footnote.weight(.semibold)).foregroundStyle(Color.accentText).disabled(model.busy) }
                Button { model.done = nil; model.undo = nil } label: { Image(systemName: "xmark").font(.caption).foregroundStyle(Color.muted).frame(width: 28, height: 28) }.accessibilityLabel("Fermer le message")
            }
            .buttonStyle(.plain)
            .padding(12).background(Color.raised, in: .rect(cornerRadius: 14))
            .padding(.horizontal, 16).padding(.bottom, 8)
        }
    }

    private func batch(_ state: JSONValue) -> some View {
        let catalogue = Catalogue(state: state)
        var engines: [String] = []
        if case .object(let all)? = state["catalogue"] { engines = all.keys.sorted() }
        let models = engines.flatMap { e in catalogue.models(e).map { ("\(e)|\($0.0)", engines.count > 1 ? "\($0.1) · \(providerName(e))" : $0.1) } }
        var seen: Set<String> = []
        let efforts = engines.flatMap { catalogue.efforts($0, model: nil) }.filter { seen.insert($0.0).inserted }
        let rows: [(String, String, [(String, String)])] = [
            ("modele", "Modèle", [("suit", "Suit le rôle")] + models),
            ("effort", "Effort", [("suit", "Suit le rôle")] + efforts),
            ("sousModele", "Sous-agents", [("suit", "Suit le moteur"), ("agent", "Comme l'agent")] + models),
            ("sousEffort", "Leur effort", [("suit", "Suit le rôle"), ("agent", "Comme l'agent")] + efforts),
        ]
        return VStack(spacing: 6) {
            ForEach(rows, id: \.0) { key, title, options in
                HStack {
                    Text(title).font(.subheadline)
                    Spacer()
                    Menu {
                        Button("Ne pas changer") { lot[key] = nil }
                        ForEach(options, id: \.0) { value, label in Button(label) { lot[key] = value } }
                    } label: {
                        Text(options.first { $0.0 == lot[key] }?.1 ?? "Ne pas changer").font(.subheadline).foregroundStyle(lot[key] == nil ? Color.muted : Color.ink)
                    }
                    .accessibilityLabel("\(title) pour les agents choisis")
                }
                .frame(minHeight: 30)
            }
            Button("Appliquer à \(Labels.pluriel(chosen.count, "agent", "agents"))") {
                var changes: [String: Any] = [:]
                for (key, value) in lot {
                    let parts = value.split(separator: "|", maxSplits: 1).map(String.init)
                    changes[key] = parts.count == 2 ? ["service": parts[0], "id": parts[1]] : value
                }
                Task {
                    if await model.several(store.client, Array(chosen), changes) {
                        selecting = false
                        chosen = []
                        lot = [:]
                    }
                }
            }
            .buttonStyle(SecondaryButton()).disabled(lot.isEmpty || model.busy).padding(.top, 4)
        }
        .padding(14).background(Color.raised, in: .rect(cornerRadius: 18))
        .frame(maxWidth: 760)
        .padding(.horizontal, 12).padding(.bottom, 8)
    }

    private var apart: some View {
        Text("À part").font(.caption2.weight(.semibold)).foregroundStyle(Color.accentText)
            .padding(.horizontal, 7).padding(.vertical, 3).background(Color.amber.opacity(0.15), in: .capsule)
    }

    @ViewBuilder private func defaults(_ state: JSONValue) -> some View {
        let catalogue = Catalogue(state: state)
        let new = state["reglages"]?["nouveaux"]?.string
        let wide = width >= 700
        HStack {
            Text("Moteurs").font(.headline)
            Spacer()
            ValueMenu(field: SettingCell(title: "Nouveaux", options: [("null", "Nouveaux : moteur de la saisie")] + engines.map { ($0.0, "Nouveaux : \($0.1)") },
                                   value: new ?? "null", set: false, patch: { ["nouveaux": $0] }), model: model).font(.footnote)
        }
        // Un moteur jamais vu n'a rien à montrer.
        let seen = engines.filter { !catalogue.models($0.0).isEmpty || $0.0 == "claude" }
        if wide {
            SettingTable(rows: seen.map { ($0.1, catalogue.engine($0.0)) }, model: model)
        } else {
            ForEach(seen, id: \.0) { id, name in
                let fields = catalogue.engine(id)
                fold(id, name, fields.prefix(2).filter { $0.set }.map(\.label).joined(separator: " · "), logo: id) { SettingRows(fields: fields, model: model) }
            }
        }
        Text("Rôles").font(.headline).padding(.top, 6)
        fold("tous", "Tous les rôles", catalogue.everyone().first.map { "Plafond \($0.label)" } ?? "") { SettingRows(fields: catalogue.everyone(), model: model) }
        if wide {
            // Un modèle par rôle : celui du moteur des nouveaux agents.
            SettingTable(rows: roles.map { id, name in
                let fields = catalogue.role(id, newEngine: new ?? "claude")
                return (name, Array(fields.prefix(1)) + Array(fields.suffix(4)))
            }, model: model)
        } else {
            ForEach(roles, id: \.0) { id, name in
                let fields = catalogue.role(id, newEngine: new ?? "claude")
                let count = fields.count { $0.set }
                fold(id, name, count == 0 ? "Suit les moteurs" : Labels.pluriel(count, "case réglée", "cases réglées")) { SettingRows(fields: fields, model: model) }
            }
        }
        let kept = Int(state["conversationsGardees"]?.number ?? 0)
        if kept > 0 {
            HStack(spacing: 12) {
                Text(Labels.pluriel(kept, "conversation à part", "conversations à part")).font(.subheadline)
                Spacer(minLength: 4)
                Button("Les faire suivre") {
                    Task {
                        do { try await store.client?.followDefaults() } catch { model.failure = sessionSay(error) }
                        await model.load(store.client)
                    }
                }
                .buttonStyle(.bordered).tint(Color.muted)
            }
            .padding(14).background(Color.card, in: .rect(cornerRadius: 16))
        }
        common
    }

    private var common: some View {
        VStack(alignment: .leading, spacing: 14) {
            if let current = prefs {
                HStack {
                    Text("Style de réponse")
                    Spacer()
                    Picker("Style de réponse", selection: Binding(get: { current.outputStyle }, set: { v in save { $0.outputStyle = v } })) {
                        ForEach([("default", "Par défaut"), ("concise", "Concis"), ("explanatory", "Explicatif"), ("learning", "Apprentissage"), ("proactive", "Proactif")], id: \.0) { Text($0.1).tag($0.0) }
                    }
                    .labelsHidden().tint(Color.ink)
                }
                Toggle("Sous-agents en parallèle", isOn: Binding(get: { current.dynamicWorkflows }, set: { v in save { $0.dynamicWorkflows = v } })).tint(Color.amber)
            }
            NavigationLink { AtelierInstructionsView() } label: { link("Règles communes") }
            NavigationLink { AgentsSettings() } label: { link("Autres réglages") }
        }
        .font(.subheadline)
        .padding(14).background(Color.card, in: .rect(cornerRadius: 16))
        .padding(.top, 6)
    }

    private func link(_ title: String) -> some View {
        HStack { Text(title).foregroundStyle(Color.ink); Spacer(); AtelierChevron() }.contentShape(.rect)
    }

    private func save(_ change: (inout AgentPreferences) -> Void) {
        guard let client = store.client, let before = prefs else { return }
        var next = before
        change(&next)
        prefs = next
        let wanted = next
        Task {
            do { prefs = try await client.saveAgentPreferences(wanted) }
            catch { (prefs, model.failure) = (before, sessionSay(error)) }
        }
    }

    private func fold(_ id: String, _ title: String, _ summary: String, logo: String? = nil, @ViewBuilder content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Button {
                withAnimation(.snappy) { if open.remove(id) == nil { open.insert(id) } }
            } label: {
                HStack(spacing: 8) {
                    if let logo { AgentLogo(provider: logo, size: 14) }
                    Text(title).font(.subheadline.weight(.medium)).foregroundStyle(Color.ink)
                    Spacer(minLength: 8)
                    Text(summary).font(.caption).foregroundStyle(Color.muted).lineLimit(1)
                    Image(systemName: open.contains(id) ? "chevron.up" : "chevron.down").font(.caption2).foregroundStyle(Color.muted)
                }
                .frame(minHeight: 30).contentShape(.rect)
            }
            .buttonStyle(.plain)
            if open.contains(id) { content() }
        }
        .padding(14).background(Color.card, in: .rect(cornerRadius: 16))
    }
}

/// « Réglages de l'agent… », depuis sa conversation.
struct AgentSettingsSheet: View {
    let path: String
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var model = DefaultsModel()

    var body: some View {
        NavigationStack {
            Group {
                if let state = model.state {
                    if let key = owner(state) {
                        AgentDefaultsView(key: key, model: model)
                    } else {
                        Text("Ce dossier n'a pas d'agent à régler.").foregroundStyle(Color.muted).frame(maxWidth: .infinity, maxHeight: .infinity).ground()
                    }
                } else {
                    Text(model.failure ?? "Lecture des réglages…").foregroundStyle(Color.muted).frame(maxWidth: .infinity, maxHeight: .infinity).ground()
                }
            }
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Fermer") { dismiss() } } }
        }
        .presentationBackground(Color.ground)
        .task { await model.load(store.client) }
        .sessionAlert($model.failure)
    }

    /// L'agent du dossier, ou du plus proche dossier au-dessus : une conversation peut tourner dans un sous-dossier.
    private func owner(_ state: JSONValue) -> String? {
        func clean(_ p: String) -> String { (p.hasPrefix("/private/") ? String(p.dropFirst(8)) : p).lowercased() + "/" }
        let here = clean(path)
        let found = (state["agents"]?.array ?? []).filter { a in a["chemin"]?.string.map { here.hasPrefix(clean($0)) } ?? false }
        return found.max { ($0["chemin"]?.string?.count ?? 0) < ($1["chemin"]?.string?.count ?? 0) }?["cle"]?.string
    }
}

/// Un agent réglé à part : seules les cases qui s'écartent portent « À part ».
private struct AgentDefaultsView: View {
    let key: String
    let model: DefaultsModel
    @Environment(Store.self) private var store

    var body: some View {
        ScrollView {
            if let state = model.state, let agent = state["agents"]?.array.first(where: { $0["cle"]?.string == key }) {
                let catalogue = Catalogue(state: state)
                let fields = catalogue.agent(agent)
                VStack(alignment: .leading, spacing: 4) {
                    Text("Comment il travaille").font(.headline)
                    if agent["attendRedemarrage"]?.bool == true { Text("Un réglage attend son redémarrage.").font(.footnote).foregroundStyle(Color.accentText) }
                    VStack(spacing: 4) {
                        ForEach(fields) { field in
                            HStack(spacing: 8) {
                                Text(field.title).font(.subheadline)
                                if field.set, field.fixed == nil {
                                    Text("À part").font(.caption2.weight(.semibold)).foregroundStyle(Color.accentText)
                                        .padding(.horizontal, 6).padding(.vertical, 2).background(Color.amber.opacity(0.15), in: .capsule)
                                }
                                Spacer(minLength: 8)
                                ValueMenu(field: field, model: model).font(.subheadline)
                            }
                            .frame(minHeight: 38)
                        }
                    }
                    .padding(14).background(Color.card, in: .rect(cornerRadius: 16))
                    if fields.contains(where: \.set) {
                        Button("Revenir aux réglages du rôle") { Task { await model.change(store.client, catalogue.reset(agent)) } }
                            .buttonStyle(SecondaryButton()).padding(.top, 12).disabled(model.busy)
                    }
                }
                .padding(16)
                .frame(maxWidth: 760)
                .frame(maxWidth: .infinity)
            }
        }
        .background(Color.ground)
        .ground()
        .navigationTitle(model.state?["agents"]?.array.first { $0["cle"]?.string == key }?["nom"]?.string ?? "Agent")
        .navigationBarTitleDisplayMode(.inline)
    }
}
