// Le parc : le régime d'outils de chaque agent, les répétitions et les mises à jour.
import HudKit
import SwiftUI

struct AtelierFleetView: View {
    @Environment(Store.self) private var store
    @State private var result: AtelierResult?
    @State private var busy: String?

    var body: some View {
        AtelierHarnessPage { harness in
            let agents = harness.agents.sorted { Atelier.cost($0, harness) > Atelier.cost($1, harness) }
            let saved = agents.reduce(0) { $0 + $1.savedTokensEstimate }
            let heavy = agents.count { AtelierRegime(Atelier.cost($0, harness)) == .raw }
            AtelierIntro("Coupe les outils qu'un agent n'utilise pas pour consommer moins de contexte à chaque message.")
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 10, alignment: .top), GridItem(.flexible(), spacing: 10, alignment: .top)], spacing: 10) {
                stat(saved > 0 ? "−\(Atelier.tokens(saved))" : "0", "jetons économisés / msg", color: saved > 0 ? Color.ok : Color.ink)
                stat("\(heavy)", heavy > 1 ? "agents encore lourds" : "agent encore lourd", color: heavy > 0 ? Color.accentText : Color.ink)
            }
            if agents.isEmpty { Text("Aucun dossier d'agent détecté.").foregroundStyle(Color.muted) }
            if !agents.isEmpty {
                AtelierHeading("Classés du plus lourd au plus léger")
                AtelierGrid { ForEach(agents) { card($0, harness) } }
            }
        }
        .atelierPage("Alléger le contexte", .upkeep)
        .sheet(item: $result) { AtelierResultSheet(result: $0) }
    }

    private func stat(_ value: String, _ label: String, color: Color = Color.ink) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(value).font(.largeTitle.weight(.bold)).monospacedDigit().foregroundStyle(color).lineLimit(1).minimumScaleFactor(0.6)
            Text(label).font(.caption).foregroundStyle(Color.muted)
        }
        .atelierCard(padding: 14)
        .accessibilityElement(children: .combine)
    }

    private func card(_ agent: AtelierAgent, _ harness: AtelierOverview) -> some View {
        let cost = Atelier.cost(agent, harness)
        let regime = AtelierRegime(cost)
        let name = Atelier.fullName(agent)
        return NavigationLink { AtelierToolsView(cwd: agent.cwd) } label: {
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 12) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(name).font(.body.weight(.semibold)).lineLimit(1)
                        if let version = agent.harnaisVersion {
                            let late = Text(agent.upToDate == false ? " · à mettre à jour" : "").foregroundStyle(Color.accentText)
                            Text("\(Text("v\(version)"))\(late)").font(.caption).foregroundStyle(Color.muted)
                        } else {
                            Text("sans harnais").font(.caption).foregroundStyle(Color.muted)
                        }
                    }
                    Spacer(minLength: 6)
                    AtelierTag(text: regime.name, color: regime.color)
                    Text("\(Atelier.tokens(cost)) / msg").font(.caption.weight(.semibold).monospacedDigit())
                    AtelierChevron()
                }
                AtelierBar(value: cost, max: harness.catalogTokens, color: regime.color)
            }
        }
        .buttonStyle(AtelierCardStyle())
        .contextMenu {
            if agent.parcours != nil {
                Button(busy == agent.cwd ? "Analyse…" : "Ranger la liste", systemImage: "list.bullet.clipboard") { tidy(agent) }.disabled(busy != nil)
            }
        }
    }

    private func tidy(_ agent: AtelierAgent) {
        guard let client = store.client else { return }
        busy = agent.cwd
        Task {
            do {
                let run = try await client.atelierRun("parcours_range", cwd: agent.cwd)
                result = AtelierResult(title: "Rangement todo (à blanc)", run: run)
            } catch {
                store.notice = error.localizedDescription
            }
            busy = nil
        }
    }
}

/// Les capacités d'un agent : chacune coûte du contexte à chaque message.
struct AtelierToolsView: View {
    let cwd: String
    @Environment(AtelierModel.self) private var model
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var enabled: [String] = []
    @State private var ready = false
    @State private var saving = false
    @State private var confirming = false
    @State private var problem: String?

