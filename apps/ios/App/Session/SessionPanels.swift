// Ce qu'on consulte d'une session depuis son fil : suivi, fichiers, modifications, terminal, contexte.
import HudKit
import SwiftUI

enum SessionPanel: String, Identifiable {
    case follow, files, changes, terminal, context, settings, export, remote, clear, restart, close
    var id: String { rawValue }

    /// Une simple décision n'a pas besoin de tout l'écran.
    var small: Bool { self == .export || self == .remote || self == .close || self == .clear || self == .restart }
}

/// Les entrées ajoutées au menu « … » d'un fil.
struct SessionPanelMenu: View {
    let sessionId: String
    @Binding var panel: SessionPanel?
    @Environment(Store.self) private var store

    var body: some View {
        let session = store.session(sessionId)
        Button("Suivi", systemImage: "list.bullet.clipboard") { panel = .follow }
        if session?.kind != "chat" {
            Button("Fichiers", systemImage: "folder") { panel = .files }
            Button("Fichiers modifiés", systemImage: "plus.forwardslash.minus") { panel = .changes }
            Button("Terminal", systemImage: "terminal") { panel = .terminal }
        }
        Button("Contexte", systemImage: "chart.pie") { panel = .context }
        Menu("Session", systemImage: "slider.horizontal.3") {
            Button("Réglages de la session", systemImage: "gearshape") { panel = .settings }
            if session?.provider == "claude" {
                Button("Accès à distance (Claude)", systemImage: "antenna.radiowaves.left.and.right") { panel = .remote }
            }
            let paused = store.queue(sessionId).paused
            Button(paused ? "Reprendre la file d'attente" : "Mettre la file d'attente en pause", systemImage: paused ? "play" : "pause") {
                store.queuePause(sessionId, !paused)
            }
            Button("Exporter la conversation", systemImage: "square.and.arrow.up") { panel = .export }
            Button("Vider la conversation", systemImage: "eraser") { panel = .clear }
            if session?.kind != "chat" { Button("Redémarrer l'agent", systemImage: "arrow.clockwise") { panel = .restart } }
            Button("Fermer la session", systemImage: "xmark.circle", role: .destructive) { panel = .close }
        }
    }
}

struct SessionPanelView: View {
    let sessionId: String
    let panel: SessionPanel
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        if panel.small {
            content
        } else {
            NavigationStack {
                content
                    .environment(\.closePanel, { dismiss() })
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Fermer", systemImage: "xmark") { dismiss() }.fontWeight(.light).foregroundStyle(Color.ink) } }
            }
            .presentationDetents([.large])
            .presentationDragIndicator(.visible)
            .presentationBackground(Color.ground)
            // Faire défiler le terminal ne doit pas emporter la feuille.
            .interactiveDismissDisabled(panel == .terminal)
        }
    }

    @ViewBuilder private var content: some View {
        switch panel {
        case .follow: SessionFollowView(sessionId: sessionId)
        case .files: SessionFilesView(sessionId: sessionId)
        case .changes: SessionChangesView(sessionId: sessionId)
        case .terminal: SessionTerminalView(sessionId: sessionId)
        case .context: SessionContextView(sessionId: sessionId)
        case .settings: SessionSettingsView(sessionId: sessionId)
        case .export: SessionExportView(sessionId: sessionId)
        case .remote: SessionRemoteView(sessionId: sessionId)
        case .clear: SessionClearView(sessionId: sessionId)
        case .restart: SessionRestartView(sessionId: sessionId)
        case .close: SessionCloseView(sessionId: sessionId)
        }
    }
}

// ── ce que les écrans d'une session partagent ──

/// Le message à montrer : un service d'une version d'avant le dit proprement.
func sessionSay(_ error: Error) -> String {
    if let e = error as? HudError, e.status == 404, e.localizedDescription == "inconnu" {
        return "Le HUD qui tourne sur le Mac ne sait pas encore faire cela : il le saura à sa prochaine relance."
    }
    return error.localizedDescription
}

/// Un chargement raté : ce qui s'est passé, et de quoi réessayer.
struct SessionRetry: View {
    let message: String
    let retry: () -> Void

    var body: some View {
        VStack(spacing: 14) {
            Text(message).font(.subheadline).foregroundStyle(Color.muted).multilineTextAlignment(.center)
            Button("Réessayer", action: retry).buttonStyle(SecondaryButton()).frame(maxWidth: 200)
        }
        .padding(24)
        .frame(maxWidth: .infinity)
    }
}

extension View {
    /// Une feuille cache les alertes de l'app : un geste raté se dit dans l'écran qui l'a lancé.
    func sessionAlert(_ message: Binding<String?>) -> some View {
        alert(message.wrappedValue ?? "", isPresented: Binding(get: { message.wrappedValue != nil }, set: { if !$0 { message.wrappedValue = nil } })) {
            Button("OK", role: .cancel) {}
        }
    }

    func sessionList() -> some View { modifier(SessionListGround()) }
}

extension EnvironmentValues {
    /// Le fond sous un panneau de session : la colonne de l'iPad a celui de la barre.
    @Entry var sessionGround = Color.ground
    /// Referme la feuille d'une session pour revenir à la saisie ; absent dans la colonne de l'iPad, où elle se voit déjà.
    @Entry var closePanel: (@MainActor () -> Void)?
}

private struct SessionListGround: ViewModifier {
    @Environment(\.sessionGround) private var ground

    func body(content: Content) -> some View {
        content.listSectionSpacing(.compact).scrollContentBackground(.hidden).background(ground)
    }
}
