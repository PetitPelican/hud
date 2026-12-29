// Ce que les pages de l'atelier partagent : la lecture du harnais, l'attente, les pastilles, la jauge, la lecture d'un fichier.
import HudKit
import SwiftUI

/// Le harnais lu une fois pour toutes les pages de l'onglet.
@MainActor @Observable
final class AtelierModel {
    var overview: AtelierOverview?
    /// Le relevé des bancs d'essai : l'accueil en montre les trois premiers, ou rien.
    var bench: AtelierBenchmarks?
    var error: String?

    func load(_ client: HudClient?) async {
        guard let client else { return }
        do {
            overview = try await client.atelierOverview()
            error = nil
        } catch {
            if !Task.isCancelled { self.error = error.localizedDescription }
        }
        if let read = try? await client.atelierBenchmarks() { bench = read }
    }
}

// ── les trois familles ──

/// L'atelier suit la DA monochrome de HUD : gris nuit, cartes neutres, ambre uniquement pour agir ou bloquer.
enum AtelierFamily {
    case agents, guides, upkeep

    var color: Color { Color.ink }

    var title: String {
        switch self {
        case .agents: "Piloter les agents"
        case .guides: "Règles et savoir-faire"
        case .upkeep: "Veille et entretien"
        }
    }
}

extension EnvironmentValues {
    @Entry var atelierFamily = AtelierFamily.agents
}

extension Color {
    /// Ce qui est là sans compter : un chevron, une barre qui n'est pas la première.
    static let faint = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? UIColor(white: 0.34, alpha: 1) : UIColor(white: 0.72, alpha: 1) })
}

// ── les cases ──

extension View {
    /// Une case pleine sur le fond, sans trait.
    func atelierCard(_ fill: Color = Color.card, padding: CGFloat = 16) -> some View {
        self.padding(padding).frame(maxWidth: .infinity, alignment: .leading).background(fill, in: .rect(cornerRadius: 22))
    }

    /// La mise en page commune des sous-pages : titre en ligne, sans la barre d'onglets, à la couleur de la famille.
    func atelierPage(_ title: String, _ family: AtelierFamily) -> some View {
        background(Color.ground)
            .ground()
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar(.hidden, for: .tabBar)
            .environment(\.atelierFamily, family)
    }
}

/// Une case qu'on touche.
struct AtelierCardStyle: ButtonStyle {
    var fill = Color.card
    var padding: CGFloat = 16
    var fillHeight = false

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .foregroundStyle(Color.ink)
            .padding(padding)
            .frame(maxWidth: .infinity, maxHeight: fillHeight ? .infinity : nil, alignment: .topLeading)
            .background(configuration.isPressed ? Color.raised : fill, in: .rect(cornerRadius: 22))
            .contentShape(.rect(cornerRadius: 22))
    }
}

/// Le corps d'une page : des cases les unes sous les autres, à largeur lisible sur iPad.
struct AtelierScroll<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 10) { content }
                .padding(.horizontal, 16).padding(.top, 4).padding(.bottom, 24)
                .frame(maxWidth: 880)
                .frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
    }
}

/// Une colonne sur iPhone, deux ou trois là où la place le permet.
struct AtelierGrid<Content: View>: View {
    var minimum: CGFloat = 340
    @ViewBuilder let content: Content

    var body: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: minimum), spacing: 10, alignment: .top)], alignment: .leading, spacing: 10) { content }
    }
}

/// Le titre d'une section, sobre et gris (DA Atelier v2).
struct AtelierHeading: View {
    let title: String
    var detail: String?
    var number: Int?
    var dot: Color?

    init(_ title: String, _ detail: String? = nil, number: Int? = nil, dot: Color? = nil) {
        self.title = title
        self.detail = detail
        self.number = number
        self.dot = dot
    }

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            if let number {
                Text("\(number)").font(.caption.weight(.semibold)).padding(.horizontal, 8).padding(.vertical, 2).background(Color.raised, in: .capsule)
            }
            Text(title).font(.subheadline.weight(.medium)).foregroundStyle(Color.muted)
            Spacer(minLength: 8)
            if let detail { Text(detail).font(.caption).foregroundStyle(Color.muted) }
        }
        .padding(.top, 14).padding(.bottom, 2)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }
}

/// Une phrase courte d'intention en tête d'une sous-page de l'Atelier.
struct AtelierIntro: View {
    let text: String
    init(_ text: String) { self.text = text }
    var body: some View {
        Text(text)
            .font(.subheadline)
            .foregroundStyle(Color.muted)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.bottom, 4)
    }
}

/// Un groupe de lignes neutres dans une carte unique, sans traits séparateurs (DA Atelier v2).
struct AtelierGroup<Content: View>: View {
    @ViewBuilder let content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 0) { content }
            .padding(.vertical, 4)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.card, in: .rect(cornerRadius: 20))
    }
}

