// La consommation d'un coup d'œil : une barre et un chiffre par limite, une ligne d'alerte s'il y a lieu (25/12).
import HudKit
import SwiftUI

/// Le forfait d'un compte. Le même écran dans le rond d'une conversation et dans celui de l'accueil.
struct PlanView: View {
    let usage: PlanUsage
    let provider: String
    var account: String?
    var reading = false
    /// Dans la vue globale Quotas : replié par défaut sur la limite principale, dépliable au toucher.
    var collapsible = false
    var refresh: (() -> Void)?
    @State private var expanded = false

    var body: some View {
        VStack(alignment: .leading, spacing: collapsible ? 12 : 16) {
            if collapsible {
                Button { withAnimation(.snappy) { expanded.toggle() } } label: { head }
                    .buttonStyle(.plain)
            } else {
                head
            }
            if !usage.available {
                Text(usage.reason ?? "Consommation indisponible.").font(.subheadline).foregroundStyle(Color.muted)
            } else if collapsible {
                let main = headline
                if let main {
                    QuotaGauge(title: title(main), value: "\(Int(main.used.rounded())) %", used: main.used, passed: main.elapsed(),
                               note: main.quotaReset(), provider: provider)
                        .accessibilityElement(children: .combine)
                }
                if expanded {
                    if usage.limits.contains(where: { $0.used >= 100 || $0.quotaRunsOut() != nil }), let verdict = usage.limits.quotaVerdict() {
                        Label(verdict.title, systemImage: "exclamationmark.triangle.fill")
                            .font(.footnote.weight(.semibold)).foregroundStyle(Color.accentText)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    let rest = ordered.filter { $0 != main }
                    if !rest.isEmpty {
                        VStack(alignment: .leading, spacing: 12) {
                            ForEach(rest, id: \.self) { limit in
                                HStack(alignment: .top, spacing: 10) {
                                    BranchMark()
                                        .stroke(Color.muted.opacity(0.45), style: .init(lineWidth: 1.2, lineCap: .round, lineJoin: .round))
                                        .frame(width: 12, height: 18)
                                        .padding(.top, 2)
                                        .accessibilityHidden(true)
                                    QuotaGauge(title: title(limit), value: "\(Int(limit.used.rounded())) %", used: limit.used, passed: limit.elapsed(),
                                               note: limit.quotaReset(), provider: provider, compact: true)
                                        .accessibilityElement(children: .combine)
                                }
                            }
                        }
                        .padding(.leading, 4)
                    }
                }
            } else {
                // Rien à dire tant que tout tient : les barres suffisent.
                if usage.limits.contains(where: { $0.used >= 100 || $0.quotaRunsOut() != nil }), let verdict = usage.limits.quotaVerdict() {
                    Label(verdict.title, systemImage: "exclamationmark.triangle.fill")
                        .font(.subheadline.weight(.semibold)).foregroundStyle(Color.accentText)
                        .fixedSize(horizontal: false, vertical: true)
                }
                ForEach(ordered, id: \.self) { limit in
                    QuotaGauge(title: title(limit), value: "\(Int(limit.used.rounded())) %", used: limit.used, passed: limit.elapsed(),
                               note: limit.quotaReset(), provider: provider)
                        .accessibilityElement(children: .combine)
                }
            }
        }
    }

    private var headline: UsageLimit? { usage.limits.headline ?? ordered.first }

    /// Les 5 heures d'abord, puis la semaine, puis les limites à part.
    private var ordered: [UsageLimit] {
        let first = [usage.limits.first { $0.window == "session" }, usage.limits.mainWeek].compactMap { $0 }
        return first + usage.limits.filter { !first.contains($0) }
    }

    private func title(_ limit: UsageLimit) -> String {
        if limit == usage.limits.mainWeek { return "Semaine" }
        if limit.window == "session", limit == ordered.first { return "5 heures" }
        return limit.window == "week" ? limit.quotaName : limit.name
    }

    private var head: some View {
        HStack(spacing: 6) {
            AgentLogo(provider: provider, size: 14)
            Text([providerName(provider), account].compactMap { $0 }.joined(separator: " · ")).lineLimit(1)
            Spacer()
            // L'heure du relevé ne se dit que s'il a vieilli.
            if let at = usage.checkedAt, Date().timeIntervalSince1970 - at / 1000 > 1800 {
                Text("relevé à " + Date(timeIntervalSince1970: at / 1000).formatted(.dateTime.hour().minute().locale(Locale(identifier: "fr_FR"))))
                    .font(.footnote)
            }
            if reading {
                ProgressView().controlSize(.small)
            } else if let refresh {
                Button(action: refresh) { Image(systemName: "arrow.clockwise").frame(width: 30, height: 30).contentShape(.rect) }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Actualiser")
            } else if collapsible, usage.available, ordered.count > 1 || usage.limits.contains(where: { $0.used >= 100 || $0.quotaRunsOut() != nil }) {
                Image(systemName: expanded ? "chevron.up" : "chevron.down")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(Color.muted)
                    .accessibilityLabel(expanded ? "Replier" : "Déplier")
            }
        }
        .font(.subheadline).foregroundStyle(Color.muted)
        .contentShape(.rect)
    }
}

/// Petit connecteur « └ » pour les sous-limites dépliées d'un compte.
private struct BranchMark: Shape {
    func path(in r: CGRect) -> Path {
        Path { p in
            p.move(to: .init(x: r.minX + 2, y: r.minY))
            p.addLine(to: .init(x: r.minX + 2, y: r.midY + 1))
            p.addQuadCurve(to: .init(x: r.minX + 6, y: r.midY + 5), control: .init(x: r.minX + 2, y: r.midY + 5))
            p.addLine(to: .init(x: r.maxX, y: r.midY + 5))
        }
    }
}

/// Une limite : son nom, son chiffre, une barre. Le trait sur la barre dit où en est le temps : la barre qui le
/// dépasse va plus vite que la période.
struct QuotaGauge: View {
    let title: String
    let value: String
    var used: Double?
    var passed: Double?
    var note: String?
    var provider: String?
    var compact = false