    private var agent: AtelierAgent? { model.overview?.agents.first { $0.cwd == cwd } }

    var body: some View {
        AtelierHarnessPage { harness in
            let types = harness.toolTypes
            let total = harness.catalogTokens
            let active = types.filter { enabled.contains($0.id) }.reduce(0) { $0 + $1.estimatedTokens }
            AtelierIntro("Désactive ce que cet agent n'utilise pas. L'économie s'applique dès sa prochaine session.")
            VStack(alignment: .leading, spacing: 10) {
                AtelierWeight(tokens: active)
                AtelierBar(value: active, max: total, color: AtelierBar.tint(active))
                Text("\(Atelier.tokens(max(0, total - active))) économisés. Effet à la prochaine session.").font(.caption).foregroundStyle(Color.muted)
            }
            .atelierCard()
            if let problem { Text(problem).font(.footnote).foregroundStyle(Color.bad) }
            AtelierHeading("Capacités", "chacune pèse")
            AtelierGrid { ForEach(types) { AtelierToolToggle(type: $0, enabled: $enabled) } }
            Button(saving ? "Enregistrement…" : "Enregistrer ce régime") { confirming = true }
                .buttonStyle(PrimaryButton())
                .disabled(saving || !ready)
                .padding(.top, 8)
                .confirmationDialog("Enregistrer ce régime pour \(agent?.name ?? "cet agent") ?", isPresented: $confirming, titleVisibility: .visible) {
                    Button("Enregistrer") { save() }
                    Button("Annuler", role: .cancel) {}
                }
        }
        .disabled(saving)
        .atelierPage("Outils de \(agent?.name ?? "l’agent")", .upkeep)
        .onAppear { fill() }
        .onChange(of: model.overview) { fill() }
    }

    private func fill() {
        guard !ready, let agent, let types = model.overview?.toolTypes, !types.isEmpty else { return }
        let denied = Set(agent.deniedTools)
        enabled = types.filter { !$0.tools.allSatisfy(denied.contains) }.map(\.id)
        ready = true
    }

    private func save() {
        guard let client = store.client else { return }
        saving = true
        problem = nil
        Task {
            do {
                let reply = try await client.atelierUpdateTools(cwd: cwd, enabled: enabled)
                if reply.ok {
                    dismiss()
                    await model.load(client)
                    // Une alerte posée pendant que la page se ferme se perd.
                    try? await Task.sleep(for: .milliseconds(600))
                    store.notice = "Outils mis à jour (~\(Atelier.tokens(reply.savedTokensEstimate)) jetons/tour économisés)."
                } else {
                    problem = reply.error ?? "Impossible de mettre à jour les outils."
                }
            } catch {
                problem = error.localizedDescription
            }
            saving = false
        }
    }
}

/// « ~8 k jetons par message », en grand.
struct AtelierWeight: View {
    let tokens: Int

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text("~\(Atelier.tokens(tokens))").font(.largeTitle.weight(.bold)).monospacedDigit()
            Text("jetons par message").font(.subheadline).foregroundStyle(Color.muted)
        }
        .accessibilityElement(children: .combine)
    }
}

/// Une capacité à cocher, avec son poids.
struct AtelierToolToggle: View {
    let type: AtelierToolType
    @Binding var enabled: [String]

    private var weight: (name: String, color: Color, share: Double) {
        type.estimatedTokens >= 6000 ? ("Lourd", Color.bad, 1) : type.estimatedTokens >= 2000 ? ("Moyen", .amber, 0.55) : ("Léger", Color.ok, 0.22)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Toggle(isOn: Binding(
                get: { enabled.contains(type.id) },
                set: { on in
                    enabled.removeAll { $0 == type.id }
                    if on { enabled.append(type.id) }
                }
            )) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(type.label).font(.body.weight(.semibold))
                    Text(type.description).font(.caption).foregroundStyle(Color.muted)
                }
            }
            .tint(Color.ok)
            HStack(spacing: 10) {
                AtelierTrack(parts: [(weight.share, weight.color)]).frame(width: 110)
                AtelierTag(text: weight.name, color: weight.color)
                Text("\(Atelier.tokens(type.estimatedTokens)) jetons").font(.caption).foregroundStyle(Color.muted)
            }
        }
        .atelierCard()
    }
}

