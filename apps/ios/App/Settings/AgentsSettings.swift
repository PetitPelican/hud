// Agents et défauts : la nouvelle session, le style des réponses, le développement local, les moteurs.
import HudKit
import SwiftUI

private let styles: [(id: String, name: String, hint: String)] = [
    ("default", "Par défaut", "Style naturel de l'agent"),
    ("concise", "Concis", "Court, direct, faits d'abord"),
    ("explanatory", "Explicatif", "Explique le pourquoi et les choix"),
    ("learning", "Apprentissage", "Guide pas à pas pour comprendre"),
    ("proactive", "Proactif", "Anticipe les risques et la suite"),
]

private let views: [(id: String, name: String)] = [("normal", "Normale"), ("focus", "Focus"), ("reasoning", "Raisonnement"), ("detailed", "Détaillée")]

struct AgentsSettings: View {
    @Environment(Store.self) private var store
    @AppStorage("dossier") private var folder = ""
    @AppStorage("agentParDefaut") private var agent = "claude"
    @AppStorage("copieIsolee") private var isolate = false
    @Kept("agents.info") private var info: ServiceInfo?
    @Kept("agents.prefs") private var prefs: AgentPreferences?
    @State private var error: String?
    @State private var failure: String?
    @State private var saving = false
    @State private var prefix = ""
    @State private var confirmation: SettingsConfirmation?
    @FocusState private var editingPrefix: Bool

    var body: some View {
        SettingsList(title: "Agents et défauts", intro: "Les nouvelles sessions partent avec \(providerName(agent)).") {
            newSession
            if let prefs {
                behaviour(prefs)
                local(prefs)
            } else {
                Section(caption: "Réponses") {
                    if let error { SettingsRetry(message: error) { Task { await load() } } }
                    else { SettingsWaiting(text: "Lecture des préférences…") }
                }
            }
            if let missing = info?.providers?.filter({ !$0.available }), !missing.isEmpty {
                Section(caption: "Moteurs indisponibles") {
                    ForEach(missing) { engine in LabeledContent(engine.name, value: engine.reason ?? "Indisponible") }
                }
            }
        }
        .task { await load() }
        .onChange(of: editingPrefix) { _, editing in if !editing { savePrefix() } }
        .onDisappear { savePrefix() }
        .settingsFailure($failure)
        .settingsConfirm($confirmation)
    }

    /// Comme la nouvelle session : les projets de HUD, puis les dossiers déjà ouverts.
    private var folders: [(path: String, name: String)] {
        var out = store.projects.map { (path: $0.path, name: $0.name) }
        for s in store.sessions where s.kind != "chat" {
            let path = s.worktree?.origin ?? s.cwd
            if !path.isEmpty, !out.contains(where: { $0.path == path }) { out.append((path: path, name: store.label(s))) }
        }
        return out
    }

    private var newSession: some View {
        Section(caption: "Nouvelle session") {
            if let engines = info?.providers, !engines.isEmpty {
                Picker("Agent", selection: $agent) {
                    ForEach(engines) { e in Text(e.available ? e.name : "\(e.name) (indisponible)").tag(e.id) }
                }
            }
            if folders.isEmpty {
                LabeledContent("Dossier", value: "Aucun dossier")
            } else {
                Picker("Dossier", selection: Binding(
                    get: { folders.contains { $0.path == folder } ? folder : folders[0].path },
                    set: { folder = $0 }
                )) {
                    ForEach(folders, id: \.path) { Text($0.name).tag($0.path) }
                }
                .pickerStyle(.navigationLink)
            }
            Toggle("Copie isolée", isOn: $isolate).tint(Color.amber)
            if prefs != nil {
                HStack {
                    Text("Préfixe de branche")
                    TextField("hud/", text: $prefix)
                        .multilineTextAlignment(.trailing)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .focused($editingPrefix)
                        .submitLabel(.done)
                        .onChange(of: prefix) { _, typed in if typed.count > 32 { prefix = String(typed.prefix(32)) } }
                }
            }
        }
    }

