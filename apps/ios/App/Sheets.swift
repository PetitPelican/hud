// Les feuilles du bas : cadre compact unique (CompactSheet) + modèle, autorisation, consommation.
import HudKit
import SwiftUI

/// Rouge destructif franc (#DC2626), lisible avec texte blanc en sombre comme en clair (Designer, 26/12).
let compactDestructiveRed = Color(red: 0.863, green: 0.149, blue: 0.149)

/// Surface rouge très douce pour un bloc destructif ou d'alerte dans une feuille compacte.
func compactDangerSurface(_ scheme: ColorScheme) -> Color {
    Color.bad.opacity(scheme == .dark ? 0.12 : 0.08)
}

/// Cadre compact des feuilles du bas (Designer, 26/12) :
/// en-tête sur une ligne (~54 pt, titre à gauche, fermer rond 28 pt à droite),
/// hauteur ajustée au contenu (et centrée 376 pt sur iPad).
struct CompactSheet<Leading: View, Trailing: View, Content: View>: View {
    let title: String
    /// Permet à une liste potentiellement longue de s'agrandir jusqu'à `.large`.
    var expandable = false
    /// Hauteur initiale maximale quand `expandable` est actif.
    var maxCompactHeight: CGFloat = 460
    /// Marges horizontales du corps (12 pt par défaut pour les listes de lignes, 16 pt pour le texte).
    var horizontalPadding: CGFloat = 12
    @ViewBuilder var leading: Leading
    @ViewBuilder var trailing: Trailing
    @ViewBuilder var content: Content

    @Environment(\.dismiss) private var dismiss
    @Environment(\.horizontalSizeClass) private var sizeClass
    @State private var measuredHeight: CGFloat = 280

    init(
        title: String,
        expandable: Bool = false,
        maxCompactHeight: CGFloat = 460,
        horizontalPadding: CGFloat = 12,
        @ViewBuilder leading: () -> Leading = { EmptyView() },
        @ViewBuilder trailing: () -> Trailing = { EmptyView() },
        @ViewBuilder content: () -> Content
    ) {
        self.title = title
        self.expandable = expandable
        self.maxCompactHeight = maxCompactHeight
        self.horizontalPadding = horizontalPadding
        self.leading = leading()
        self.trailing = trailing()
        self.content = content()
    }

    private var detents: Set<PresentationDetent> {
        let h = max(140, measuredHeight)
        if expandable {
            return [.height(min(h, maxCompactHeight)), .large]
        }
        // Plafond avec .large si Dynamic Type agrandi dépasse 620 pt.
        return h > 620 ? [.height(620), .large] : [.height(h)]
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                leading
                Text(title)
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundStyle(Color.ink)
                    .lineLimit(1)
                Spacer(minLength: 8)
                trailing
                Button { dismiss() } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 11, weight: .light))
                        .foregroundStyle(Color.muted)
                        .frame(width: 28, height: 28)
                        .background(Color.raised, in: .circle)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Fermer")
            }
            .padding(.horizontal, 16)
            .padding(.top, 14)
            .padding(.bottom, 10)

            ScrollView(.vertical, showsIndicators: false) {
                VStack(alignment: .leading, spacing: 0) {
                    content
                }
                .padding(.horizontal, horizontalPadding)
                .padding(.bottom, 22)
                .frame(maxWidth: .infinity, alignment: .leading)
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { bodyH in
                    // 54 pt d'en-tête + hauteur réelle du corps
                    measuredHeight = ceil(bodyH) + 54
                }
            }
            .scrollBounceBehavior(.basedOnSize)
        }
        .frame(maxWidth: sizeClass == .regular ? 376 : .infinity, alignment: .top)
        // Sur iPad la feuille prend la hauteur idéale du contenu : sans elle, le bas d'une feuille à champ est rogné.
        .frame(idealHeight: measuredHeight)
        .background(Color.ground)
        .presentationDetents(detents)
        .presentationDragIndicator(sizeClass == .regular ? .hidden : .visible)
        .presentationBackground(Color.ground)
        .presentationSizing(.fitted)
    }
}

