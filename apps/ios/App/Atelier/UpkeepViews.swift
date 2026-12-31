// Atelier : « Sauvegarde » et « Entretien ».
import HudKit
import SwiftUI

struct AtelierBackupView: View {
    @Environment(Store.self) private var store
    @State private var state: BackupState?
    @State private var report: BackupReport?
    @State private var busy = false
    @State private var failure: String?

    private var units: [BackupReport.Unit] {
        (report?.inventaire?.unites ?? []).sorted {
            ($0.sorte == "compte" ? 1 : 0, $0.secrets > 0 ? 0 : 1, $0.nom.lowercased()) < ($1.sorte == "compte" ? 1 : 0, $1.secrets > 0 ? 0 : 1, $1.nom.lowercased())
        }
    }
    private var chosen: [BackupReport.Unit] { units.filter { u in !u.excluded && u.cle.map { state?.choix.contains($0) == true } == true } }

    var body: some View {
        List { Group {
            if let state {
                banner(state.banner(chosen: chosen.count))
            } else {
                Text(failure ?? "Lecture de l'état…").foregroundStyle(Color.muted)
            }
            if let report, report.etat != "ok" { Text(report.error ?? "Le paquet du harnais ne sait pas dire ce qui partirait.").font(.footnote).foregroundStyle(Color.muted) }
            if report == nil, failure == nil { Text("Lecture des agents…").foregroundStyle(Color.muted) }
            if !units.isEmpty {
                Section(caption: "Ce qui part · \(chosen.count) coché\(chosen.count > 1 ? "s" : "") · \(size(chosen.reduce(0) { $0 + $1.octets }))") {
                    ForEach(units) { row($0) }
                }
            }
            Text("Ne partent jamais : les mots de passe, les conversations, le code.").font(.footnote).foregroundStyle(Color.muted)
            }.unruled()
        }
        .sessionList()
        .ground()
        .navigationTitle("Sauvegarde")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load(fresh: true) }
        .task { await follow() }
        .sessionAlert($failure)
    }

    private func banner(_ b: BackupState.Banner) -> some View {
        let tint: Color = switch b.tone { case .bad: Color.bad; case .warning: Color.amber; case .neutral: Color.raised }
        return VStack(alignment: .leading, spacing: 10) {
            Text(b.title).font(.headline)
            Text(busy ? "HUD rassemble ce qui part…" : b.detail).font(.footnote).foregroundStyle(Color.muted)
            if let button = b.button {
                Button(busy ? "Préparation…" : button) { Task { await act(b.action) } }
                    .buttonStyle(PrimaryButton())
                    .disabled(busy || (b.action == .send && chosen.isEmpty))
            }
        }
        .padding(16).frame(maxWidth: .infinity, alignment: .leading)
        .background(b.tone == .neutral ? tint : tint.opacity(0.13), in: .rect(cornerRadius: 18))
        .listRowBackground(Color.clear)
    }

    private func row(_ unit: BackupReport.Unit) -> some View {
        let on = unit.cle.map { state?.choix.contains($0) == true } == true && !unit.excluded
        let name = unit.sorte == "compte" ? "Réglages du Mac" : unit.sorte == "equipe" ? "Équipe \(unit.nom)" : unit.nom
        return Button {
            if let cle = unit.cle { Task { await choose(cle) } }
        } label: {
            HStack(spacing: 12) {
                Image(systemName: unit.excluded ? "lock" : on ? "checkmark.square.fill" : "square").font(.title3).foregroundStyle(on ? Color.amber : Color.muted)
                VStack(alignment: .leading, spacing: 2) {
                    Text(name).foregroundStyle(Color.ink).lineLimit(1)
                    Text(unit.excluded ? "Reste toujours ici" : "\(Labels.pluriel(unit.fichiers.count, "fichier", "fichiers")) · \(size(unit.octets))").font(.caption).foregroundStyle(Color.muted)
                }
                Spacer(minLength: 4)
                if unit.secrets > 0, !unit.excluded {
                    Text(Labels.pluriel(unit.secrets, "secret", "secrets")).font(.caption2.weight(.semibold)).foregroundStyle(Color.bad)
                        .padding(.horizontal, 7).padding(.vertical, 3).background(Color.bad.opacity(0.14), in: .capsule)
                }
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .disabled(unit.excluded || unit.cle == nil || state == nil)
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    private func size(_ bytes: Double) -> String {
        if bytes <= 0 { return "0 Ko" }
        if bytes < 1_048_576 { return "\(max(1, Int((bytes / 1024).rounded()))) Ko" }
        return String(format: "%.1f Mo", bytes / 1_048_576).replacingOccurrences(of: ".", with: ",")
    }

    /// Tant que la fenêtre du Mac est ouverte, l'état se relit.
    private func follow() async {
        await load(fresh: false)
        while !Task.isCancelled {
            try? await Task.sleep(for: .seconds(5))
            if state?.fenetre == "ouverte", let client = store.client { state = (try? await client.backupState()) ?? state }
        }
    }

    private func load(fresh: Bool) async {
        guard let client = store.client else { return }
        do {
            state = try await client.backupState()
            report = try await client.backupReport(fresh: fresh)
        } catch { if !Task.isCancelled { failure = sessionSay(error) } }
    }

    private func choose(_ key: String) async {
        guard let client = store.client, let state else { return }
        var keys = Set(state.choix)
        if keys.contains(key) { keys.remove(key) } else { keys.insert(key) }
        do { self.state = try await client.backupChoose(keys.sorted()) }
        catch { failure = sessionSay(error) }
    }

    private func act(_ action: BackupState.Banner.Action) async {
        guard let client = store.client else { return }
        busy = true
        defer { busy = false }
        do {
            var open = true
            if action == .send {
                let result = try await client.backupPrepare()
                // Bloqué ou raté : le bandeau dit pourquoi, la fenêtre ne s'ouvre pas.
                open = result.code == "tete_distante_requise" || (result.ok && result.preparation?.bloque?.isEmpty != false)
            }
            if open { try await client.backupOpen() }
            state = try await client.backupState()
        } catch { failure = sessionSay(error) }
    }
}

struct AtelierChecksView: View {
    @Environment(Store.self) private var store
    @State private var checks: Checks?
    @State private var failure: String?
    @State private var width: CGFloat = 0

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if let checks, checks.etat == "ok" {
                    dial(checks)
                    let blocks = blocks(checks)
                    if width >= 660 {
                        HStack(alignment: .top, spacing: 14) {
                            ForEach(0..<2, id: \.self) { column in
                                VStack(spacing: 14) {
                                    ForEach(Array(blocks.enumerated().filter { $0.offset % 2 == column }), id: \.offset) { block($0.element, checks) }
                                }
                                .frame(maxWidth: .infinity, alignment: .top)
                            }
                        }
                    } else {
                        ForEach(Array(blocks.enumerated()), id: \.offset) { block($0.element, checks) }
                    }
                    good(checks)
                } else {
                    Text(checks?.error ?? failure ?? (checks == nil ? "Lecture…" : "Le paquet du harnais n'est pas là, ou trop ancien pour les vérifications.")).foregroundStyle(Color.muted)
                }
            }
            .padding(16)
            .frame(maxWidth: 860)
            .frame(maxWidth: .infinity)
        }
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
        .background(Color.ground)
        .ground()
        .navigationTitle("Entretien")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load() }
        .task { await follow() }
        .sessionAlert($failure)
    }

    private func color(_ status: Checks.Status) -> Color {
        switch status { case .good: Color.ok; case .bad: Color.bad; case .review: Color.amber; case .never: Color.muted.opacity(0.4) }
    }

    private func dial(_ checks: Checks) -> some View {
        let all = checks.liste.map { checks.status($0) }
        let good = all.count { $0 == .good }, count = max(1, all.count)
        return VStack(spacing: 10) {
            ZStack {
                ForEach(Array(all.enumerated()), id: \.offset) { i, status in
                    Circle()
                        .trim(from: Double(i) / Double(count) + 0.008, to: Double(i + 1) / Double(count) - 0.008)
                        .stroke(color(status), style: StrokeStyle(lineWidth: 10))
                        .rotationEffect(.degrees(-90))
                }
                Text("\(good) sur \(all.count)").font(.title3.weight(.semibold)).monospacedDigit()
            }
            .frame(width: 132, height: 132)
            .accessibilityElement(children: .combine)
            Text(good == all.count ? "Tout va bien" : "Vérifications au vert").font(.headline)
            if let last = checks.lastRun { Text("Dernier passage \(last)").font(.footnote).foregroundStyle(Color.muted) }
            Button(checks.enCours.isEmpty ? "Tout vérifier" : "Vérification en cours…") { Task { await run(checks.liste.filter(\.livree).map(\.nom)) } }
                .buttonStyle(PrimaryButton())
                .disabled(!checks.enCours.isEmpty)
        }
        .padding(16).frame(maxWidth: .infinity)
        .background(Color.card, in: .rect(cornerRadius: 20))
    }

    private struct Block { var title: String; var checks: [Checks.Check]; var asked = false; var run = false }

    private func blocks(_ checks: Checks) -> [Block] {
        let list = checks.liste
        return [
            Block(title: "À corriger", checks: list.filter { checks.status($0) == .bad && !checks.asked($0) }),
            Block(title: "À revoir", checks: list.filter { checks.status($0) == .review }, run: true),
            Block(title: "Déjà demandé", checks: list.filter { checks.asked($0) }, asked: true),
            Block(title: "Jamais vérifié", checks: list.filter { checks.status($0) == .never }, run: true),
        ].filter { !$0.checks.isEmpty }
    }

    private func block(_ block: Block, _ checks: Checks) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(block.title).font(.footnote.weight(.semibold)).foregroundStyle(Color.muted)
            ForEach(block.checks) { check in
                VStack(alignment: .leading, spacing: 6) {
                    HStack(alignment: .firstTextBaseline) {
                        Circle().fill(color(checks.status(check))).frame(width: 8, height: 8)
                        Text(check.libelle).font(.subheadline.weight(.medium))
                        Spacer(minLength: 4)
                        if block.run {
                            if checks.enCours[check.nom] != nil { Spinner() }
                            else if check.livree { Button("Vérifier") { Task { await run([check.nom]) } }.buttonStyle(.bordered).tint(Color.muted) }
                            else { Text("pas encore livrée").font(.caption).foregroundStyle(Color.muted) }
                        }
                    }
                    if let why = checks.illisibles[check.nom] { Text(why).font(.footnote).foregroundStyle(Color.muted) }
                    if let result = checks.resultats[check.nom], !block.run {
                        ForEach(Array(result.ecarts.enumerated()), id: \.offset) { index, gap in
                            VStack(alignment: .leading, spacing: 3) {
                                Text("\(gap.agent) : \(gap.constat)").font(.footnote)
                                Text(gap.geste).font(.footnote).foregroundStyle(Color.muted)
                                if let sent = checks.envois[check.nom]?[String(index)] {
                                    Text("Demandé à \(sent.a)").font(.caption).foregroundStyle(Color.muted)
                                } else {
                                    Button("Envoyer à \(gap.destinataire == "agent" ? gap.agent : gap.destinataire)") { Task { await send(check.nom, index, result.quand) } }
                                        .buttonStyle(.bordered).tint(Color.amber).font(.footnote)
                                }
                            }
                        }
                    }
                }
            }
        }
        .padding(14).frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.card, in: .rect(cornerRadius: 18))
    }

    @ViewBuilder private func good(_ checks: Checks) -> some View {
        let fine = checks.liste.filter { checks.status($0) == .good }
        if !fine.isEmpty {
            Text("Tout va bien").font(.footnote.weight(.semibold)).foregroundStyle(Color.muted)
            VStack(alignment: .leading, spacing: 6) {
                ForEach(fine) { check in
                    Label(check.libelle, systemImage: "checkmark").font(.footnote).foregroundStyle(Color.ok)
                        .padding(.horizontal, 12).padding(.vertical, 6).background(Color.ok.opacity(0.1), in: .capsule)
                }
            }
        }
    }

    /// Tant qu'une vérification tourne, les résultats se relisent.
    private func follow() async {
        await load()
        while !Task.isCancelled {
            try? await Task.sleep(for: .seconds(3))
            if checks?.enCours.isEmpty == false { await load() }
        }
    }

    private func load() async {
        guard let client = store.client else { return }
        do { checks = try await client.checks() }
        catch { if !Task.isCancelled { failure = sessionSay(error) } }
    }

    private func run(_ names: [String]) async {
        guard let client = store.client else { return }
        // Le service répond à la fin de chaque vérification : on les lance côte à côte, et on relit pendant ce temps.
        let tasks = names.map { name in Task { try await client.runCheck(name) } }
        try? await Task.sleep(for: .milliseconds(400))
        await load()
        for task in tasks {
            do { try await task.value } catch { failure = sessionSay(error) }
        }
        await load()
    }

    private func send(_ name: String, _ index: Int, _ when: String) async {
        guard let client = store.client else { return }
        do { try await client.sendGap(name, index, when: when) }
        catch { failure = sessionSay(error) }
        await load()
    }
}