    private func toggle(_ name: String, _ key: WritableKeyPath<AgentPreferences, Bool>, _ current: AgentPreferences) -> some View {
        Toggle(name, isOn: Binding(get: { current[keyPath: key] }, set: { on in save { $0[keyPath: key] = on } }))
            .tint(Color.amber)
            .disabled(saving)
    }

    @ViewBuilder private func behaviour(_ prefs: AgentPreferences) -> some View {
        Section(caption: "Réponses") {
            Picker("Style", selection: Binding(get: { prefs.outputStyle }, set: { v in save { $0.outputStyle = v } })) {
                ForEach(styles, id: \.id) { Text($0.name).tag($0.id) }
            }
            .disabled(saving)
            Picker("Vue du fil", selection: Binding(get: { prefs.transcriptView }, set: { v in save { $0.transcriptView = v } })) {
                ForEach(views, id: \.id) { Text($0.name).tag($0.id) }
            }
            .disabled(saving)
            toggle("Suggestions", \.promptSuggestions, prefs)
            toggle("Résumé de fin de tâche", \.turnSummary, prefs)
            toggle("Sous-agents en parallèle", \.dynamicWorkflows, prefs)
        }
    }

    @ViewBuilder private func local(_ prefs: AgentPreferences) -> some View {
        Section(caption: "Sessions") {
            toggle("Statut dans la liste", \.statusBadges, prefs)
            toggle("Ouvrir les fichiers modifiés", \.autoOpenFiles, prefs)
            Picker("Archiver les inactives", selection: Binding(get: { prefs.autoArchiveDays ?? 0 }, set: { days in archive(after: days) })) {
                Text("Jamais").tag(0)
                ForEach(choices(prefs.autoArchiveDays), id: \.self) { Text("Après \($0) jours").tag($0) }
            }
            .disabled(saving)
        }
        Section {
            SettingsToggle(name: "Sans autorisations", hint: "Ignore toutes les vérifications. Risqué.", isOn: Binding(
                get: { prefs.allowBypassMode },
                set: { on in
                    if on {
                        confirmation = SettingsConfirmation(title: "Autoriser le contournement ?", message: "Dans ce mode, un agent agit sur la machine sans rien te demander.", button: "Autoriser") { save { $0.allowBypassMode = true } }
                    } else {
                        save { $0.allowBypassMode = false }
                    }
                }
            ))
            .disabled(saving)
        }
    }

    /// Les durées proposées, plus celle en place si elle vient d'ailleurs.
    private func choices(_ current: Int?) -> [Int] {
        let base = [7, 14, 30, 60]
        guard let current, !base.contains(current) else { return base }
        return (base + [current]).sorted()
    }

    private func archive(after days: Int) {
        if days == 0 { return save { $0.autoArchiveDays = nil } }
        confirmation = SettingsConfirmation(title: "Archiver après \(days) jours ?", message: "Les sessions au repos, non épinglées, inactives depuis plus de \(days) jours seront archivées tout de suite, puis au fil du temps.", button: "Archiver", destructive: false) {
            save { $0.autoArchiveDays = days }
        }
    }

    private func load() async {
        guard let client = store.client else { return }
        info = (try? await client.serviceInfo()) ?? info
        do {
            let fresh = try await client.agentPreferences()
            prefs = fresh
            prefix = fresh.branchPrefix
            error = nil
        } catch {
            if !Task.isCancelled { self.error = settingsErrorText(error) }
        }
    }

    private func savePrefix() {
        guard let prefs else { return }
        let typed = prefix.trimmingCharacters(in: .whitespaces)
        let wanted = typed.isEmpty ? "hud/" : typed
        prefix = wanted
        if wanted != prefs.branchPrefix { save { $0.branchPrefix = wanted } }
    }

    /// Le choix s'affiche tout de suite ; refusé, il revient à ce qu'il était.
    private func save(_ change: (inout AgentPreferences) -> Void) {
        guard let client = store.client, let before = prefs else { return }
        var next = before
        change(&next)
        let wanted = next
        prefs = wanted
        saving = true
        Task {
            failure = await settingsAttempt { prefs = try await client.saveAgentPreferences(wanted) }
            if failure != nil {
                prefs = before
                prefix = before.branchPrefix
            }
            saving = false
        }
    }
}