/// La recherche posée dans la page.
struct AtelierSearch: View {
    let prompt: String
    @Binding var text: String

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: "magnifyingglass").foregroundStyle(Color.muted).accessibilityHidden(true)
            TextField(prompt, text: $text).autocorrectionDisabled().submitLabel(.search)
            if !text.isEmpty {
                Button("Effacer", systemImage: "xmark.circle.fill") { text = "" }.labelStyle(.iconOnly).foregroundStyle(Color.muted).buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 16).frame(minHeight: 44)
        .background(Color.card, in: .capsule)
    }
}

/// Une icône ultra-légère monochrome dans un carré doux (DA Atelier v2).
struct AtelierIcon: View {
    let symbol: String
    var tint: Color?
    var size: CGFloat = 34

    var body: some View {
        Image(systemName: symbol)
            .font(.system(size: size * 0.46, weight: .light))
            .foregroundStyle(tint ?? Color.ink)
            .frame(width: size, height: size)
            .background(tint.map { $0.opacity(0.14) } ?? Color.raised, in: .rect(cornerRadius: size * 0.30))
            .accessibilityHidden(true)
    }
}

struct AtelierChevron: View {
    var body: some View {
        Image(systemName: "chevron.right").font(.footnote.weight(.medium)).foregroundStyle(Color.faint).accessibilityHidden(true)
    }
}

/// Les deux premières lettres d'un agent, et le point ambre de sa mémoire.
struct AtelierAvatar: View {
    let name: String
    var memory = false
    var size: CGFloat = 38
    var around = Color.card

    private var initials: String {
        let short = name.components(separatedBy: " · ").last ?? name
        return short.prefix(1).uppercased() + short.dropFirst().prefix(1)
    }

    var body: some View {
        Text(initials)
            .font(.system(size: size * 0.36, weight: .semibold))
            .lineLimit(1)
            .frame(width: size, height: size)
            .background(Color.raised, in: .circle)
            .overlay(alignment: .bottomTrailing) {
                if memory {
                    Circle().fill(Color.amber).frame(width: 11, height: 11)
                        .padding(2).background(around, in: .circle)
                        .offset(x: 3, y: 3)
                }
            }
            .accessibilityHidden(true)
    }
}

/// L'avancement d'un parcours, en anneau.
struct AtelierRing: View {
    let parcours: AtelierParcours

    var body: some View {
        ZStack {
            Circle().stroke(Color.raised, lineWidth: 4)
            Circle()
                .trim(from: 0, to: parcours.finished ? 1 : Double(parcours.done) / Double(max(1, parcours.total)))
                .stroke(parcours.finished ? Color.ok : Color.amber, style: .init(lineWidth: 4, lineCap: .round))
                .rotationEffect(.degrees(-90))
            if parcours.finished {
                Image(systemName: "checkmark").font(.footnote.weight(.semibold))
            } else {
                Text("\(parcours.done)/\(parcours.total)")
                    .font(.system(size: 11, weight: .semibold).monospacedDigit())
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                    .padding(.horizontal, 4)
            }
        }
        .frame(width: 42, height: 42)
        .padding(2)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(parcours.badge)
    }
}

/// Une barre en une ou plusieurs parts.
struct AtelierTrack: View {
    let parts: [(share: Double, color: Color)]
    var height: CGFloat = 8

    var body: some View {
        GeometryReader { g in
            let room = g.size.width - CGFloat(max(0, parts.count - 1)) * 2
            HStack(spacing: 2) {
                ForEach(Array(parts.enumerated()), id: \.offset) { _, part in
                    Rectangle().fill(part.color).frame(width: max(0, room * min(1, part.share)))
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.raised)
            .clipShape(.capsule)
        }
        .frame(height: height)
        .accessibilityHidden(true)
    }
}

/// Les étapes d'un chantier : un segment chacune, une barre quand il y en a trop.
struct AtelierSteps: View {
    let done: Int
    let total: Int
    var color = Color.amber

    var body: some View {
        if total > 12 {
            AtelierTrack(parts: [(Double(done) / Double(max(1, total)), color)])
        } else {
            HStack(spacing: 4) {
                ForEach(0..<max(1, total), id: \.self) { Capsule().fill($0 < done ? color : Color.raised).frame(height: 8) }
            }
            .accessibilityHidden(true)
        }
    }
}

/// Un fichier à lire : son nom, ce qu'il porte, sa longueur.
struct AtelierFileRow: View {
    let name: String
    var summary = ""
    var trailing: String?
    var symbol = "doc.text"
    var tint: Color?
    var shared = false

