// Les gardes et scripts, et les consignes CLAUDE.md.
import HudKit
import SwiftUI

struct AtelierHooksView: View {
    @State private var source = "all"
    @State private var query = ""

    /// Les quatre moments d'un tour portent un numéro ; les autres suivent sans.
    private static let events: [(id: String, short: String, title: String)] = [
        ("SessionStart", "Démarrage", "Au démarrage"),
        ("UserPromptSubmit", "Message", "À chaque message"),
        ("PreToolUse", "Action", "Avant une action"),
        ("Stop", "Fin de tour", "À la fin du tour"),
        ("PostToolUse", "Après", "Après chaque action"),
        ("PermissionDenied", "Refus", "Sur refus automatique"),
        ("Notification", "Alerte", "Notifications et blocages"),
        ("Script local", "Local", "Scripts locaux des projets"),
    ]

    static func moment(_ event: String) -> String {
        switch event {
        case "PreToolUse": "Avant"
        case "PostToolUse": "Après"
        default: events.first { $0.id == event }?.short ?? event
        }
    }

    var body: some View {
        ScrollViewReader { proxy in
            AtelierHarnessPage { harness in
                let shown = harness.hooks.filter { h in
                    (source == "all" || h.source == source) && Atelier.matches(query, [h.name, h.summary, h.event, h.matcher ?? "", h.scope, h.command])
                }
                AtelierIntro("Les contrôles automatiques qui préviennent ou bloquent une erreur avant qu'elle ne passe.")
                if !shown.isEmpty { timeline(shown, proxy) }
                if shown.isEmpty { Text("Aucun hook ou script pour ce filtre.").foregroundStyle(Color.muted) }
                ForEach(Array(Self.events.enumerated()), id: \.element.id) { i, event in
                    section(event.id, event.title, i < 4 ? i + 1 : nil, shown.filter { $0.event == event.id })
                }
                // Un évènement que cette version de l'app ne nomme pas encore se montre quand même.
                section("autres", "Autres", nil, shown.filter { h in !Self.events.contains { $0.id == h.event } })
            }
        }
        .atelierPage("Gardes", .guides)
        .searchable(text: $query, prompt: "Filtrer")
        .searchToolbarBehavior(.minimize)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu("Source", systemImage: "line.3.horizontal.decrease") {
                    Picker("Source", selection: $source) {
                        ForEach(Self.sources, id: \.id) { Text($0.name).tag($0.id) }
                    }
                }
                .fontWeight(.light)
            }
        }
    }

    private static let sources: [(id: String, name: String)] = [("all", "Tous"), ("harnais", "Harnais"), ("project", "Scripts locaux"), ("user", "Global PC")]

    private func timeline(_ hooks: [AtelierHook], _ proxy: ScrollViewProxy) -> some View {
        let blocking = hooks.filter { $0.kind == "block" }.count
        return VStack(alignment: .leading, spacing: 12) {
            Text("Quand elles passent").font(.caption).foregroundStyle(Color.muted)
            HStack(spacing: 6) {
                ForEach(Self.events.prefix(4), id: \.id) { event in
                    let count = hooks.filter { $0.event == event.id }.count
                    let marked = event.id == "PreToolUse"
                    Button { withAnimation { proxy.scrollTo(event.id, anchor: .top) } } label: {
                        VStack(spacing: 6) {
                            Text("\(count)").font(.body.weight(.semibold)).monospacedDigit()
                                .foregroundStyle(marked ? Color.accentText : Color.ink)
                                .frame(width: 44, height: 44)
                                .background(marked ? Color.amber.opacity(0.14) : Color.raised, in: .circle)
                            Text(event.short).font(.caption).lineLimit(1).minimumScaleFactor(0.8)
                        }
                        .frame(maxWidth: .infinity)
                        .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("\(event.short), \(count)")
                }
            }
            if blocking > 0 {
                Text("\(blocking) peu\(blocking > 1 ? "vent" : "t") bloquer une action.").font(.caption).foregroundStyle(Color.accentText)
            }
        }
        .atelierCard()
    }

    @ViewBuilder
    private func section(_ id: String, _ title: String, _ number: Int?, _ hooks: [AtelierHook]) -> some View {
        if !hooks.isEmpty {
            AtelierHeading(title, "\(hooks.count)", number: number).id(id)
            AtelierGrid {
                ForEach(hooks) { hook in
                    NavigationLink { HookPage(hook: hook) } label: {
                        HStack(spacing: 12) {
                            AtelierIcon(symbol: hook.kind == "block" ? "hand.raised" : "text.bubble", tint: hook.kind == "block" ? .accentText : nil)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(hook.name).font(.body.weight(.semibold)).lineLimit(1)
                                if !hook.summary.isEmpty { Text(hook.summary).font(.caption).foregroundStyle(Color.muted).lineLimit(2).multilineTextAlignment(.leading) }
                            }
                            Spacer(minLength: 6)
                            if hook.kind == "block" { AtelierTag(text: "Bloque", color: .amber) }
                            AtelierChevron()
                        }
                    }
                    .buttonStyle(AtelierCardStyle())
                }
            }
        }
    }
}

/// Une garde : ce qu'elle fait, sur quoi, et son script.
private struct HookPage: View {
    let hook: AtelierHook

    private var effect: String {
        switch hook.kind {
        case "block": "Bloque"
        case "inject": "Contexte"
        case "audit": "Journal"
        case "notify": "Alerte"
        default: hook.kind
        }
    }