/// Bouton d'action compact (36–40 pt) pour les feuilles du bas (Annuler / Activer / Compacter…).
struct CompactActionButton: ButtonStyle {
    enum Kind { case primary, secondary, destructive }
    var kind: Kind = .secondary
    var height: CGFloat = 38
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        let fg: Color = switch kind {
        case .primary: Color.ground
        case .secondary: Color.ink
        case .destructive: Color.white
        }
        let bg: Color = switch kind {
        case .primary: Color.ink
        case .secondary: Color.raised
        case .destructive: compactDestructiveRed
        }
        configuration.label
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(fg)
            .frame(maxWidth: .infinity)
            .frame(height: height)
            .padding(.horizontal, 14)
            .background(bg, in: .capsule)
            .opacity(!enabled ? 0.35 : configuration.isPressed ? 0.75 : 1)
    }
}

/// Bouton pilule 28 pt dans l'en-tête d'une feuille compacte (ex. « OK (3) », « Ajouter »).
struct CompactHeaderPill: ButtonStyle {
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.footnote.weight(.semibold))
            .foregroundStyle(Color.ground)
            .frame(height: 28)
            .padding(.horizontal, 12)
            .background(Color.ink, in: .capsule)
            .opacity(!enabled ? 0.35 : configuration.isPressed ? 0.75 : 1)
    }
}

/// Bouton rond 28 pt dans l'en-tête d'une feuille compacte (ex. Actualiser).
struct CompactHeaderIcon: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 12, weight: .medium))
            .foregroundStyle(Color.muted)
            .frame(width: 28, height: 28)
            .background(Color.raised, in: .circle)
            .opacity(configuration.isPressed ? 0.7 : 1)
    }
}

/// Ligne d'option compacte hors `List` (Designer, 26/12) : aucun trait séparateur, fond doux quand active.
struct CompactCheckLine: View {
    let name: String
    var hint: String?
    let checked: Bool
    let pick: () -> Void

    var body: some View {
        Button(action: pick) {
            HStack(spacing: 10) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(name)
                        .font(.system(size: 15, weight: checked ? .semibold : .medium))
                        .foregroundStyle(Color.ink)
                        .lineLimit(1)
                    if let hint, !hint.isEmpty {
                        Text(hint)
                            .font(.system(size: 12.5))
                            .foregroundStyle(Color.muted)
                            .lineLimit(1)
                    }
                }
                Spacer(minLength: 8)
                if checked {
                    Image(systemName: "checkmark")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(Color.accentText)
                }
            }
            .padding(.vertical, 9)
            .padding(.horizontal, 12)
            .background(checked ? Color.card : .clear, in: .rect(cornerRadius: 13))
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(checked ? .isSelected : [])
    }
}

struct SheetFrame<Content: View>: View {
    let title: String
    @ViewBuilder var content: Content
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            content
                .navigationTitle(title)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Fermer", systemImage: "xmark") { dismiss() }.foregroundStyle(Color.ink) } }
        }
        .presentationDragIndicator(.visible)
    }
}

/// Une ligne à cocher : le nom, une courte explication, la coche ambre.
struct CheckLine: View {
    let name: String
    var hint: String?
    let checked: Bool
    let pick: () -> Void

    var body: some View {
        Button(action: pick) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text(name)
                    if let hint { Text(hint).font(.footnote).foregroundStyle(Color.muted).lineLimit(2) }
                }
                Spacer()
                if checked { Image(systemName: "checkmark").foregroundStyle(Color.accentText) }
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(checked ? .isSelected : [])
    }
}

// ── Famille 2 : Modèle (sélecteur Agent + 4 modèles + Effort en place + Autres modèles en place) ──

struct ModelSheet: View {
    let sessionId: String
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var showingOthers = false
    @State private var switchingTo: String?