    /// Couleur du fournisseur (orange Claude, bleu Gemini) ; rouge dès 90 % quand la limite approche ou est atteinte.
    private var tone: Color {
        if (used ?? 0) >= 90 { return .bad }
        if let provider { return Color.providerTone(provider) }
        return (used ?? 0) >= 70 ? .amber : .ok
    }

    var body: some View {
        VStack(alignment: .leading, spacing: compact ? 5 : 7) {
            HStack(alignment: .firstTextBaseline) {
                Text(title).font(compact ? .subheadline.weight(.medium) : .headline)
                Spacer()
                Text(value).font(used == nil ? .subheadline : (compact ? .subheadline.weight(.semibold) : .headline)).monospacedDigit()
                    .foregroundStyle(used == nil ? Color.muted : (used ?? 0) >= 90 ? Color.bad : Color.ink)
            }
            if let used {
                GeometryReader { geo in
                    ZStack(alignment: .leading) {
                        Capsule().fill(Color.raised)
                        if used > 0 { Capsule().fill(tone).frame(width: max(10, geo.size.width * min(100, used) / 100)) }
                        if let passed {
                            Capsule().fill(Color.ink).frame(width: 3, height: compact ? 14 : 18).offset(x: max(0, min(geo.size.width - 3, geo.size.width * passed - 1.5)))
                        }
                    }
                    .frame(height: compact ? 8 : 10).frame(maxHeight: .infinity)
                }
                .frame(height: compact ? 14 : 18)
                .accessibilityHidden(true)
            }
            if let note { Text(note).font(.footnote).foregroundStyle(Color.muted).monospacedDigit() }
        }
    }
}

/// Le rond d'une conversation : le forfait, puis ce que l'agent relit à chaque message.
struct SessionUsageView: View {
    let sessionId: String
    let context: Double?
    var seed: PlanUsage?
    /// Dans la feuille compacte iPhone : carte unique regroupant 5 h, Semaine et Contexte, actualisation dans l'en-tête.
    var compact = false
    var refreshTick = 0
    var externalReading: Binding<Bool>? = nil
    @Environment(Store.self) private var store
    @State private var accounts = Memory.kept("comptes") { AccountsModel() }
    @State private var usage: PlanUsage?
    @State private var account: String?
    @State private var reading = false
    @State private var data: SessionContext?
    @State private var cap: Double?
    @State private var asking = false
    @State private var compacting = false
    @State private var failure: String?
    @State private var detailed = false

    private var provider: String { store.session(sessionId)?.provider ?? "claude" }