// ── le veilleur ──

struct AtelierRepetitionsView: View {
    var autorun = false
    @Environment(Store.self) private var store
    @State private var cwd = ""
    @State private var days = 30
    @State private var busy = false
    @State private var report: AtelierRepetitions?
    @State private var problem: String?
    @State private var ran = false

    var body: some View {
        AtelierHarnessPage { harness in
            AtelierIntro("Analyse tes sessions récentes en lecture seule pour repérer les tâches répétitives à automatiser.")
            VStack(alignment: .leading, spacing: 12) {
                Text("Période analysée").font(.caption).foregroundStyle(Color.muted)
                Picker("Période", selection: $days) {
                    ForEach([7, 14, 30], id: \.self) { Text("\($0) jours").tag($0) }
                }
                .pickerStyle(.segmented)
                HStack {
                    Text("Portée")
                    Spacer()
                    Picker("Portée", selection: $cwd) {
                        Text("Tout le poste").tag("")
                        ForEach(harness.agents) { Text($0.name).tag($0.cwd) }
                    }
                    .tint(Color.muted)
                }
                Button { analyse() } label: { Label(busy ? "Analyse en cours…" : "Lancer l'analyse", systemImage: "play.fill") }
                    .buttonStyle(PrimaryButton())
                    .disabled(busy || !harness.pythonAvailable)
            }
            .atelierCard()
            if let problem { Text(problem).font(.footnote).foregroundStyle(Color.bad) }
            if busy {
                AtelierWaiting(text: "Analyse en cours…") {}
            } else if let report {
                if let error = report.error { Text(error).font(.footnote).foregroundStyle(Color.bad) }
                if let summary = report.rawSummary, !summary.isEmpty {
                    Text(summary).font(.caption.monospaced()).textSelection(.enabled).atelierCard()
                }
                if report.items.isEmpty && report.error == nil {
                    Text("Aucune répétition notable détectée sur cette période.").foregroundStyle(Color.muted)
                }
                if !report.items.isEmpty {
                    AtelierHeading("Trouvé", "\(report.items.count) geste\(report.items.count > 1 ? "s" : "")")
                    let top = report.items.map(\.count).max() ?? 1
                    AtelierGrid {
                        ForEach(Array(report.items.enumerated()), id: \.offset) { _, item in line(item, top) }
                    }
                }
            }
        }
        .atelierPage("Gestes répétés", .upkeep)
        .task {
            guard autorun, !ran else { return }
            ran = true
            analyse()
        }
    }

    private func line(_ item: AtelierRepetition, _ top: Int) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                AtelierTag(text: item.family, color: .amber)
                Spacer()
                Text("\(item.count)").font(.title.weight(.bold)).monospacedDigit()
                Text("fois").font(.subheadline).foregroundStyle(Color.muted)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(item.target.isEmpty ? "Geste" : item.target).font(.body.weight(.semibold)).lineLimit(2)
                Text("\(item.sessions) session\(item.sessions > 1 ? "s" : "") · ~\(Atelier.tokens(item.estimatedTokens)) jetons")
                    .font(.caption).foregroundStyle(Color.muted).monospacedDigit()
                if !item.label.isEmpty && item.label != item.target { Text(item.label).font(.caption.monospaced()).lineLimit(3).textSelection(.enabled) }
                if let folder = item.folder, !folder.isEmpty { Text("Agents : \(folder)").font(.caption).foregroundStyle(Color.muted) }
            }
            AtelierTrack(parts: [(Double(item.count) / Double(max(1, top)), Color.ok)])
        }
        .atelierCard()
    }

    private func analyse() {
        guard let client = store.client, !busy else { return }
        busy = true
        problem = nil
        let folder = cwd.isEmpty ? nil : cwd
        let period = days
        Task {
            do { report = try await client.atelierRepetitions(cwd: folder, days: period) } catch { problem = error.localizedDescription }
            busy = false
        }
    }
}

