// Les outils de l'atelier : super-outils, compétences et rapports.
import HudKit
import SwiftUI

// ── super-outils et compétences ──

enum AtelierNames {
    private static let skills = [
        "parcours": "Parcours", "powerbi-pilote": "Rapport BI de A à Z", "agentic-adopte": "Mettre un projet au harnais",
        "agentic-agents": "Former une équipe d'agents", "agentic-clean": "Ménage d'un projet", "agentic-init": "Monter un atelier",
        "agentic-team": "Vue d'équipe", "caveman": "Réponses compressées", "project-init": "Remplir la mémoire d'un projet",
        "publish-docs": "Publier la documentation",
    ]

    static func skill(_ id: String) -> String {
        let bare = id.split(separator: ":").last.map(String.init) ?? id
        if let known = skills[bare] { return known }
        let words = bare.replacingOccurrences(of: "-", with: " ").replacingOccurrences(of: "_", with: " ")
        return words.prefix(1).uppercased() + words.dropFirst()
    }

    /// La commande seule : « harnais parcours », sans ses options ni son explication.
    static func command(_ raw: String) -> String {
        let head = raw.components(separatedBy: " · ").first ?? raw
        let words = head.split(whereSeparator: \.isWhitespace).map(String.init)
        guard let first = words.first else { return "" }
        if first.hasPrefix("/") || words.count < 2 { return first }
        let second = words[1]
        if let c = second.first, "-[|<".contains(c) || c.isUppercase { return first }
        return "\(first) \(second)"
    }
}

private enum AtelierCommandPage: Hashable { case repetitions, explorer, fleet }

struct AtelierCommandsView: View {
    @Environment(Store.self) private var store
    @State private var query = ""
    @State private var push: AtelierCommandPage?
    @State private var busy: String?
    @State private var result: AtelierResult?
    @State private var launching: AtelierSkill?

    /// Ceux qui mènent à un écran : des raccourcis.
    private static let pages: [String: (title: String, detail: String, symbol: String, page: AtelierCommandPage)] = [
        "pbi": ("Explorer un rapport", "Sans ouvrir l’éditeur", "doc.richtext", .explorer),
        "repetitions": ("Veilleur", "Les gestes répétés", "repeat", .repetitions),
        "maj": ("Mettre à jour", "Tout le parc", "square.grid.2x2", .fleet),
    ]

    private static let symbols = ["menage": "trash", "curateur": "tray.and.arrow.down", "ecart": "checkmark.circle", "parcours": "list.number"]

    var body: some View {
        AtelierHarnessPage { harness in
            let tools = harness.tools.filter { Atelier.matches(query, [$0.name, $0.summary, $0.command]) }
            let skills = harness.skills.filter { Atelier.matches(query, [AtelierNames.skill($0.id), $0.name, $0.description, $0.command]) }
            let shortcuts = ["pbi", "repetitions", "maj"].filter { id in tools.contains { $0.id == id } }
            let upkeep = tools.filter { Self.pages[$0.id] == nil }
            AtelierIntro("Lance une procédure guidée ou un diagnostic directement dans la session d'un agent.")
            AtelierSearch(prompt: "Chercher un outil", text: $query)
            if tools.isEmpty && skills.isEmpty { Text("Aucune commande ne correspond.").foregroundStyle(Color.muted) }
            if !shortcuts.isEmpty {
                AtelierHeading("Raccourcis")
                if let first = shortcuts.first { shortcut(first) }
                HStack(alignment: .top, spacing: 10) { ForEach(shortcuts.dropFirst(), id: \.self) { shortcut($0) } }
                    .fixedSize(horizontal: false, vertical: true)
            }
            if !upkeep.isEmpty {
                AtelierHeading("Entretien")
                AtelierGrid {
                    ForEach(upkeep) { tool in
                        CommandRow(symbol: Self.symbols[tool.id] ?? "wrench.and.screwdriver", name: tool.name, summary: tool.summary, command: AtelierNames.command(tool.command)) {
                            if tool.id == "menage" || tool.id == "curateur" {
                                Button(busy == tool.id ? "Analyse…" : "Diagnostic") { diagnose(tool.id) }.disabled(busy != nil)
                            }
                        }
                    }
                }
            }
            if !skills.isEmpty {
                AtelierHeading("Savoir-faire", "\(skills.count)")
                AtelierGrid {
                    ForEach(skills) { skill in
                        CommandRow(symbol: "sparkles", name: AtelierNames.skill(skill.id), summary: skill.description, command: AtelierNames.command(skill.command)) {
                            Button("Lancer") { launching = skill }
                        }
                    }
                }
            }
        }
        .atelierPage("Savoir-faire et outils", .guides)
        .navigationDestination(item: $push) { page in
            switch page {
            case .repetitions: AtelierRepetitionsView(autorun: true)
            case .explorer: AtelierExplorerView()
            case .fleet: AtelierFleetView()
            }
        }
        .sheet(item: $result) { AtelierResultSheet(result: $0) }
        .sheet(item: $launching) { AtelierLaunchSheet(command: $0.command, name: AtelierNames.skill($0.id)) }
    }