    var body: some View {
        let session = store.session(sessionId)
        let shownUsage = usage ?? seed ?? accounts.cachedUsage(for: session)
        // Le bloc du compte le dit déjà, quand le service le donne : un seul nom à l'écran.
        let named = session.flatMap { Accounts.seen($0, among: accounts.book?.profiles ?? []) } != nil
        let shownAccount = named ? nil : account ?? accounts.profile(for: session).map { accounts.name(of: $0) }
        VStack(alignment: .leading, spacing: compact ? 12 : 18) {
            SessionAccountBlock(sessionId: sessionId)
            if compact {
                HStack(spacing: 6) {
                    AgentLogo(provider: provider, size: 13)
                    Text([providerName(provider), shownAccount].compactMap { $0 }.joined(separator: " · "))
                        .font(.footnote.weight(.medium))
                        .foregroundStyle(Color.muted)
                        .lineLimit(1)
                    Spacer()
                }
                VStack(alignment: .leading, spacing: 14) {
                    if let shownUsage {
                        compactPlanBody(shownUsage)
                    } else {
                        SettingsWaiting(text: "Relevé en cours…")
                    }
                    conversation
                }
                .padding(14)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.card, in: .rect(cornerRadius: 16))

                Button(compacting ? "Compaction…" : "Compacter la session") { asking = true }
                    .buttonStyle(CompactActionButton(kind: .secondary, height: 38))
                    .disabled(compacting || data?.canCompact == false || session?.working == true || session?.waits == true || session?.archived == true)
                    .accessibilityLabel("Compacter la session")
            } else {
                if let shownUsage { PlanView(usage: shownUsage, provider: provider, account: shownAccount, reading: reading) { Task { await load(fresh: true) } } }
                else { SettingsWaiting(text: "Relevé en cours…") }
                conversation
                Button(compacting ? "Compaction…" : "Compacter") { asking = true }
                    .buttonStyle(SecondaryButton(wide: false))
                    .disabled(compacting || data?.canCompact == false || session?.working == true || session?.waits == true || session?.archived == true)
                    .accessibilityLabel("Compacter la session")
            }
        }
        .padding(compact ? 0 : 22)
        .task { await load() }
        // Compte changé : les jauges de l'ancien ne restent pas sous le nom du nouveau.
        .onChange(of: session?.accountId) { _, _ in
            usage = nil
            Task { await load(fresh: true) }
        }
        .onChange(of: refreshTick) { _, _ in Task { await load(fresh: true) } }
        .onChange(of: reading) { _, new in externalReading?.wrappedValue = new }
        .task(id: session?.status) {
            if session?.working != true { compacting = false }
            guard let client = store.client, let session else { return }
            data = (try? await client.sessionContext(sessionId)) ?? data
            cap = (try? await client.sessionWorld())?.profile(cwd: session.cwd)?.maxContextTokens
        }
        .sessionAlert($failure)
        .confirmationDialog("Compacter la session ?", isPresented: $asking, titleVisibility: .visible) {
            Button("Compacter") { Task { await compact() } }
            Button("Annuler", role: .cancel) {}
        } message: {
            Text("L'agent résume la conversation pour faire de la place : c'est un tour de travail de plus.")
        }
    }

    @ViewBuilder
    private func compactPlanBody(_ u: PlanUsage) -> some View {
        if !u.available {
            Text(u.reason ?? "Consommation indisponible.").font(.footnote).foregroundStyle(Color.muted)
        } else {
            let first = [u.limits.first { $0.window == "session" }, u.limits.mainWeek].compactMap { $0 }
            let ordered = first + u.limits.filter { !first.contains($0) }
            if u.limits.contains(where: { $0.used >= 100 || $0.quotaRunsOut() != nil }), let verdict = u.limits.quotaVerdict() {
                Label(verdict.title, systemImage: "exclamationmark.triangle.fill")
                    .font(.footnote.weight(.semibold)).foregroundStyle(Color.accentText)
                    .fixedSize(horizontal: false, vertical: true)
            }
            ForEach(ordered, id: \.self) { limit in
                let label = limit == u.limits.mainWeek ? "Semaine" : (limit.window == "session" && limit == ordered.first ? "5 heures" : (limit.window == "week" ? limit.quotaName : limit.name))
                QuotaGauge(title: label, value: "\(Int(limit.used.rounded())) %", used: limit.used, passed: limit.elapsed(),
                           note: limit.quotaReset(), provider: provider, compact: true)
                    .accessibilityElement(children: .combine)
            }
        }
    }

