// Agents & Mémoire : les consignes, les faits, le travail en cours et les documents de chaque agent.
import HudKit
import SwiftUI

struct AtelierAgentsView: View {
    @State private var query = ""
    @State private var filter = "all"

    var body: some View {
        AtelierHarnessPage { harness in
            let all = harness.agents.filter(\.hasClaudeMd)
            let shown = all.filter { agent in
                Self.keeps(filter, agent) && Atelier.matches(query, [agent.name, agent.cwd, agent.profileName ?? "", Atelier.team(agent.cwd) ?? ""])
            }
            let teams = Dictionary(grouping: shown.filter { Atelier.team($0.cwd) != nil }) { Atelier.team($0.cwd) ?? "" }
            let solos = shown.filter { Atelier.team($0.cwd) == nil }.sorted { a, b in
                a.hasMemory != b.hasMemory ? a.hasMemory : a.name.localizedStandardCompare(b.name) == .orderedAscending
            }
            let global = harness.instructions.filter(\.isGlobal)

            AtelierIntro("Ouvre un agent pour lire sa mémoire, son chantier en cours ou démarrer une session.")
            AtelierSearch(prompt: "Chercher un agent ou un projet", text: $query)
            AtelierChips(
                items: [("all", "Tous"), ("memory", "Mémoire"), ("conseiller", "Conseillers"), ("executant", "Exécutants")].map { kind in
                    AtelierChip(id: kind.0, label: "\(kind.1) \(all.filter { Self.keeps(kind.0, $0) }.count)")
                },
                selected: { $0 == filter },
                pick: { filter = $0 }
            )

            if !global.isEmpty && query.isEmpty && filter == "all" {
                AtelierHeading("Consignes communes")
                AtelierGrid {
                    ForEach(global) { doc in
                        NavigationLink {
                            AtelierReader(title: doc.fileName, path: doc.path, meta: "\(doc.lines) lignes · \(Atelier.fileSize(doc.sizeBytes))")
                        } label: {
                            AtelierFileRow(name: doc.label, summary: doc.appliesTo.isEmpty ? doc.summary : doc.appliesTo, trailing: "\(doc.lines) l.")
                        }
                        .buttonStyle(AtelierCardStyle())
                    }
                }
            }

            if shown.isEmpty {
                Text(all.isEmpty ? "Aucun agent ici pour l'instant." : "Aucun agent ne correspond.").foregroundStyle(Color.muted).padding(.top, 14)
            }
            ForEach(teams.keys.sorted { $0.localizedStandardCompare($1) == .orderedAscending }, id: \.self) { team in
                let members = (teams[team] ?? []).sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
                AtelierHeading(team, "Équipe de \(members.count)")
                AtelierGrid(minimum: 260) { ForEach(members) { row($0) } }
            }
            if !solos.isEmpty {
                AtelierHeading(teams.isEmpty ? "Agents" : "Agents autonomes", "\(solos.count)")
                AtelierGrid(minimum: 260) { ForEach(solos) { row($0) } }
            }
        }
        .atelierPage("Agents et mémoire", .agents)
    }

    private static func keeps(_ filter: String, _ agent: AtelierAgent) -> Bool {
        switch filter {
        case "memory": agent.hasMemory
        case "conseiller": agent.profileClass == "conseiller"
        case "executant": agent.profileClass == "executant"
        default: true
        }
    }

    private static func cleanTitle(_ name: String, team: String?) -> String {
        guard let team, !team.isEmpty else { return name }
        var s = name
        let prefix = "\(team) · "
        if s.hasPrefix(prefix) { s = String(s.dropFirst(prefix.count)) }
        if s.hasPrefix("\(team) ") { s = String(s.dropFirst(team.count + 1)) }
        return s.isEmpty ? name : s
    }

    private static func cleanDoing(_ raw: String) -> String {
        var s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        for token in ["!haut", "!moyen", "!bas", "@user"] {
            s = s.replacingOccurrences(of: token, with: "")
        }
        s = s.replacingOccurrences(of: "**", with: "")
        s = s.replacingOccurrences(of: "`", with: "")
        while s.contains("  ") { s = s.replacingOccurrences(of: "  ", with: " ") }
        return s.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func row(_ agent: AtelierAgent) -> some View {
        let parcours = agent.parcours.flatMap { $0.total > 0 ? $0 : nil }
        let rawDoing = parcours.map { $0.finished ? "Parcours fini" : $0.current ?? $0.title } ?? (agent.hasMemory ? "Aucun chantier en cours" : "Sans mémoire")
        let doing = Self.cleanDoing(rawDoing)
        let display = Self.cleanTitle(agent.name, team: Atelier.team(agent.cwd))
        return NavigationLink {
            AtelierAgentView(cwd: agent.cwd, name: agent.name)
        } label: {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(display).font(.body.weight(.semibold)).lineLimit(1)
                    Text(doing.isEmpty ? "Aucun chantier en cours" : doing).font(.caption).foregroundStyle(Color.muted).lineLimit(1)
                }
                Spacer(minLength: 6)
                if let parcours { AtelierRing(parcours: parcours) }
                AtelierChevron()
            }
        }
        .buttonStyle(AtelierCardStyle())
    }
}

struct AtelierAgentView: View {
    let cwd: String
    let name: String
    @Environment(AtelierModel.self) private var model
    @Environment(Store.self) private var store
    @State private var memory: AtelierMemory?
    @State private var error: String?
    @State private var opening = false
    @State private var result: AtelierResult?