    @ViewBuilder
    private func shortcut(_ id: String) -> some View {
        if let info = Self.pages[id] {
            Button { push = info.page } label: {
                VStack(alignment: .leading, spacing: 14) {
                    HStack {
                        Image(systemName: info.symbol).font(.title2.weight(.light)).foregroundStyle(Color.ink).accessibilityHidden(true)
                        Spacer()
                        AtelierChevron()
                    }
                    VStack(alignment: .leading, spacing: 2) {
                        Text(info.title).font(.body.weight(.semibold))
                        Text(info.detail).font(.caption).foregroundStyle(Color.muted)
                    }
                }
            }
            .buttonStyle(AtelierCardStyle(fillHeight: true))
        }
    }

    private func diagnose(_ id: String) {
        guard let client = store.client else { return }
        busy = id
        Task {
            do {
                let run = try await client.atelierRun(id)
                result = AtelierResult(title: "Résultat · \(id) (à blanc)", run: run)
            } catch {
                store.notice = error.localizedDescription
            }
            busy = nil
        }
    }
}

/// Un outil : son nom, son geste, à quoi il sert. Le toucher déplie le tout, un appui long copie la commande.
private struct CommandRow<Action: View>: View {
    let symbol: String
    let name: String
    let summary: String
    let command: String
    @ViewBuilder let action: () -> Action
    @State private var open = false

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 12) {
                Button { open.toggle() } label: {
                    HStack(spacing: 12) {
                        AtelierIcon(symbol: symbol)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(name).font(.body.weight(.semibold))
                            if !summary.isEmpty { Text(summary).font(.caption).foregroundStyle(Color.muted).lineLimit(open ? nil : 2) }
                        }
                        .multilineTextAlignment(.leading)
                        Spacer(minLength: 0)
                    }
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                action()
                    .font(.subheadline.weight(.semibold))
                    .buttonStyle(.plain)
                    .foregroundStyle(Color.ink)
                    .padding(.horizontal, 14).frame(minHeight: 34)
                    .background(Color.raised, in: .capsule)
                    .fixedSize()
            }
            if open { Text(command).font(.caption.monospaced()).foregroundStyle(Color.muted).textSelection(.enabled) }
        }
        .atelierCard()
        .contextMenu { Button("Copier la commande") { UIPasteboard.general.string = command } }
    }
}

/// Envoyer la commande d'une compétence : sur le téléphone, on choisit la session.
struct AtelierLaunchSheet: View {
    let command: String
    let name: String
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var target: Session?
    @State private var problem: String?
    @State private var sending = false

    private var sessions: [Session] {
        let current = store.path.last
        return store.sessions
            .filter { $0.archived != true && $0.kind != "chat" }
            .sorted { a, b in
                if a.id == current { return true }
                if b.id == current { return false }
                return a.updatedAt > b.updatedAt
            }
    }