    var body: some View {
        HStack(spacing: 12) {
            if let tint {
                AtelierIcon(symbol: symbol, tint: tint)
            } else {
                Image(systemName: symbol).font(.title3.weight(.light)).frame(width: 26).accessibilityHidden(true)
            }
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(name).font(.body.weight(.semibold)).lineLimit(1)
                    if shared { AtelierTag(text: "équipe", color: Color.live) }
                }
                if !summary.isEmpty { Text(summary).font(.caption).foregroundStyle(Color.muted).lineLimit(2).multilineTextAlignment(.leading) }
            }
            Spacer(minLength: 6)
            if let trailing { Text(trailing).font(.caption).foregroundStyle(Color.muted).monospacedDigit() }
            AtelierChevron()
        }
    }
}

extension Atelier {
    /// Le nom d'un agent avec son équipe, une seule fois.
    static func fullName(_ agent: AtelierAgent) -> String {
        guard let team = team(agent.cwd), !agent.name.hasPrefix(team) else { return agent.name }
        return "\(team) · \(agent.name)"
    }

    /// Ce que les outils d'un agent coûtent à chaque message.
    static func cost(_ agent: AtelierAgent, _ harness: AtelierOverview) -> Int { max(0, harness.catalogTokens - agent.savedTokensEstimate) }
}

/// Le régime d'un agent, aux mêmes seuils que le Mac.
enum AtelierRegime: CaseIterable {
    case light, moderate, raw

    init(_ cost: Int) { self = cost <= 10000 ? .light : cost <= 22000 ? .moderate : .raw }

    var name: String {
        switch self {
        case .light: "Léger"
        case .moderate: "Modéré"
        case .raw: "Non filtré"
        }
    }

    var color: Color {
        switch self {
        case .light: .ok
        case .moderate: .amber
        case .raw: .bad
        }
    }
}

/// Un chargement : la roue, ou ce qui a raté avec « Réessayer ». Jamais un écran vide muet.
struct AtelierWaiting: View {
    var text = "Lecture du harnais…"
    var error: String?
    let retry: @MainActor () async -> Void

    var body: some View {
        Group {
            if let error {
                VStack(spacing: 12) {
                    Text(error).multilineTextAlignment(.center).foregroundStyle(Color.muted)
                    Button("Réessayer") { Task { await retry() } }.buttonStyle(SecondaryButton(wide: false))
                }
            } else {
                HStack(spacing: 10) {
                    Spinner()
                    Text(text).foregroundStyle(Color.muted)
                }
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 24)
    }
}

/// Les pages qui vivent du harnais : attente tant qu'il n'est pas lu, puis les cases.
struct AtelierHarnessPage<Content: View>: View {
    @ViewBuilder let content: (AtelierOverview) -> Content
    @Environment(AtelierModel.self) private var model
    @Environment(Store.self) private var store

    var body: some View {
        AtelierScroll {
            if let overview = model.overview {
                if let error = model.error { Text(error).font(.footnote).foregroundStyle(Color.bad) }
                content(overview)
            } else {
                AtelierWaiting(error: model.error) { await model.load(store.client) }
            }
        }
        .refreshable { await model.load(store.client) }
        .task { if model.overview == nil { await model.load(store.client) } }
    }
}

/// Une pastille : grise sans couleur, sinon la sienne.
struct AtelierTag: View {
    let text: String
    var color: Color?

    var body: some View {
        Text(text)
            .font(.caption.weight(.semibold))
            .foregroundStyle(color == Color.amber ? Color.accentText : color ?? Color.ink)
            .lineLimit(1)
            .padding(.horizontal, 9).padding(.vertical, 4)
            .background(color == Color.amber ? Color.amber.opacity(0.16) : Color.raised, in: .capsule)
    }
}

struct AtelierChip: Identifiable {
    let id: String
    let label: String
    var dot: Color?
}

/// Des pastilles à choisir, qui défilent de côté.
struct AtelierChips: View {
    let items: [AtelierChip]
    let selected: (String) -> Bool
    let pick: (String) -> Void

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(items) { item in
                    Button { pick(item.id) } label: {
                        HStack(spacing: 6) {
                            if let dot = item.dot { Circle().fill(dot).frame(width: 8, height: 8) }
                            Text(item.label)
                        }
                        .font(.subheadline)
                        .foregroundStyle(selected(item.id) ? Color.ground : Color.ink)
                        .padding(.horizontal, 13).frame(minHeight: 34)
                        .background(selected(item.id) ? Color.ink : Color.card, in: .capsule)
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(selected(item.id) ? .isSelected : [])
                }
            }
            .padding(.horizontal, 16)
        }
        .padding(.horizontal, -16)
    }
}

/// La jauge de jetons : verte, ambre puis rouge.
struct AtelierBar: View {
    let value: Int
    let max: Int
    let color: Color