    private var agent: AtelierAgent? { model.overview?.agents.first { $0.cwd == cwd } }

    var body: some View {
        AtelierScroll {
            header
            Button { open() } label: { Label(opening ? "Ouverture…" : "Ouvrir une session", systemImage: "bubble") }
                .buttonStyle(PrimaryButton())
                .disabled(opening || store.unreachable)
                .padding(.top, 4)
            if let agent, let harness = model.overview {
                HStack(alignment: .top, spacing: 10) {
                    NavigationLink { AtelierToolsView(cwd: cwd) } label: {
                        action("slider.horizontal.3", "Alléger les outils", "\(Atelier.tokens(Atelier.cost(agent, harness))) jetons par message")
                    }
                    .buttonStyle(AtelierCardStyle(fillHeight: true))
                    if agent.parcours != nil {
                        Button { tidy() } label: { action("list.bullet.clipboard", "Ranger la liste", "Essai à blanc") }
                            .buttonStyle(AtelierCardStyle(fillHeight: true))
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                if let parcours = agent.parcours, parcours.total > 0 {
                    AtelierHeading("Chantier en cours", "\(parcours.done) sur \(parcours.total)")
                    VStack(alignment: .leading, spacing: 12) {
                        AtelierSteps(done: parcours.done, total: parcours.total, color: parcours.finished ? Color.ok : .amber)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(parcours.finished ? "Parcours fini" : parcours.current ?? parcours.title).font(.body.weight(.semibold))
                            Text("Parcours « \(parcours.title) »").font(.caption).foregroundStyle(Color.muted)
                        }
                    }
                    .atelierCard()
                }
            }
            if let memory {
                group(memory, "identity", "Ses consignes", nil, "Aucune consigne locale.")
                group(memory, "fact", "Mémoire durable", "vraie pour le projet", "Rien de durable pour l'instant.")
                group(memory, "mind", "Mémoire de travail", "propre à \(name)", "Aucun état de travail.")
                group(memory, "docs", "Autres documents", nil, nil)
            } else {
                AtelierWaiting(text: "Lecture de la mémoire…", error: error) { await load() }
            }
        }
        .refreshable { await load() }
        .atelierPage(name, .agents)
        .sheet(item: $result) { AtelierResultSheet(result: $0) }
        .task { if memory == nil { await load() } }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(name).font(.title2.weight(.bold)).lineLimit(1)
            if let agent {
                let parts = [
                    Atelier.team(cwd),
                    agent.classLabel,
                    agent.hasMemory ? "mémoire active" : "sans mémoire",
                    agent.upToDate == true ? "harnais à jour" : (agent.upToDate == false ? "harnais à mettre à jour" : nil),
                ].compactMap { $0 }
                Text(parts.joined(separator: " · ")).font(.subheadline).foregroundStyle(Color.muted)
            }
        }
        .padding(.top, 4)
    }

    private func action(_ symbol: String, _ title: String, _ detail: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Image(systemName: symbol).font(.title3.weight(.light))
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.body.weight(.semibold)).multilineTextAlignment(.leading)
                Text(detail).font(.caption).foregroundStyle(Color.muted)
            }
        }
    }

    @ViewBuilder
    private func group(_ memory: AtelierMemory, _ id: String, _ title: String, _ detail: String?, _ empty: String?) -> some View {
        let files = memory.files.filter { $0.group == id }
        if !files.isEmpty || empty != nil {
            AtelierHeading(title, detail)
            if files.isEmpty, let empty { Text(empty).font(.footnote).foregroundStyle(Color.muted) }
            AtelierGrid {
                ForEach(files) { file in
                    NavigationLink {
                        AtelierReader(title: file.name, path: file.path, meta: "\(file.relPath) · \(file.lines) lignes · \(Atelier.fileSize(file.sizeBytes))")
                    } label: {
                        AtelierFileRow(name: file.name, summary: file.summary, trailing: "\(file.lines) l.", shared: file.shared)
                    }
                    .buttonStyle(AtelierCardStyle())
                }
            }
        }
    }

    private func load() async {
        guard let client = store.client else { return }
        error = nil
        do {
            let read = try await client.atelierMemory(cwd: cwd)
            if read.ok { memory = read } else { error = read.error ?? "Impossible de lire cet agent." }
        } catch {
            if !Task.isCancelled { self.error = error.localizedDescription }
        }
    }

    /// La session déjà ouverte dans ce dossier, sinon une neuve à son nom.
    private func open() {
        guard let client = store.client else { return }
        if let found = store.sessions.first(where: { $0.archived != true && $0.kind != "chat" && Atelier.samePlace($0.cwd, cwd) }) {
            store.open(found.id)
            return
        }
        opening = true
        Task {
            do {
                let session = try await client.atelierSession(provider: "claude", cwd: cwd, title: name)
                if !store.sessions.contains(where: { $0.id == session.id }) { store.sessions.append(session) }
                store.open(session.id)
            } catch {
                store.notice = error.localizedDescription
            }
            opening = false
        }
    }

    private func tidy() {
        guard let client = store.client else { return }
        Task {
            do {
                let run = try await client.atelierRun("parcours_range", cwd: cwd)
                result = AtelierResult(title: "Rangement todo (à blanc)", run: run)
            } catch {
                store.notice = error.localizedDescription
            }
        }
    }
}