    private var engines: String { hook.engines == "both" ? "Claude, Antigravity" : hook.engines == "antigravity" ? "Antigravity" : "Claude" }

    var body: some View {
        AtelierScroll {
            VStack(spacing: 8) {
                AtelierIcon(symbol: hook.kind == "block" ? "hand.raised" : "text.bubble", tint: hook.kind == "block" ? .accentText : nil, size: 72)
                Text(hook.name).font(.title2.weight(.bold))
                if !hook.summary.isEmpty { Text(hook.summary).font(.subheadline).foregroundStyle(Color.muted) }
            }
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 12)
            HStack(alignment: .top, spacing: 10) {
                fact("Effet", effect, color: hook.kind == "block" ? Color.accentText : Color.ink)
                fact("Quand", AtelierHooksView.moment(hook.event))
                fact("Agents", engines)
            }
            .fixedSize(horizontal: false, vertical: true)
            AtelierHeading("Sur quoi")
            VStack(alignment: .leading, spacing: 6) {
                Text([hook.matcher ?? "", hook.command].first { !$0.isEmpty } ?? "Tout").font(.footnote.monospaced()).textSelection(.enabled)
                if hook.source != "harnais" { Text(hook.scope).font(.caption).foregroundStyle(Color.muted) }
            }
            .atelierCard()
            if let script = hook.script {
                NavigationLink { AtelierReader(title: "\(hook.name) (\(hook.scope))", path: script) } label: {
                    Label("Lire le script", systemImage: "doc.text")
                }
                .buttonStyle(SecondaryButton())
                .padding(.top, 6)
            }
        }
        .atelierPage(hook.name, .guides)
    }

    private func fact(_ label: String, _ value: String, color: Color = Color.ink) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(label).font(.caption).foregroundStyle(Color.muted)
            Text(value).font(.subheadline.weight(.semibold)).foregroundStyle(color)
        }
        .frame(maxHeight: .infinity, alignment: .top)
        .atelierCard(padding: 12)
    }
}

struct AtelierInstructionsView: View {
    @State private var query = ""

    var body: some View {
        AtelierHarnessPage { harness in
            let docs = harness.instructions.filter { Atelier.matches(query, [$0.label, $0.appliesTo, $0.path, $0.summary, $0.headings.joined(separator: " ")]) }
            let global = docs.filter(\.isGlobal)
            let projects = docs.filter { $0.level == "project" }
            let children = docs.filter { $0.level == "agent" }
            let names = Set(projects.map { $0.label.lowercased() })
            let orphans = children.filter { !names.contains($0.parentProject?.lowercased() ?? "") }

            AtelierIntro("Les instructions lues automatiquement au démarrage d'un agent, du plus général au plus précis.")
            AtelierSearch(prompt: "Chercher une règle", text: $query)
            AtelierHeading("Pour tous les agents", "lues en premier")
            if global.isEmpty { Text("Aucun fichier générique trouvé.").font(.footnote).foregroundStyle(Color.muted) }
            AtelierGrid {
                ForEach(global) { doc in
                    link(doc) { head(doc, "doc.text") }.buttonStyle(AtelierCardStyle())
                }
            }
            if !projects.isEmpty || !orphans.isEmpty {
                AtelierHeading("Puis par projet", "et par agent")
                AtelierGrid {
                    ForEach(projects) { project in
                        folder(project, children.filter { $0.parentProject?.lowercased() == project.label.lowercased() })
                    }
                    ForEach(orphans) { doc in
                        link(doc) { head(doc, "folder") }.buttonStyle(AtelierCardStyle())
                    }
                }
            }
        }
        .atelierPage("Consignes", .guides)
    }

    private func link<Content: View>(_ doc: AtelierInstruction, @ViewBuilder label: () -> Content) -> some View {
        NavigationLink {
            AtelierReader(title: "CLAUDE.md · \(doc.label)", path: doc.path, meta: "\(doc.lines) lignes · ~\(Atelier.tokens(doc.estimatedTokens)) jetons")
        } label: {
            label()
        }
    }

    private func head(_ doc: AtelierInstruction, _ symbol: String) -> some View {
        AtelierFileRow(name: doc.label, summary: "\(doc.lines) lignes, \(Atelier.tokens(doc.estimatedTokens)) jetons", symbol: symbol, tint: Color.live)
    }

    /// Un projet et, rangés dessous, les agents qui en héritent.
    private func folder(_ project: AtelierInstruction, _ own: [AtelierInstruction]) -> some View {
        VStack(spacing: 10) {
            link(project) { head(project, "folder").contentShape(.rect) }.buttonStyle(.plain)
            if !own.isEmpty {
                VStack(spacing: 8) {
                    ForEach(own) { child in
                        let prefix = "\(project.label) · "
                        link(child) {
                            HStack(spacing: 8) {
                                Text(child.label.hasPrefix(prefix) ? String(child.label.dropFirst(prefix.count)) : child.label).font(.body.weight(.semibold))
                                Spacer()
                                Text("\(child.lines) l.").font(.caption).foregroundStyle(Color.muted)
                                AtelierChevron()
                            }
                        }
                        .buttonStyle(AtelierCardStyle(fill: Color.raised, padding: 12))
                    }
                }
                .padding(.leading, 18)
            }
        }
        .atelierCard()
    }
}
