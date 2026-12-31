// Le compte Claude d'un agent : sa marque dans la liste, ses limites et « Changer de compte » (web : CompteAgent).
import HudKit
import SwiftUI

/// La couleur d'un compte, par sa place dans la liste : ni orange, ni rouge, ni bleu, déjà pris.
func accountTint(_ id: String, _ profiles: [AccountProfile]) -> Color {
    let tints: [Color] = [.purple, .teal, .pink, .mint, .indigo, .brown]
    guard let i = profiles.filter({ $0.provider == "claude" }).firstIndex(where: { $0.id == id }) else { return .muted }
    return tints[i % tints.count]
}

/// Dans une liste : le rond et le nom court ; rien tant qu'un seul compte existe.
struct AccountMark: View {
    let session: Session
    @State private var model = Memory.kept("comptes") { AccountsModel() }

    var body: some View {
        let profiles = model.book?.profiles ?? []
        if let seen = Accounts.seen(session, among: profiles), seen.several {
            HStack(spacing: 4) {
                Circle().fill(accountTint(seen.id, profiles)).frame(width: 6, height: 6)
                Text(seen.next.map { "\(seen.name) → \($0)" } ?? seen.name)
                    .font(.caption).foregroundStyle(seen.next == nil ? Color.muted : Color.accentText).lineLimit(1)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Compte Claude \(seen.name)")
        }
    }
}

/// En tête de la consommation : le compte de l'agent, ce qui lui reste, et de quoi en changer.
struct SessionAccountBlock: View {
    let sessionId: String
    @Environment(Store.self) private var store
    @State private var model = Memory.kept("comptes") { AccountsModel() }
    @State private var failure: String?
    @State private var busy = false

    var body: some View {
        let session = store.session(sessionId)
        let profiles = model.book?.profiles ?? []
        Group {
            if let session, let seen = Accounts.seen(session, among: profiles) {
                VStack(alignment: .leading, spacing: 10) {
                    HStack(spacing: 8) {
                        Circle().fill(accountTint(seen.id, profiles)).frame(width: 8, height: 8).accessibilityHidden(true)
                        Text(seen.name).font(.subheadline.weight(.medium)).lineLimit(1)
                            .accessibilityLabel("Compte Claude \(seen.name)")
                        Spacer()
                        if session.outside != true && seen.several { change(session, seen, profiles) }
                    }
                    if let blocked = Accounts.blocked(model.book?.usages?[seen.id]) {
                        Text("\(blocked) : la limite a refusé un agent.").font(.footnote.weight(.medium)).foregroundStyle(Color.bad)
                    }
                    if let next = seen.next {
                        Text(Restart.blocked(session) == nil ? "Passera sur \(next) au redémarrage." : "Passera sur \(next) à la fin de ce qu'il fait.")
                            .font(.footnote).foregroundStyle(Color.accentText)
                        if Restart.blocked(session) == nil {
                            if let stops = Restart.stops(session) { Text(stops).font(.footnote).foregroundStyle(Color.muted) }
                            Button("Redémarrer maintenant") { run { _ = try await $0.sessionRestart(sessionId) } }
                                .buttonStyle(CompactActionButton(kind: .secondary, height: 38)).disabled(busy)
                        }
                    }
                    if session.outside == true {
                        Text("Ouvert dans un terminal ou l'app Claude, qui tient son compte : relance-le là-bas pour en changer.")
                            .font(.footnote).foregroundStyle(Color.muted)
                    }
                    if let failure { Text(failure).font(.footnote).foregroundStyle(Color.bad) }
                }
                .padding(14)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.card, in: .rect(cornerRadius: 16))
            }
        }
        .task { await model.loadProfiles(store.client) }
    }

    private func change(_ session: Session, _ seen: SeenAccount, _ profiles: [AccountProfile]) -> some View {
        Menu("Changer") {
            ForEach(profiles.filter { $0.provider == "claude" && $0.id != (session.accountNext?.id ?? seen.id) }) { p in
                let used = Accounts.gauges(model.book?.usages?[p.id]).map { "\($0.name) \($0.used) %" }.joined(separator: ", ")
                Button {
                    run { try await $0.chooseAccount(sessionId, p.id) }
                } label: {
                    Text(model.name(of: p))
                    if !used.isEmpty { Text(used) }
                }
            }
            if session.accountFixe == "choisi" {
                Button("Suivre le compte actif") { run { try await $0.chooseAccount(sessionId, nil) } }
            }
        }
        .font(.subheadline.weight(.medium)).foregroundStyle(Color.accentText).disabled(busy)
    }

    private func run(_ work: @escaping (HudClient) async throws -> Void) {
        guard let client = store.client else { return }
        busy = true
        Task {
            do {
                try await work(client)
                failure = nil
            } catch { failure = sessionSay(error) }
            busy = false
        }
    }
}

/// L'avis à 70 % puis 90 % de la limite de 5 h, posé en haut de l'écran.
struct UsageAlerts: View {
    @Environment(Store.self) private var store

    var body: some View {
        if let alert = store.usageAlert {
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Text(alert.compte).font(.subheadline.weight(.semibold)).lineLimit(1)
                    Spacer()
                    Text("\(Int(alert.utilise.rounded())) %").font(.subheadline.weight(.semibold).monospacedDigit())
                        .foregroundStyle(alert.seuil >= 90 ? Color.bad : Color.accentText)
                    Button("Fermer l'avis", systemImage: "xmark") { store.dismissAlert(alert) }
                        .labelStyle(.iconOnly).font(.footnote).foregroundStyle(Color.muted).buttonStyle(.plain)
                        .frame(width: 32, height: 32).contentShape(.rect)
                }
                Text("La limite de 5 h de ce compte a passé \(alert.seuil) %.").font(.footnote).foregroundStyle(Color.muted)
                ForEach(Array(alert.agents.enumerated()), id: \.offset) { _, a in
                    HStack {
                        Text(a.titre).font(.footnote).lineLimit(1)
                        Spacer()
                        Text(Atelier.tokens(Int(a.neufs))).font(.footnote.monospacedDigit()).foregroundStyle(Color.muted)
                    }
                }
            }
            .padding(.leading, 16).padding(.trailing, 8).padding(.vertical, 10)
            .background(Color.raised, in: .rect(cornerRadius: 16))
            .shadow(color: .black.opacity(0.25), radius: 12, y: 4)
            .padding(.horizontal, 12)
            .frame(maxWidth: 420)
            .transition(.move(edge: .top).combined(with: .opacity))
        }
    }
}