    var body: some View {
        let session = store.session(sessionId)
        let m = Labels.models(session?.models ?? [], current: session?.model)
        let others = Array(m.list.dropFirst(4))

        CompactSheet(
            title: showingOthers ? "Autres modèles" : "Modèle",
            expandable: showingOthers,
            leading: {
                if showingOthers {
                    Button { withAnimation(.snappy) { showingOthers = false } } label: {
                        Image(systemName: "chevron.left")
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(Color.ink)
                            .frame(width: 28, height: 28)
                            .background(Color.raised, in: .circle)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Retour")
                }
            }
        ) {
            if showingOthers {
                VStack(spacing: 3) {
                    ForEach(others) { line($0, checked: m.checked) }
                }
            } else {
                VStack(alignment: .leading, spacing: 10) {
                    if let session, session.kind != "chat" {
                        agentSegment(session)
                    }
                    VStack(spacing: 3) {
                        ForEach(m.list.prefix(4)) { line($0, checked: m.checked) }
                    }
                    ForEach(session?.options ?? []) { option in
                        optionControl(option)
                    }
                    if !others.isEmpty {
                        Button { withAnimation(.snappy) { showingOthers = true } } label: {
                            HStack {
                                Text("Autres modèles")
                                    .font(.system(size: 14, weight: .medium))
                                    .foregroundStyle(Color.muted)
                                Spacer()
                                Text("\(others.count)")
                                    .font(.footnote.monospacedDigit())
                                    .foregroundStyle(Color.muted)
                                Image(systemName: "chevron.right")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(Color.muted)
                            }
                            .padding(.vertical, 9)
                            .padding(.horizontal, 12)
                            .contentShape(.rect)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
    }

    private func agentSegment(_ session: Session) -> some View {
        HStack(spacing: 4) {
            ForEach(Engines.all.filter { $0 == session.provider || Engines.offered(store.engines).contains($0) }, id: \.self) { id in
                let active = id == session.provider
                Button {
                    guard !active, switchingTo == nil else { return }
                    switchingTo = id
                    Task {
                        await store.switchAgent(sessionId, to: id)
                        switchingTo = nil
                        dismiss()
                    }
                } label: {
                    HStack(spacing: 6) {
                        AgentLogo(provider: id, size: 13)
                        Text(providerName(id))
                            .lineLimit(1).minimumScaleFactor(0.8)
                            .font(.system(size: 14, weight: active ? .semibold : .medium))
                            .foregroundStyle(active ? Color.ink : Color.muted)
                    }
                    .frame(maxWidth: .infinity)
                    .frame(height: 30)
                    .background(active ? Color.raised : .clear, in: .rect(cornerRadius: 9))
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .disabled(switchingTo != nil)
                .accessibilityAddTraits(active ? .isSelected : [])
            }
        }
        .padding(3)
        .background(Color.card, in: .rect(cornerRadius: 12))
        .padding(.horizontal, 4)
    }

    @ViewBuilder
    private func optionControl(_ option: Setting) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(Labels.isEffort(option) ? "Effort de réflexion" : option.name)
                .font(.caption.weight(.medium))
                .foregroundStyle(Color.muted)
                .padding(.horizontal, 12)
            HStack(spacing: 3) {
                ForEach(option.choices) { choice in
                    let active = choice.id == option.value
                    Button {
                        store.setOption(sessionId, option.id, choice.id)
                    } label: {
                        Text(Labels.choice(choice))
                            .font(.system(size: 13, weight: active ? .semibold : .medium))
                            .foregroundStyle(active ? Color.ink : Color.muted)
                            .lineLimit(1)
                            .minimumScaleFactor(0.85)
                            .frame(maxWidth: .infinity)
                            .frame(height: 30)
                            .background(active ? Color.raised : .clear, in: .rect(cornerRadius: 8))
                            .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(active ? .isSelected : [])
                }
            }
            .padding(3)
            .background(Color.card, in: .rect(cornerRadius: 11))
            .padding(.horizontal, 4)
        }
        .padding(.top, 2)
    }

    private func line(_ model: Named, checked: String?) -> some View {
        CompactCheckLine(name: model.name, hint: Labels.hint(model), checked: model.id == checked) {
            store.setModel(sessionId, model.id)
            dismiss()
        }
    }
}

// ── Famille 1 : Autorisation (4 modes serrés + carte destructive rouge + confirmation en place) ──

struct ModeSheet: View {
    let sessionId: String
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme
    @State private var confirming: Named?

    var body: some View {
        let session = store.session(sessionId)
        let modes = session?.modes ?? []
        let safe = modes.filter { !Labels.dangerous($0.id) }
        let danger = modes.filter { Labels.dangerous($0.id) }

        CompactSheet(title: "Autorisation") {
            VStack(spacing: 3) {
                ForEach(safe) { m in
                    CompactCheckLine(name: Labels.mode(m).name, hint: Labels.mode(m).hint, checked: m.id == session?.mode) {
                        pick(m)
                    }
                }
            }
            if !danger.isEmpty {
                VStack(spacing: 8) {
                    ForEach(danger) { m in
                        dangerCard(m, active: m.id == session?.mode)
                    }
                }
                .padding(.top, 10)
            }
        }
    }

    @ViewBuilder
    private func dangerCard(_ m: Named, active: Bool) -> some View {
        let isConfirming = confirming?.id == m.id
        VStack(alignment: .leading, spacing: 10) {
            if isConfirming {
                VStack(alignment: .leading, spacing: 3) {
                    Text("Tout exécuter sans confirmation ?")
                        .font(.system(size: 14.5, weight: .semibold))
                        .foregroundStyle(Color.bad)
                    Text("L'agent modifie les fichiers et lance les commandes sans demander.")
                        .font(.system(size: 12.5))
                        .foregroundStyle(Color.muted)
                        .fixedSize(horizontal: false, vertical: true)
                }
                HStack(spacing: 8) {
                    Button("Annuler") { withAnimation(.snappy) { confirming = nil } }
                        .buttonStyle(CompactActionButton(kind: .secondary, height: 36))
                    Button("Activer") { pick(m) }
                        .buttonStyle(CompactActionButton(kind: .destructive, height: 36))
                }
            } else {
                Button {
                    if active { dismiss() }
                    else { withAnimation(.snappy) { confirming = m } }
                } label: {
                    HStack(spacing: 10) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(Labels.mode(m).name)
                                .font(.system(size: 15, weight: .semibold))
                                .foregroundStyle(Color.bad)
                            Text("Exécute tout sans confirmation")
                                .font(.system(size: 12.5))
                                .foregroundStyle(Color.bad.opacity(0.85))
                                .lineLimit(1)
                        }
                        Spacer(minLength: 8)
                        Image(systemName: active ? "checkmark" : "exclamationmark.triangle.fill")
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundStyle(Color.bad)
                    }
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(active ? .isSelected : [])
            }
        }
        .padding(.vertical, 10)
        .padding(.horizontal, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(compactDangerSurface(scheme), in: .rect(cornerRadius: 13))
    }

    private func pick(_ m: Named) {
        store.setMode(sessionId, m.id)
        dismiss()
    }
}

// ── Famille 3 : Consommation (en-tête avec Actualiser + carte unique regroupant 5h, Semaine, Contexte) ──

struct SessionUsageSheet: View {
    let sessionId: String
    let context: Double?
    var seed: PlanUsage?
    @State private var refreshTick = 0
    @State private var reading = false

    var body: some View {
        CompactSheet(
            title: "Consommation",
            horizontalPadding: 16,
            trailing: {
                Button { refreshTick += 1 } label: {
                    if reading { ProgressView().controlSize(.mini) }
                    else { Image(systemName: "arrow.clockwise") }
                }
                .buttonStyle(CompactHeaderIcon())
                .disabled(reading)
                .accessibilityLabel("Actualiser")
            }
        ) {
            SessionUsageView(sessionId: sessionId, context: context, seed: seed, compact: true, refreshTick: refreshTick, externalReading: $reading)
        }
    }
}