// ── les mises à jour ──

struct AtelierUpdatesView: View {
    @Environment(AtelierModel.self) private var model
    @Environment(Store.self) private var store
    @State private var busy = false
    @State private var confirming = false
    @State private var run: AtelierRun?
    @State private var problem: String?

    var body: some View {
        AtelierHarnessPage { harness in
            let outdated = harness.outdated
            let current = harness.agents.filter { $0.upToDate == true }
            AtelierIntro("Aligne tous tes agents sur la dernière version du harnais sans toucher à leur mémoire.")
            VStack(spacing: 8) {
                AtelierIcon(symbol: outdated.isEmpty ? "checkmark" : "arrow.triangle.2.circlepath", tint: outdated.isEmpty ? Color.ok : .accentText, size: 72)
                Text(outdated.isEmpty ? "Tout le parc est à jour" : "\(outdated.count) agent\(outdated.count > 1 ? "s" : "") en retard").font(.title2.weight(.bold))
                Text("Version de référence \(harness.version ?? "inconnue")").font(.subheadline).foregroundStyle(Color.muted)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 12)
            AtelierGrid {
                ForEach(outdated) { agent in
                    HStack(spacing: 10) {
                        AtelierAvatar(name: agent.name, memory: agent.hasMemory)
                        Text(Atelier.fullName(agent)).font(.body.weight(.semibold)).lineLimit(1)
                        Spacer(minLength: 6)
                        Text(agent.harnaisVersion ?? "—").font(.caption.monospacedDigit()).foregroundStyle(Color.muted)
                        Image(systemName: "arrow.right").font(.caption).foregroundStyle(Color.muted).accessibilityLabel("vers")
                        AtelierTag(text: harness.version ?? "—", color: .amber)
                    }
                    .atelierCard()
                }
            }
            HStack(spacing: 10) {
                Button(busy ? "Vérification…" : "Vérifier à blanc") { align(apply: false) }.buttonStyle(SecondaryButton())
                if !outdated.isEmpty {
                    Button("Mettre à jour (\(outdated.count))") { confirming = true }.buttonStyle(PrimaryButton())
                }
            }
            .disabled(busy)
            .padding(.top, 8)
            Text("Un agent au travail n’est jamais interrompu.").font(.caption).foregroundStyle(Color.muted).frame(maxWidth: .infinity)
            if let problem { Text(problem).font(.footnote).foregroundStyle(Color.bad) }
            if let run {
                AtelierHeading(run.dryRun ? "Alignement à blanc" : "Alignement appliqué")
                AtelierOutput(run: run).atelierCard()
            }
            if !current.isEmpty {
                AtelierHeading("À jour", "\(current.count)")
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) { ForEach(current) { AtelierAvatar(name: $0.name, size: 34) } }
                }
                .atelierCard()
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(current.map(\.name).joined(separator: ", "))
            }
        }
        .atelierPage("Mises à jour", .upkeep)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Menu("Actions", systemImage: "ellipsis") {
                    Button("Copier : agents maj", systemImage: "doc.on.doc") { UIPasteboard.general.string = "agents maj" }
                }
            }
        }
        .confirmationDialog("Aligner le registre des agents en retard ?", isPresented: $confirming, titleVisibility: .visible) {
            Button("Aligner le registre") { align(apply: true) }
            Button("Annuler", role: .cancel) {}
        }
    }

    private func align(apply: Bool) {
        guard let client = store.client else { return }
        busy = true
        problem = nil
        Task {
            do {
                let reply = try await client.atelierRun("aligne", apply: apply)
                run = reply
                if apply && reply.ok { await model.load(client) }
            } catch {
                problem = error.localizedDescription
            }
            busy = false
        }
    }
}
