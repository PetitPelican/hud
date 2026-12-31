// L'accueil de l'atelier (v2) : DA HUD monochrome, 3 groupes orientés usage, 1 micro-ligne et 1 repère chiffré.
import HudKit
import SwiftUI

struct AtelierView: View {
    @Environment(Store.self) private var store
    @State private var model = AtelierModel()
    @State private var creating = false
    @State private var outcome: AtelierOutcome?

    var body: some View {
        NavigationStack {
            AtelierHome()
                .homeBar()
                .drawerButton()
                .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("Créer un agent", systemImage: "plus") { creating = true }.fontWeight(.light) } }
        }
        .environment(model)
        .fullScreenCover(isPresented: $creating, onDismiss: finish) {
            AtelierCreateView { outcome = $0 }.environment(model)
        }
    }

    /// Après la fermeture : l'alerte et l'ouverture de la session ne passent pas sous la feuille.
    private func finish() {
        guard let done = outcome else { return }
        outcome = nil
        if let id = done.open { store.open(id) }
        if let notice = done.notice { store.notice = notice }
        Task { await model.load(store.client) }
    }
}

/// Ce que la création laisse à faire une fois sa feuille fermée.
struct AtelierOutcome {
    var notice: String?
    var open: String?
}

/// Les groupes sobres de l'Atelier : 1 colonne sur iPhone, 2 colonnes équilibrées (860 pt max) sur iPad.
struct AtelierHome: View {
    @Environment(AtelierModel.self) private var model
    @Environment(Store.self) private var store
    @State private var width: CGFloat = 0

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                AtelierIntro("Gère tes agents, leurs règles et leur consommation.")
                if let overview = model.overview {
                    if !overview.outdated.isEmpty { lateBanner(overview) }
                } else {
                    AtelierWaiting(error: model.error) { await model.load(store.client) }
                }
                if width >= 660 {
                    HStack(alignment: .top, spacing: 16) {
                        VStack(alignment: .leading, spacing: 10) { piloter; entretien }
                            .frame(maxWidth: .infinity, alignment: .topLeading)
                        VStack(alignment: .leading, spacing: 10) { regles }
                            .frame(maxWidth: .infinity, alignment: .topLeading)
                    }
                } else {
                    piloter
                    regles
                    entretien
                }
            }
            .padding(.horizontal, 16).padding(.top, 2).padding(.bottom, 24)
            .frame(maxWidth: 860)
            .frame(maxWidth: .infinity)
        }
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
        .refreshable { await model.load(store.client) }
        .background(Color.ground)
        .ground()
        .navigationTitle("Atelier")
        .task { await model.load(store.client) }
    }

    // ── Bannière d'action ambre (seulement si agents en retard) ──

    private func lateBanner(_ overview: AtelierOverview) -> some View {
        let count = overview.outdated.count
        let title = count > 1 ? "\(count) agents à mettre à jour" : "1 agent à mettre à jour"
        return NavigationLink { AtelierUpdatesView() } label: {
            HStack(spacing: 12) {
                AtelierIcon(symbol: "arrow.triangle.2.circlepath", tint: .accentText)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(.subheadline.weight(.semibold)).foregroundStyle(Color.accentText)
                    Text("Aligner sur la dernière version du harnais").font(.caption).foregroundStyle(Color.muted).lineLimit(1)
                }
                Spacer(minLength: 6)
                AtelierChevron()
            }
            .padding(.horizontal, 14).padding(.vertical, 12)
            .background(Color.amber.opacity(0.10), in: .rect(cornerRadius: 18))
            .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color.amber.opacity(0.24), lineWidth: 1))
        }
        .buttonStyle(.plain)
    }

    // ── Section 1 — Piloter les agents ──

    @ViewBuilder private var piloter: some View {
        AtelierHeading("Piloter les agents")
        let live = store.sessions.filter { $0.archived != true && $0.kind != "chat" }
        let claudeCount = live.count { $0.provider == "claude" }
        let agyCount = live.count { $0.provider == "antigravity" }
        let codeCount = live.count { $0.provider == "opencode" }
        let agentsCount = model.overview?.agents.filter(\.hasClaudeMd).count
        let saved = model.overview?.agents.reduce(0) { $0 + $1.savedTokensEstimate } ?? 0

        AtelierGroup {
            row(symbol: "arrow.left.arrow.right", title: "Moteurs, modèles et effort", subtitle: "Moteur, modèle et effort en masse",
                accessibility: "Moteurs, modèles et effort, \(claudeCount) sur Claude, \(agyCount) sur Antigravity\(codeCount > 0 ? ", \(codeCount) sur OpenCode" : "")") {
                HStack(spacing: 6) {
                    HStack(spacing: 3) {
                        AgentLogo(provider: "claude", size: 12)
                        Text("\(claudeCount)").font(.subheadline.weight(.medium).monospacedDigit()).foregroundStyle(Color.ink)
                    }
                    HStack(spacing: 3) {
                        AgentLogo(provider: "antigravity", size: 12)
                        Text("\(agyCount)").font(.subheadline.weight(.medium).monospacedDigit()).foregroundStyle(Color.ink)
                    }
                    if codeCount > 0 {
                        HStack(spacing: 3) {
                            AgentLogo(provider: "opencode", size: 12)
                            Text("\(codeCount)").font(.subheadline.weight(.medium).monospacedDigit()).foregroundStyle(Color.ink)
                        }
                    }
                }
            } destination: {
                SubscriptionsView()
            }

            row(symbol: "person.2", title: "Agents et mémoire", subtitle: "Faits, todo et état de chacun") {
                if let agentsCount {
                    Text("\(agentsCount)").font(.subheadline.weight(.medium).monospacedDigit()).foregroundStyle(Color.ink)
                }
            } destination: {
                AtelierAgentsView()
            }

            row(symbol: "slider.horizontal.3", title: "Alléger le contexte", subtitle: "Couper les outils inutiles") {
                if saved > 0 {
                    Text("−\(Atelier.tokens(saved))").font(.subheadline.weight(.semibold).monospacedDigit()).foregroundStyle(Color.ok)
                }
            } destination: {
                AtelierFleetView()
            }

            row(symbol: "gauge.with.dots.needle.67percent", title: "Profils et contexte", subtitle: "Plafonds et auto-compactage") {
                EmptyView()
            } destination: {
                ContextSettings()
            }
        }
    }

    // ── Section 2 — Règles et savoir-faire ──

    @ViewBuilder private var regles: some View {
        AtelierHeading("Règles et savoir-faire")
        let hooks = model.overview?.hooks ?? []
        let blocking = hooks.filter { $0.kind == "block" }.count
        let toolsAndSkills = (model.overview?.tools.count ?? 0) + (model.overview?.skills.count ?? 0)

        AtelierGroup {
            row(symbol: "doc.text", title: "Consignes", subtitle: "Règles lues au démarrage") {
                Text("3 niveaux").font(.caption).foregroundStyle(Color.muted)
            } destination: {
                AtelierInstructionsView()
            }

            row(symbol: "shield", title: "Gardes", subtitle: "Bloque les erreurs avant action") {
                if model.overview != nil {
                    Text("\(blocking > 0 ? blocking : hooks.count)")
                        .font(.subheadline.weight(.semibold).monospacedDigit())
                        .foregroundStyle(blocking > 0 ? Color.accentText : Color.ink)
                }
            } destination: {
                AtelierHooksView()
            }

            row(symbol: "sparkles", title: "Savoir-faire et outils", subtitle: "Lancer une procédure guidée") {
                if model.overview != nil {
                    Text("\(toolsAndSkills)").font(.subheadline.weight(.medium).monospacedDigit()).foregroundStyle(Color.ink)
                }
            } destination: {
                AtelierCommandsView()
            }

            row(symbol: "cpu", title: "Agents et défauts", subtitle: "Réglages par défaut, rôles, agent à part") {
                EmptyView()
            } destination: {
                AtelierDefaultsView()
            }

            row(symbol: "puzzlepiece.extension", title: "Services branchés et extensions", subtitle: "Ce que tes agents peuvent utiliser") {
                EmptyView()
            } destination: {
                ExtrasSettings()
            }
        }
    }

    // ── Section 3 — Veille et entretien ──

    @ViewBuilder private var entretien: some View {
        AtelierHeading("Veille et entretien")
        let top = AtelierBenchFormat.best(model.bench?.entries ?? []).first
        let late = model.overview?.outdated.count

        AtelierGroup {
            row(symbol: "checkmark.seal", title: "Entretien", subtitle: "Santé et vérifications du harnais") {
                EmptyView()
            } destination: {
                AtelierChecksView()
            }

            row(symbol: "icloud.and.arrow.up", title: "Sauvegarde", subtitle: "Une copie de tes agents sur GitHub") {
                EmptyView()
            } destination: {
                AtelierBackupView()
            }

            row(symbol: "chart.bar", title: "Comparatif des modèles", subtitle: "Qualité et coût des modèles") {
                if let top {
                    Text(top.model).font(.caption).foregroundStyle(Color.muted).lineLimit(1)
                }
            } destination: {
                AtelierBenchmarksView()
            }

            row(symbol: "repeat", title: "Gestes répétés", subtitle: "Repérer ce qui s'automatise") {
                EmptyView()
            } destination: {
                AtelierRepetitionsView()
            }

            row(symbol: "chart.xyaxis.line", title: "Consommation de tokens", subtitle: "Jetons par agent, moteur et période") {
                EmptyView()
            } destination: {
                AtelierTokenStatsView()
            }

            row(symbol: "arrow.triangle.branch", title: "Dépôts Git", subtitle: "Dépôts suivis et branches") {
                EmptyView()
            } destination: {
                ReposSettings(close: {})
            }

            row(symbol: "square.and.arrow.down", title: "Importer et ranger", subtitle: "Sessions importées et sections") {
                EmptyView()
            } destination: {
                WorkspaceSettings()
            }

            row(symbol: "arrow.triangle.2.circlepath", title: "Mises à jour", subtitle: "Aligner la version du harnais") {
                if let late {
                    if late > 0 {
                        Text("\(late)").font(.subheadline.weight(.semibold).monospacedDigit()).foregroundStyle(Color.accentText)
                    } else {
                        Text("À jour").font(.caption.weight(.medium)).foregroundStyle(Color.ok)
                    }
                }
            } destination: {
                AtelierUpdatesView()
            }
        }
    }

    // ── Une ligne sobre dans un groupe ──

    private func row<Trailing: View, Destination: View>(
        symbol: String, title: String, subtitle: String, accessibility: String? = nil,
        @ViewBuilder trailing: () -> Trailing,
        @ViewBuilder destination: @escaping () -> Destination
    ) -> some View {
        NavigationLink(destination: destination) {
            HStack(spacing: 12) {
                AtelierIcon(symbol: symbol)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(.body.weight(.semibold)).foregroundStyle(Color.ink).lineLimit(1)
                    Text(subtitle).font(.caption).foregroundStyle(Color.muted).lineLimit(1)
                }
                Spacer(minLength: 8)
                trailing()
                AtelierChevron()
            }
            .padding(.horizontal, 14).padding(.vertical, 11)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(accessibility ?? "\(title), \(subtitle)")
    }
}
