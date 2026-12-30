// Les bancs d'essai des modèles : classement, comparateur, relevé et clé.
import Charts
import HudKit
import SwiftUI

enum AtelierBenchFormat {
    /// « 62 » ou « 62,4 ».
    static func index(_ v: Double?) -> String {
        guard let v else { return "—" }
        return v.rounded() == v ? String(Int(v)) : String(format: "%.1f", v).replacingOccurrences(of: ".", with: ",")
    }

    static func dollars(_ v: Double?) -> String {
        guard let v else { return "—" }
        return String(format: "%.2f", v).replacingOccurrences(of: ".", with: ",") + " $"
    }

    static func speed(_ v: Double?) -> String { v.map { "\(Int($0.rounded())) tok/s" } ?? "—" }

    static func color(_ provider: String) -> Color { provider == "antigravity" ? Color.live : provider == "opencode" ? .ink : .amber }

    static let series: [Color] = [.amber, Color.codeC, Color.live, Color.ok, Color.codeA, Color.bad, Color.codeB, Color.muted]

    /// Les trois modèles les mieux notés, chacun à son meilleur effort.
    static func best(_ entries: [AtelierBenchmark]) -> [AtelierBest] {
        var scores: [String: Double] = [:]
        for entry in entries {
            if let score = entry.aaIndex { scores[entry.model] = max(score, scores[entry.model] ?? score) }
        }
        let all = scores.map { AtelierBest(model: $0.key, score: $0.value) }
        return Array(all.sorted { $0.score != $1.score ? $0.score > $1.score : $0.model < $1.model }.prefix(3))
    }
}

struct AtelierBest {
    let model: String
    let score: Double
}

private enum AtelierBenchAxis: String, CaseIterable, Identifiable {
    case cost, speed, price
    var id: String { rawValue }
    var short: String {
        switch self {
        case .cost: "Coût"
        case .speed: "Vitesse"
        case .price: "Tarif"
        }
    }
    var heading: String {
        switch self {
        case .cost: "Score selon le coût d’une tâche"
        case .speed: "Score selon la vitesse"
        case .price: "Score selon le tarif"
        }
    }
    var reading: String { self == .speed ? "En haut à droite : meilleur et plus rapide." : "En haut à gauche : meilleur et moins cher." }
    var title: String {
        switch self {
        case .cost: "Coût par tâche ($)"
        case .speed: "Vitesse de sortie (tok/s)"
        case .price: "Tarif de sortie ($ / 1M jetons)"
        }
    }
    var log: Bool { self != .speed }
    func value(_ e: AtelierBenchmark) -> Double? {
        switch self {
        case .cost: e.costPerTaskUsd
        case .speed: e.speedTps
        case .price: e.priceOutPerM
        }
    }
}

private struct AtelierBenchPoint: Identifiable {
    let id: String
    let effort: String
    let x: Double
    let y: Double
}

private struct AtelierBenchSeries: Identifiable {
    var id: String { model }
    let model: String
    let color: Color
    let points: [AtelierBenchPoint]
}

struct AtelierBenchmarksView: View {
    @Environment(Store.self) private var store
    @State private var data: AtelierBenchmarks?
    @State private var error: String?
    @State private var busy = false
    @State private var compare = false

    // le classement
    @State private var provider = "all"
    @State private var efforts: Set<String> = []
    @State private var sort = "score"
    @State private var query = ""
    @State private var models: Set<String> = []
    @State private var choosing = false
    @State private var adding = false

    // le comparateur
    @State private var picked: [String]?
    @State private var axis = AtelierBenchAxis.cost

    // la clé
    @State private var key = ""
    @State private var keyError: String?
    @State private var saving = false
    @State private var replacing = false
    @State private var removing = false
    @State private var fromEnv = false

