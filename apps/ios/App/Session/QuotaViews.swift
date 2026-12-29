// Les quotas depuis l'accueil : un rond qui dit la limite la plus remplie de tous les comptes ;
// au toucher, la semaine et les 5 heures de chacun.
import HudKit
import SwiftUI

struct QuotaButton: View {
    @Environment(Store.self) private var store
    @State private var model = Memory.kept("comptes") { AccountsModel() }
    @State private var shown = false

    private func highest(for provider: String) -> Double? {
        model.book?.profiles
            .filter { $0.provider == provider }
            .compactMap { model.usage(of: $0) }
            .filter(\.available)
            .compactMap { $0.limits.headline?.used }
            .max()
    }

    var body: some View {
        let claude = highest(for: "claude")
        let gemini = highest(for: "antigravity")
        Button { shown = true } label: { DualQuotaRing(claude: claude, gemini: gemini) }
            .accessibilityLabel("Quotas")
            // Sur l'accueil on ne lit que ce que le service sait déjà : les relevés attendent l'ouverture.
            .task(id: "\(store.online) \(store.hostName ?? "")") {
                model = Memory.kept("comptes") { AccountsModel() }
                await model.loadProfiles(store.client)
                await model.loadUsage(store.client)
            }
            .sheet(isPresented: $shown) { QuotaSheet(model: model) }
    }
}

/// Deux demi-cercles symétriques : Claude en orange à gauche, Gemini / Antigravity en bleu à droite.
struct DualQuotaRing: View {
    let claude: Double?
    let gemini: Double?

    private static let claudeTone = Color.claudeTone
    private static let geminiTone = Color.live
    private static let start: CGFloat = 0.285
    private static let span: CGFloat = 0.43

    private var claudePart: CGFloat { CGFloat(min(1, max(0, (claude ?? 0) / 100))) }
    private var geminiPart: CGFloat { CGFloat(min(1, max(0, (gemini ?? 0) / 100))) }

    var body: some View {
        ZStack {
            // Demi-cercle gauche : Claude (orange), remplit de bas en haut.
            Circle()
                .trim(from: Self.start, to: Self.start + Self.span)
                .stroke(Self.claudeTone.opacity(0.22), style: .init(lineWidth: 2.6, lineCap: .round))
            if claudePart > 0 {
                Circle()
                    .trim(from: Self.start, to: Self.start + Self.span * claudePart)
                    .stroke(Self.claudeTone, style: .init(lineWidth: 2.6, lineCap: .round))
            }
            // Demi-cercle droit : Gemini / Antigravity (bleu), remplit de bas en haut en miroir.
            Circle()
                .trim(from: Self.start, to: Self.start + Self.span)
                .stroke(Self.geminiTone.opacity(0.22), style: .init(lineWidth: 2.6, lineCap: .round))
                .scaleEffect(x: -1, y: 1)
            if geminiPart > 0 {
                Circle()
                    .trim(from: Self.start, to: Self.start + Self.span * geminiPart)
                    .stroke(Self.geminiTone, style: .init(lineWidth: 2.6, lineCap: .round))
                    .scaleEffect(x: -1, y: 1)
            }
            // Pourcentages compacts au centre, chacun dans sa couleur.
            VStack(spacing: -1) {
                if let claude {
                    Text("\(Int(claude.rounded()))")
                        .font(.system(size: 8.5, weight: .semibold))
                        .monospacedDigit()
                        .foregroundStyle(Self.claudeTone)
                }
                if let gemini {
                    Text("\(Int(gemini.rounded()))")
                        .font(.system(size: 8.5, weight: .semibold))
                        .monospacedDigit()
                        .foregroundStyle(Self.geminiTone)
                }
            }
        }
        .frame(width: 28, height: 28)
        .accessibilityValue("Claude \(claude.map { "\(Int($0.rounded())) %" } ?? "inconnu"), Antigravity \(gemini.map { "\(Int($0.rounded())) %" } ?? "inconnu")")
    }
}

struct QuotaSheet: View {
    let model: AccountsModel
    @Environment(Store.self) private var store

    var body: some View {
        SheetFrame(title: "Quotas") {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    if let book = model.book {
                        let profiles = ["claude", "antigravity"].flatMap { provider in book.profiles.filter { $0.provider == provider } }
                        ForEach(profiles) { profile in
                            card(profile)
                        }
                    } else if let error = model.bookError {
                        SettingsRetry(message: error) { Task { await load() } }
                    } else {
                        SettingsWaiting(text: "Lecture des comptes…")
                    }
                }
                .padding(16)
            }
            .refreshable { await load(fresh: true) }
        }
        .task { await load() }
        .presentationDetents([.large])
    }

    private func card(_ profile: AccountProfile) -> some View {
        Group {
            if let usage = model.usage(of: profile) {
                PlanView(usage: usage, provider: profile.provider, account: model.name(of: profile), reading: model.readingProfile == profile.id, collapsible: true)
            } else {
                HStack(spacing: 8) {
                    AgentLogo(provider: profile.provider, size: 14)
                    Text(providerName(profile.provider) + " · compte " + model.name(of: profile)).lineLimit(1)
                    Spacer()
                    if model.readingProfile == profile.id { ProgressView().controlSize(.small) } else { Text("Pas encore relevé") }
                }
                .font(.subheadline).foregroundStyle(Color.muted)
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.card, in: .rect(cornerRadius: 14))
    }

    private func load(fresh: Bool = false) async {
        let client = store.client
        await model.loadAccounts(client)
        await model.loadProfiles(client)
        await model.loadUsage(client, fresh: fresh)
        await model.readAll(client, fresh: fresh)
    }
}