    var body: some View {
        CompactSheet(title: "Lancer « \(name) »", expandable: true, maxCompactHeight: 420) {
            VStack(alignment: .leading, spacing: 8) {
                if let problem {
                    Text(problem).font(.footnote).foregroundStyle(Color.bad).padding(.horizontal, 8)
                }
                if sessions.isEmpty {
                    Text("Aucune session ouverte : ouvre un agent d'abord.")
                        .font(.subheadline)
                        .foregroundStyle(Color.muted)
                        .padding(.vertical, 8)
                        .padding(.horizontal, 8)
                } else {
                    Text("Dans quelle session ?")
                        .font(.caption.weight(.medium))
                        .foregroundStyle(Color.muted)
                        .padding(.horizontal, 12)
                    VStack(spacing: 3) {
                        ForEach(sessions.prefix(30)) { session in
                            Button { target = session } label: {
                                HStack(spacing: 10) {
                                    Circle()
                                        .fill(session.working ? Color.ok : session.waits ? Color.amber : Color.muted.opacity(0.4))
                                        .frame(width: 7, height: 7)
                                    VStack(alignment: .leading, spacing: 1) {
                                        Text(store.label(session))
                                            .font(.system(size: 15, weight: .medium))
                                            .foregroundStyle(Color.ink)
                                            .lineLimit(1)
                                        if session.title != store.label(session) {
                                            Text(session.title)
                                                .font(.caption)
                                                .foregroundStyle(Color.muted)
                                                .lineLimit(1)
                                        }
                                    }
                                    Spacer(minLength: 8)
                                    AgentLogo(provider: session.provider, size: 13)
                                }
                                .padding(.vertical, 9)
                                .padding(.horizontal, 12)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .contentShape(.rect)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
            .disabled(sending)
        }
        .confirmationDialog("Envoyer « \(command) » ?", isPresented: Binding(get: { target != nil }, set: { if !$0 { target = nil } }), titleVisibility: .visible, presenting: target) { session in
            Button("Envoyer à \(store.label(session))") { send(session) }
            Button("Annuler", role: .cancel) {}
        }
    }

    private func send(_ session: Session) {
        sending = true
        Task {
            if await store.send(session.id, text: command, images: []) {
                dismiss()
                store.open(session.id)
            } else {
                problem = "Le Mac ne répond pas : rien n'est parti."
            }
            sending = false
        }
    }
}

/// Lire un rapport BI sans ouvrir l'éditeur.
struct AtelierExplorerView: View {
    @Environment(Store.self) private var store
    @State private var cwd = ""
    @State private var query = ""
    @State private var busy: String?
    @State private var run: AtelierRun?

    var body: some View {
        AtelierHarnessPage { harness in
            Text("Lit la structure d’un rapport sans ouvrir l’éditeur.").font(.subheadline).foregroundStyle(Color.muted)
            HStack(spacing: 12) {
                Image(systemName: "folder").font(.title3.weight(.light)).accessibilityHidden(true)
                Text("Dossier")
                Spacer()
                Picker("Dossier", selection: $cwd) {
                    Text("Racine atelier").tag("")
                    ForEach(harness.agents) { Text($0.name).tag($0.cwd) }
                }
                .tint(Color.muted)
            }
            .atelierCard(padding: 12)
            HStack(spacing: 10) {
                Button(busy == "pbi_carte" ? "Lecture…" : "Carte du rapport") { explore("pbi_carte") }.buttonStyle(PrimaryButton())
                Button("Connexion") { explore("pbi_connexion") }.buttonStyle(SecondaryButton())
            }
            .disabled(busy != nil)
            AtelierHeading("Où sert une mesure ?")
            AtelierSearch(prompt: "Total net", text: $query)
                .onSubmit { if !query.trimmingCharacters(in: .whitespaces).isEmpty { explore("pbi_cherche") } }
            if !query.trimmingCharacters(in: .whitespaces).isEmpty {
                Button(busy == "pbi_cherche" ? "Lecture…" : "Chercher") { explore("pbi_cherche") }
                    .buttonStyle(SecondaryButton())
                    .disabled(busy != nil)
            }
            if let run {
                HStack(spacing: 14) {
                    AtelierHeading("Résultat")
                    AtelierCopyButton(iconOnly: true, text: run.output).padding(.top, 14)
                    Button("Effacer") { self.run = nil }.font(.subheadline).padding(.top, 14)
                }
                AtelierOutput(run: run).atelierCard()
            }
        }
        .atelierPage("Explorateur de rapports", .guides)
    }

    private func explore(_ tool: String) {
        guard let client = store.client else { return }
        busy = tool
        let folder = cwd.isEmpty ? nil : cwd
        let search = tool == "pbi_cherche" ? query.trimmingCharacters(in: .whitespaces) : nil
        Task {
            do { run = try await client.atelierRun(tool, cwd: folder, query: search) } catch { store.notice = error.localizedDescription }
            busy = nil
        }
    }
}