    var body: some View {
        AtelierScroll {
            AtelierIntro("Compare le niveau et le coût des modèles pour choisir le bon selon la tâche.")
            if let data, needsKey(data) {
                keyNeeded()
            } else if let data {
                Picker("Vue", selection: $compare) {
                    Text("Classement").tag(false)
                    Text("Comparateur").tag(true)
                }
                .pickerStyle(.segmented)
                if let note = data.note, !note.isEmpty { Text(note).font(.footnote).foregroundStyle(Color.accentText) }
                if !data.keyConfigured || replacing { keyForm() }
                if let error { Text(error).font(.footnote).foregroundStyle(Color.bad) }
                if compare { comparator(data) } else { ranking(data) }
                VStack(spacing: 4) {
                    Text(reading(data))
                    Link("Données : Artificial Analysis", destination: URL(string: "https://artificialanalysis.ai")!)
                }
                .font(.footnote).foregroundStyle(Color.muted).multilineTextAlignment(.center)
                .frame(maxWidth: .infinity).padding(.top, 10)
            } else {
                AtelierWaiting(text: "Chargement…", error: error) { await load() }
            }
        }
        .atelierPage("Comparatif des modèles", .agents)
        .searchable(text: $query, prompt: "Rechercher…")
        .searchToolbarBehavior(.minimize)
        .refreshable { await load() }
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Menu("Actions", systemImage: "ellipsis") {
                    Picker("Trier par", systemImage: "arrow.up.arrow.down", selection: $sort) {
                        Text("Score").tag("score")
                        Text("Coût / tâche").tag("cost")
                        Text("Vitesse").tag("speed")
                        Text("Tarif").tag("price")
                    }
                    .pickerStyle(.menu)
                    Menu("Effort", systemImage: "gauge.with.dots.needle.50percent") {
                        Toggle("Tous", isOn: Binding(get: { efforts.isEmpty }, set: { _ in efforts = [] }))
                        ForEach(Atelier.efforts.filter { e in data?.entries.contains { $0.effortKey == e } == true }, id: \.self) { e in
                            Toggle(Atelier.effortLabel(e), isOn: Binding(get: { efforts.contains(e) }, set: { on in if on { efforts.insert(e) } else { efforts.remove(e) } }))
                        }
                    }
                    Button(models.isEmpty ? "Modèles : tous" : "Modèles : \(models.count)", systemImage: "checklist") { choosing = true }
                    Divider()
                    Button(busy ? "Actualisation…" : "Actualiser", systemImage: "arrow.clockwise") { refresh() }
                        .disabled(busy || data?.keyConfigured != true)
                    if data?.keyConfigured == true && !fromEnv {
                        Button("Remplacer la clé") { replacing = true }
                        Button("Retirer la clé", role: .destructive) { removing = true }
                    }
                }
            }
        }
        .confirmationDialog("Retirer la clé Artificial Analysis du Mac ?", isPresented: $removing, titleVisibility: .visible) {
            Button("Retirer la clé", role: .destructive) { removeKey() }
            Button("Annuler", role: .cancel) {}
        }
        .sheet(isPresented: $choosing) { AtelierModelPicker(names: names(data.map(inProvider) ?? []), models: $models) }
        .sheet(isPresented: $adding) {
            let every = names(data?.entries ?? [])
            AtelierModelPicker(names: every, models: Binding(get: { Set(picked ?? Array(every.prefix(3))) }, set: { set in picked = every.filter { set.contains($0) } }), all: false)
        }
        .task { if data == nil { await load() } }
    }

    // ── le réseau ──

    private func load() async {
        guard let client = store.client else { return }
        do {
            data = try await client.atelierBenchmarks()
            error = nil
        } catch {
            if !Task.isCancelled { self.error = error.localizedDescription }
        }
        if let status = try? await client.atelierBenchmarkKey() { fromEnv = status.fromEnv }
    }

    private func refresh() {
        guard let client = store.client, !busy else { return }
        busy = true
        Task {
            do {
                data = try await client.atelierRefreshBenchmarks()
                error = nil
            } catch {
                self.error = error.localizedDescription
            }
            busy = false
        }
    }

    private func saveKey() {
        guard let client = store.client, !saving else { return }
        let value = key.trimmingCharacters(in: .whitespacesAndNewlines)
        saving = true
        keyError = nil
        Task {
            do {
                data = try await client.atelierSaveBenchmarkKey(value)
                key = ""
                replacing = false
            } catch {
                keyError = error.localizedDescription
            }
            saving = false
        }
    }

    private func removeKey() {
        guard let client = store.client else { return }
        Task {
            do {
                try await client.atelierRemoveBenchmarkKey()
                await load()
            } catch {
                store.notice = error.localizedDescription
            }
        }
    }

    // ── l'en-tête et la clé ──

    @ViewBuilder
    private func header(_ data: AtelierBenchmarks) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(reading(data))
            if let note = data.note, !note.isEmpty { Text(note).foregroundStyle(Color.accentText) }
        }
        .font(.footnote).foregroundStyle(Color.muted)
        .bare()
    }

    /// La version de l'indice, la date du relevé et ce qu'il contient.
    private func reading(_ data: AtelierBenchmarks) -> String {
        var parts: [String] = []
        if let version = data.indexVersion { parts.append(version) }
        if let updated = data.updatedAt {
            let style = Date.FormatStyle(date: .abbreviated, time: .shortened, locale: Locale(identifier: "fr_FR"))
            parts.append("Relevé du \(Date(timeIntervalSince1970: updated / 1000).formatted(style))")
        }
        parts.append("\(data.entries.count) entrée\(data.entries.count > 1 ? "s" : "")")
        return parts.joined(separator: " · ")
    }

    @ViewBuilder
    private func keyForm() -> some View {
        VStack(alignment: .leading, spacing: 12) {
            SecureField("Clé API Artificial Analysis", text: $key)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
            Button(saving ? "Vérification…" : "Enregistrer") { saveKey() }
                .buttonStyle(PrimaryButton())
                .disabled(saving || key.trimmingCharacters(in: .whitespaces).isEmpty)
            Link("Obtenir une clé gratuite", destination: URL(string: "https://artificialanalysis.ai/data-api")!)
            if let keyError { Text(keyError).font(.footnote).foregroundStyle(Color.bad) }
            if replacing { Button("Annuler") { replacing = false; key = ""; keyError = nil } }
        }
        .atelierCard()
    }

    /// Sans clé et sans relevé, il n'y a rien à classer : seule la clé se demande.
    private func needsKey(_ data: AtelierBenchmarks) -> Bool { !data.keyConfigured && data.entries.isEmpty }

    private func keyNeeded() -> some View {
        VStack(spacing: 12) {
            Text("Une clé est nécessaire").font(.headline)
            Text("Les notes viennent d’Artificial Analysis. La clé est gratuite.")
                .font(.subheadline).foregroundStyle(Color.muted).multilineTextAlignment(.center)
            SecureField("Clé d’accès", text: $key)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .padding(.horizontal, 16).frame(height: 44)
                .background(Color.card, in: .capsule)
                .padding(.top, 8)
            Button { saveKey() } label: {
                Text(saving ? "Vérification…" : "Enregistrer").fontWeight(.semibold)
                    .foregroundStyle(Color.ground)
                    .frame(maxWidth: .infinity, minHeight: 50)
                    .background(Color.ink, in: .capsule)
            }
            .buttonStyle(.plain)
            .disabled(saving || key.trimmingCharacters(in: .whitespaces).isEmpty)
            if let keyError { Text(keyError).font(.footnote).foregroundStyle(Color.bad) }
            Link("Obtenir une clé gratuite", destination: URL(string: "https://artificialanalysis.ai/data-api")!)
                .buttonStyle(.plain).fontWeight(.semibold).padding(.top, 4)
        }
        .frame(maxWidth: .infinity)
        .padding(.top, 120)
    }

    // ── le classement ──

    private func inProvider(_ data: AtelierBenchmarks) -> [AtelierBenchmark] {
        data.entries.filter { provider == "all" || $0.provider == provider }
    }

    private func names(_ entries: [AtelierBenchmark]) -> [String] {
        let best = Dictionary(entries.map { ($0.model, $0.aaIndex ?? -1) }, uniquingKeysWith: { Swift.max($0, $1) })
        return best.keys.sorted { best[$0]! != best[$1]! ? best[$0]! > best[$1]! : $0 < $1 }
    }

    private func sorted(_ list: [AtelierBenchmark]) -> [AtelierBenchmark] {
        let score: (AtelierBenchmark) -> Double = { $0.aaIndex ?? -1 }
        return list.sorted { a, b in
            let pair: (Double, Double) = switch sort {
            case "cost": (a.costPerTaskUsd ?? .greatestFiniteMagnitude, b.costPerTaskUsd ?? .greatestFiniteMagnitude)
            case "speed": (-(a.speedTps ?? -1), -(b.speedTps ?? -1))
            case "price": (a.priceOutPerM ?? .greatestFiniteMagnitude, b.priceOutPerM ?? .greatestFiniteMagnitude)
            default: (-score(a), -score(b))
            }
            return pair.0 != pair.1 ? pair.0 < pair.1 : score(a) > score(b)
        }
    }

    @ViewBuilder
    private func ranking(_ data: AtelierBenchmarks) -> some View {
        let pool = inProvider(data)
        let shown = sorted(pool.filter { e in
            (efforts.isEmpty || efforts.contains(e.effortKey))
                && (models.isEmpty || models.contains(e.model))
                && Atelier.matches(query, [e.model, Atelier.effortLabel(e.effort)])
        })
        let top = shown.compactMap(\.aaIndex).max() ?? 1

        podium(shown)
        AtelierChips(
            items: [AtelierChip(id: "all", label: "Tous"), AtelierChip(id: "claude", label: "Claude", dot: .amber), AtelierChip(id: "antigravity", label: "Gemini", dot: Color.live), AtelierChip(id: "opencode", label: "OpenCode", dot: Color.ink)],
            selected: { $0 == provider },
            pick: { provider = $0; models = [] }
        )
        if shown.isEmpty {
            Text("Aucun modèle pour ces filtres.").foregroundStyle(Color.muted)
        } else {
            AtelierHeading("Classement", "Trié par \(["cost": "coût", "speed": "vitesse", "price": "tarif"][sort] ?? "score")")
            AtelierGrid {
                ForEach(Array(shown.enumerated()), id: \.element.id) { rank, entry in line(entry, rank: rank + 1, top: top) }
            }
        }
    }

    /// Les trois meilleurs modèles de ce qui est montré, le premier au milieu.
    @ViewBuilder
    private func podium(_ entries: [AtelierBenchmark]) -> some View {
        let best = AtelierBenchFormat.best(entries)
        if best.count == 3 {
            VStack(alignment: .leading, spacing: 12) {
                Text("Les trois premiers, à l’indice d’intelligence").font(.caption).foregroundStyle(Color.muted)
                HStack(alignment: .bottom, spacing: 10) {
                    step(best[1], height: 70, fill: Color.raised)
                    step(best[0], height: 92, fill: Color.amber)
                    step(best[2], height: 50, fill: Color.raised)
                }
            }
            .atelierCard()
        }
    }

    private func step(_ one: AtelierBest, height: CGFloat, fill: Color) -> some View {
        VStack(spacing: 6) {
            Text(AtelierBenchFormat.index(one.score)).font(.title3.weight(.semibold)).monospacedDigit()
            RoundedRectangle(cornerRadius: 12).fill(fill).frame(height: height)
            Text(one.model).font(.caption).lineLimit(1).minimumScaleFactor(0.7)
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .combine)
    }

    private func line(_ entry: AtelierBenchmark, rank: Int, top: Double) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Text("\(rank)").font(.caption.monospacedDigit()).foregroundStyle(Color.muted).frame(minWidth: 14, alignment: .leading)
                Text(entry.model).font(.body.weight(.semibold)).lineLimit(2)
                    .accessibilityLabel("\(entry.model), \(entry.provider == "antigravity" ? "Gemini" : providerName(entry.provider))")
                if Atelier.effortLabel(entry.effort) != "—" { AtelierTag(text: Atelier.effortLabel(entry.effort).lowercased(), color: Color.muted) }
                Spacer(minLength: 4)
                Text(AtelierBenchFormat.index(entry.aaIndex)).font(.title2.weight(.bold).monospacedDigit())
            }
            if let score = entry.aaIndex {
                AtelierTrack(parts: [(max(0.02, score / max(top, 1)), AtelierBenchFormat.color(entry.provider))])
            }
            HStack(alignment: .firstTextBaseline) {
                metric(AtelierBenchFormat.dollars(entry.costPerTaskUsd), "la tâche")
                Spacer()
                metric(AtelierBenchFormat.speed(entry.speedTps), "")
            }
            Text("Entrée \(AtelierBenchFormat.dollars(entry.priceInPerM)), sortie \(AtelierBenchFormat.dollars(entry.priceOutPerM)) le million")
                .font(.caption).foregroundStyle(Color.muted).lineLimit(1).minimumScaleFactor(0.8)
        }
        .atelierCard()
    }

    private func metric(_ value: String, _ unit: String) -> some View {
        HStack(spacing: 4) {
            Text(value).font(.caption.weight(.semibold).monospacedDigit())
            if !unit.isEmpty { Text(unit).font(.caption).foregroundStyle(Color.muted) }
        }
    }

    // ── le comparateur ──

    @ViewBuilder
    private func comparator(_ data: AtelierBenchmarks) -> some View {
        let every = names(data.entries)
        let chosen = picked ?? Array(every.prefix(3))
        let listed = every.filter { chosen.contains($0) && Atelier.matches(query, [$0]) }
        let tint: (String) -> Color = { model in AtelierBenchFormat.series[(chosen.firstIndex(of: model) ?? 0) % AtelierBenchFormat.series.count] }
        let series: [AtelierBenchSeries] = listed.map { model -> AtelierBenchSeries in
            let points = data.entries
                .filter { $0.model == model }
                .sorted { Atelier.effortRank($0.effort) < Atelier.effortRank($1.effort) }
                .compactMap { e -> AtelierBenchPoint? in
                    guard let x = axis.value(e), let y = e.aaIndex, !axis.log || x > 0 else { return nil }
                    return AtelierBenchPoint(id: e.id, effort: Atelier.effortLabel(e.effort), x: x, y: y)
                }
            return AtelierBenchSeries(model: model, color: tint(model), points: points)
        }
        .filter { !$0.points.isEmpty }

        AtelierChips(
            items: listed.map { AtelierChip(id: $0, label: $0, dot: tint($0)) } + [AtelierChip(id: "", label: "+ Modèle")],
            selected: { _ in false },
            pick: { model in if model.isEmpty { adding = true } else { picked = chosen.filter { $0 != model } } }
        )
        if series.isEmpty {
            Text("Choisis au moins un modèle qui a cette mesure.").foregroundStyle(Color.muted)
        } else {
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    Text(axis.heading).font(.body.weight(.semibold))
                    Spacer(minLength: 6)
                    Menu {
                        Picker("Comparer selon", selection: $axis) {
                            ForEach(AtelierBenchAxis.allCases) { Text($0.title).tag($0) }
                        }
                    } label: {
                        HStack(spacing: 4) {
                            Text(axis.short)
                            Image(systemName: "chevron.right").font(.caption2)
                        }
                        .font(.caption.weight(.semibold)).foregroundStyle(Color.ink)
                        .padding(.horizontal, 10).padding(.vertical, 5)
                        .background(Color.raised, in: .capsule)
                    }
                    .accessibilityLabel("Comparer selon \(axis.title)")
                }
                chart(series)
                Text(axis.reading).font(.caption).foregroundStyle(Color.muted)
            }
            .atelierCard()
            ForEach(series) { one in
                AtelierHeading(one.model, dot: one.color)
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 96), spacing: 10, alignment: .top)], alignment: .leading, spacing: 10) {
                    ForEach(data.entries.filter { $0.model == one.model }.sorted { Atelier.effortRank($0.effort) < Atelier.effortRank($1.effort) }) { e in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(Atelier.effortLabel(e.effort).lowercased()).font(.caption).foregroundStyle(Color.muted)
                            Text(AtelierBenchFormat.index(e.aaIndex)).font(.title2.weight(.bold).monospacedDigit())
                            Text(value(e)).font(.caption.monospacedDigit()).foregroundStyle(Color.muted).lineLimit(1).minimumScaleFactor(0.8)
                        }
                        .atelierCard(padding: 12)
                        .accessibilityElement(children: .combine)
                    }
                }
            }
        }
    }

    private func value(_ e: AtelierBenchmark) -> String {
        switch axis {
        case .cost: AtelierBenchFormat.dollars(e.costPerTaskUsd)
        case .speed: AtelierBenchFormat.speed(e.speedTps)
        case .price: AtelierBenchFormat.dollars(e.priceOutPerM)
        }
    }

    private func chart(_ series: [AtelierBenchSeries]) -> some View {
        let xs = series.flatMap { $0.points.map(\.x) }
        let ys = series.flatMap { $0.points.map(\.y) }
        let (x0, x1) = (xs.min() ?? 1, xs.max() ?? 10)
        let (y0, y1) = (ys.min() ?? 0, ys.max() ?? 100)
        let margin: Double = max(5, (x1 - x0) * 0.1)
        let low: Double = axis.log ? x0 / 1.4 : max(0, x0 - margin)
        let high: Double = axis.log ? x1 * 1.4 : x1 + margin
        let xDomain: ClosedRange<Double> = low...high
        return Chart {
            ForEach(series) { one in
                ForEach(one.points) { p in
                    LineMark(x: .value(axis.title, p.x), y: .value("Intelligence Index", p.y), series: .value("Modèle", one.model))
                        .foregroundStyle(one.color)
                    PointMark(x: .value(axis.title, p.x), y: .value("Intelligence Index", p.y))
                        .foregroundStyle(one.color)
                        .annotation(position: .top, spacing: 4, overflowResolution: .init(x: .fit, y: .fit)) {
                            if p.id == one.points.last?.id { Text(one.model).font(.caption2.weight(.semibold)).foregroundStyle(Color.ink) }
                        }
                }
            }
        }
        .chartXScale(domain: xDomain, type: axis.log ? .log : .linear)
        .chartYScale(domain: max(0, y0 - 5)...(y1 + 5))
        .frame(height: 250)
    }
}

/// Les modèles à garder dans le classement : aucun coché veut dire tous.
private struct AtelierModelPicker: View {
    let names: [String]
    @Binding var models: Set<String>
    /// « Tous » : aucun coché veut alors dire tous. Le comparateur, lui, ne montre que les cochés.
    var all = true
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        CompactSheet(
            title: "Modèles",
            expandable: true,
            maxCompactHeight: 420,
            trailing: {
                Button(models.isEmpty ? "OK" : "OK (\(models.count))") { dismiss() }
                    .buttonStyle(CompactHeaderPill())
            }
        ) {
            VStack(spacing: 3) {
                if all {
                    CompactCheckLine(name: "Tous les modèles", checked: models.isEmpty) { models = [] }
                }
                ForEach(names, id: \.self) { model in
                    CompactCheckLine(name: model, checked: models.contains(model)) {
                        if models.contains(model) { models.remove(model) } else { models.insert(model) }
                    }
                }
            }
        }
    }
}