    var body: some View { AtelierTrack(parts: [(Swift.max(0.03, Double(value) / Double(Swift.max(1, max))), color)]) }

    static func tint(_ tokens: Int) -> Color { tokens <= 8000 ? Color.ok : tokens <= 18000 ? .amber : Color.bad }
}

/// « Copier », puis « Copié ✓ » un instant.
struct AtelierCopyButton: View {
    var label = "Copier"
    var done = "Copié ✓"
    var iconOnly = false
    let text: String
    @State private var copied = false

    var body: some View {
        Button {
            UIPasteboard.general.string = text
            copied = true
            Task {
                try? await Task.sleep(for: .seconds(1.5))
                copied = false
            }
        } label: {
            if iconOnly {
                Image(systemName: copied ? "checkmark" : "doc.on.doc").frame(minWidth: 28, minHeight: 28)
            } else {
                Text(copied ? done : label)
            }
        }
        .accessibilityLabel(copied ? done : label)
    }
}

// ── le compte rendu d'un outil ──

struct AtelierResult: Identifiable {
    let id = UUID()
    let title: String
    let run: AtelierRun
}

struct AtelierOutput: View {
    let run: AtelierRun

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let error = run.error { Text(error).font(.footnote).foregroundStyle(Color.bad) }
            if !run.output.isEmpty {
                Text(run.output).font(.caption.monospaced()).textSelection(.enabled)
            } else if run.error == nil {
                Text("Aucune sortie.").font(.footnote).foregroundStyle(Color.muted)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct AtelierResultSheet: View {
    let result: AtelierResult

    var body: some View {
        SheetFrame(title: result.title) {
            ScrollView { AtelierOutput(run: result.run).padding(16) }
                .toolbar { ToolbarItem(placement: .primaryAction) { AtelierCopyButton(iconOnly: true, text: result.run.output) } }
        }
    }
}

// ── lire un fichier ──

/// Une consigne, une mémoire ou un script du Mac, en lecture seule.
struct AtelierReader: View {
    let title: String
    let path: String
    var meta: String?
    @Environment(Store.self) private var store
    @State private var doc: AtelierDoc?
    @State private var pieces: [String] = []
    @State private var error: String?
    @State private var source = false
    @State private var copied: String?

    private var markdown: Bool { path.lowercased().hasSuffix(".md") }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    if let meta { Text(meta) }
                    Text(path).font(.caption.monospaced()).textSelection(.enabled)
                }
                .font(.footnote).foregroundStyle(Color.muted)
                if markdown {
                    Picker("Affichage", selection: $source) {
                        Text("Aperçu").tag(false)
                        Text("Source").tag(true)
                    }
                    .pickerStyle(.segmented)
                }
                if let doc {
                    if doc.truncated { Text("Aperçu tronqué aux 64 premiers Ko.").font(.footnote).foregroundStyle(Color.accentText) }
                    LazyVStack(alignment: .leading, spacing: 12) {
                        ForEach(Array(pieces.enumerated()), id: \.offset) { _, piece in
                            if markdown && !source {
                                MarkdownView(text: piece)
                            } else {
                                Text(piece).font(.caption.monospaced()).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading)
                            }
                        }
                    }
                    .atelierCard()
                } else {
                    AtelierWaiting(text: "Lecture du fichier…", error: error) { await load() }
                }
            }
            .padding(16)
            .frame(maxWidth: 880)
            .frame(maxWidth: .infinity)
        }
        .background(Color.ground)
        .ground()
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .tabBar)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Menu("Copier", systemImage: copied == nil ? "doc.on.doc" : "checkmark") {
                    Button("Copier le texte") { copy(doc?.content ?? "", "Copié ✓") }.disabled(doc == nil)
                    Button("Copier le chemin") { copy(path, "Chemin copié ✓") }
                }
            }
        }
        .overlay(alignment: .bottom) {
            if let copied {
                Text(copied).font(.subheadline.weight(.semibold))
                    .padding(.horizontal, 16).padding(.vertical, 10)
                    .glassEffect(.regular, in: .capsule)
                    .padding(.bottom, 16)
            }
        }
        .task { if doc == nil { await load() } }
    }

    private func copy(_ text: String, _ said: String) {
        UIPasteboard.general.string = text
        copied = said
        Task {
            try? await Task.sleep(for: .seconds(1.5))
            copied = nil
        }
    }

    private func load() async {
        guard let client = store.client else { return }
        error = nil
        do {
            let read = try await client.atelierDoc(path: path)
            if read.ok {
                pieces = Atelier.chunks(read.content)
                doc = read
            } else {
                error = read.error ?? "Lecture impossible."
            }
        } catch {
            if !Task.isCancelled { self.error = error.localizedDescription }
        }
    }
}