    private var conversation: some View {
        let raw = data?.size ?? 0
        let size = cap.map { raw > 0 ? min(raw, $0) : $0 } ?? raw
        let used = data?.used ?? 0
        let parts = (data?.categories ?? []).filter { $0.role == "used" && $0.tokens > 0 }.sorted { $0.tokens > $1.tokens }
        let most = parts.first?.tokens ?? 1
        let percent = size > 0 && used > 0 ? used / size * 100 : data?.percent ?? context.map { $0 * 100 }
        return VStack(alignment: .leading, spacing: 8) {
            QuotaGauge(title: compact ? "Contexte de la session" : "Cette conversation", value: percent.map { "\(Int($0.rounded())) %" } ?? "pas mesurée", used: percent,
                       note: size > 0 && used > 0 ? "\(SessionContext.tokens(used)) sur \(SessionContext.tokens(size)) jetons" : nil, provider: provider, compact: compact)
            if !parts.isEmpty {
                Button { withAnimation(.snappy) { detailed.toggle() } } label: {
                    Label("Détail", systemImage: detailed ? "chevron.down" : "chevron.right").font(.footnote.weight(.semibold)).frame(minHeight: 32).contentShape(.rect)
                }
                .buttonStyle(.plain).foregroundStyle(Color.muted)
            }
            ForEach(detailed ? parts : []) { part in
                HStack(spacing: 12) {
                    Text(part.label).lineLimit(1).frame(width: 150, alignment: .leading)
                    GeometryReader { geo in
                        Capsule().fill(Color.providerTone(provider)).frame(width: max(6, geo.size.width * part.tokens / most), height: 7).frame(maxHeight: .infinity)
                    }
                    Text(SessionContext.tokens(part.tokens)).foregroundStyle(Color.muted).monospacedDigit().frame(width: 52, alignment: .trailing)
                }
                .font(.subheadline)
                .frame(height: 20)
                .accessibilityElement(children: .combine)
            }
        }
    }

    private func load(fresh: Bool = false) async {
        let session = store.session(sessionId)
        if !fresh, let cached = accounts.cachedUsage(for: session) {
            usage = cached
            if account == nil, let p = accounts.profile(for: session) { account = accounts.name(of: p) }
            if accounts.isFresh(cached) { return }
        }
        guard let client = store.client else { return }
        reading = true
        defer { reading = false }
        do {
            var all = try await client.planUsage(session: sessionId)
            var mine = all.providers?[provider] ?? all
            // Relever à la demande porte sur le compte que ce relevé vient de désigner.
            if fresh, let name = await profile(of: mine, client) {
                try await client.refreshProfileUsage(name.id)
                all = try await client.planUsage(session: sessionId)
                mine = all.providers?[provider] ?? all
            }
            accounts.remember(all, for: session)
            usage = mine
            account = await profile(of: mine, client)?.name
        } catch {
            if !Task.isCancelled { failure = sessionSay(error) }
        }
    }

    /// Le compte relevé : celui dont le dernier relevé porte la même heure.
    private func profile(of mine: PlanUsage, _ client: HudClient) async -> (id: String, name: String)? {
        if let p = accounts.profile(for: store.session(sessionId)) { return (p.id, accounts.name(of: p)) }
        let book: AccountProfiles?
        if let existing = accounts.book { book = existing }
        else { book = try? await client.accountProfiles(); if let book { accounts.book = book } }
        guard let at = mine.checkedAt, let book else { return nil }
        guard let found = book.profiles.first(where: { $0.provider == provider && book.usages?[$0.id]?.checkedAt == at }) else { return nil }
        return (found.id, accounts.name(of: found))
    }

    private func compact() async {
        guard let client = store.client else { return }
        compacting = true
        do { try await client.sessionCompact(sessionId) }
        catch {
            compacting = false
            failure = sessionSay(error)
        }
    }
}

/// La fenêtre prend la hauteur de ce qu'elle montre ; elle ne défile que si l'écran est trop court.
struct UsagePopover: View {
    let sessionId: String
    let context: Double?
    var seed: PlanUsage?
    @State private var height: CGFloat = 560

    var body: some View {
        ScrollView {
            SessionUsageView(sessionId: sessionId, context: context, seed: seed)
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { height = $0 }
        }
        .scrollBounceBehavior(.basedOnSize)
        .frame(width: 430)
        .frame(idealHeight: height)
    }
}
