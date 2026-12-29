// Le contexte en détail : ce qui le remplit, le plafond de l'agent, et la compaction.
import HudKit
import SwiftUI

struct SessionContextView: View {
    let sessionId: String
    @Environment(Store.self) private var store
    @State private var data: SessionContext?
    @State private var world: SessionWorld?
    @State private var loading = false
    @State private var compacting = false
    @State private var asking = false
    @State private var problem: String?
    @State private var failure: String?

    private var session: Session? { store.session(sessionId) }
    private var profile: SessionWorld.Profile? { session.flatMap { world?.profile(cwd: $0.cwd) } }

    var body: some View {
        let raw = data?.size ?? 0
        let cap = profile?.maxContextTokens
        let size = cap.map { raw > 0 ? min(raw, $0) : $0 } ?? raw
        let used = data?.used ?? 0
        let percent = self.percent(used: used, size: size)
        List { Group {
            Section {
                VStack(alignment: .leading, spacing: 8) {
                    Text(percent.map { "\(Int($0.rounded())) % utilisé" } ?? (loading ? "Analyse en cours…" : "Pas encore mesuré"))
                        .font(.title2.weight(.semibold))
                    if size > 0 { Text("\(SessionContext.tokens(used)) / \(SessionContext.tokens(size))").font(.subheadline).foregroundStyle(Color.muted).monospacedDigit() }
                    // Quand l'agent est plafonné sous la fenêtre du modèle, les parts ne disent plus vrai.
                    if let data, !(cap.map { $0 < raw } ?? false) { bar(data) }
                    else if let percent { ProgressView(value: min(100, max(0, percent)), total: 100).tint(.amber) }
                }
                .padding(.vertical, 4)
                if let model = data?.model { LabeledContent("Modèle", value: model) }
                if let profile {
                    let kind = profile.profileClass == "conseiller" ? "Conseiller" : profile.profileClass == "executant" ? "Exécutant" : "Autre"
                    let limit = profile.maxContextTokens.map { "plafond " + SessionContext.tokens($0) } ?? "fenêtre native"
                    Text("Profil \(kind) · \(limit) · \(profile.autoCompact == true ? "Auto-compact actif" : "Compact manuel")")
                        .font(.footnote).foregroundStyle(Color.muted)
                }
            }
            .listRowBackground(Color.clear)
            if let problem { Section { SessionRetry(message: problem) { Task { await load(fresh: true) } } }.listRowBackground(Color.clear) }
            if let data { details(data) }
            else if loading { Text("Lecture détaillée du contexte…").foregroundStyle(Color.muted).listRowBackground(Color.clear) }
            Section {
                Button(compacting ? "Compaction…" : "Compacter la session") { asking = true }
                    .disabled(compacting || data?.canCompact == false || session?.working == true || session?.waits == true || session?.archived == true)
            } footer: {
                if let before = data?.tokensBeforeCompact { Text("\(SessionContext.tokens(before)) tokens avant compaction") }
                else if session?.provider == "antigravity" { Text("Compaction via /compact") }
            }
            .listRowBackground(Color.clear)
            }.unruled()
        }
        .sessionList()
        .ground()
        .navigationTitle("Contexte")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                if loading { ProgressView() }
                else { Button("Actualiser", systemImage: "arrow.clockwise") { Task { await load(fresh: true) } }.fontWeight(.light).foregroundStyle(Color.ink) }
            }
        }
        .refreshable { await load(fresh: true) }
        .task(id: session?.status) {
            if session?.working != true { compacting = false }
            await load(fresh: false)
        }
        .sessionAlert($failure)
        .confirmationDialog("Compacter la session ?", isPresented: $asking, titleVisibility: .visible) {
            Button("Compacter") { Task { await compact() } }
            Button("Annuler", role: .cancel) {}
        } message: {
            Text("L'agent résume la conversation pour faire de la place : c'est un tour de travail de plus.")
        }
    }

    private func percent(used: Double, size: Double) -> Double? {
        if size > 0 && used > 0 { return min(100, used / size * 100) }
        if let said = data?.percent { return said }
        return store.timelines[sessionId]?.context.map { $0 * 100 }
    }

    private static func color(_ id: String, _ role: String) -> Color {
        let known: [String: UInt32] = [
            "messages": 0x3b82f6, "system_prompt": 0xf97316, "system_tools": 0x10b981, "memory_files": 0xeab308, "skills": 0x9ca3af,
            "mcp_tools": 0x71717a, "mcp_instructions": 0xa1a1aa, "custom_agents": 0xa855f7, "used": 0x3b82f6, "autocompact_buffer": 0x52525b,
            "free_space": 0x8a8a8f, "mcp_tools_deferred": 0x52525b, "system_tools_deferred": 0x52525b,
        ]
        let hex = known[id] ?? (role == "free" ? 0x8a8a8f : role == "buffer" || role == "deferred" ? 0x52525b : 0x8b5cf6)
        return Color(red: Double(hex >> 16 & 0xff) / 255, green: Double(hex >> 8 & 0xff) / 255, blue: Double(hex & 0xff) / 255)
    }

    private func bar(_ data: SessionContext) -> some View {
        let parts = (data.categories ?? []).filter { $0.role != "deferred" && $0.role != "free" && $0.tokens > 0 }
        return GeometryReader { space in
            HStack(spacing: 1) {
                ForEach(parts) { c in
                    Self.color(c.id, c.role).frame(width: max(space.size.width * 0.006, space.size.width * min(1, c.tokens / max(1, data.size))))
                }
                Spacer(minLength: 0)
            }
        }
        .frame(height: 8)
        .background(Color.raised)
        .clipShape(.capsule)
        .accessibilityHidden(true)
    }

    @ViewBuilder private func details(_ data: SessionContext) -> some View {
        let all = data.categories ?? []
        let used = all.filter { $0.role == "used" }
        let meta = all.filter { $0.role != "used" }
        if !used.isEmpty { Section { ForEach(used) { line($0) } }.listRowBackground(Color.clear) }
        if !meta.isEmpty { Section { ForEach(meta) { line($0) } }.listRowBackground(Color.clear) }
        if let groups = data.groups, !groups.isEmpty {
            Section {
                ForEach(groups) { group in
                    DisclosureGroup {
                        ForEach(Array(group.items.prefix(60).enumerated()), id: \.offset) { _, item in
                            HStack(alignment: .firstTextBaseline) {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(item.name).lineLimit(2)
                                    if let detail = item.detail { Text(detail).font(.caption).foregroundStyle(Color.muted).lineLimit(2) }
                                }
                                Spacer()
                                Text(SessionContext.tokens(item.tokens)).foregroundStyle(Color.muted).monospacedDigit()
                            }
                            .font(.footnote)
                        }
                        if group.items.count > 60 { Text("… et \(group.items.count - 60) autres").font(.footnote).foregroundStyle(Color.muted) }
                    } label: {
                        LabeledContent(group.label, value: "\(group.count)")
                    }
                    .tint(Color.muted)
                }
            }
            .listRowBackground(Color.clear)
        }
        if let note = data.note { Text(note).font(.footnote).foregroundStyle(Color.muted).listRowBackground(Color.clear) }
    }

    private func line(_ c: SessionContext.Category) -> some View {
        HStack(spacing: 10) {
            RoundedRectangle(cornerRadius: 3).fill(Self.color(c.id, c.role)).frame(width: 10, height: 10)
            Text(c.label).lineLimit(2)
            Spacer()
            Text(SessionContext.tokens(c.tokens)).foregroundStyle(Color.muted)
            Text(SessionContext.percent(c.percent)).foregroundStyle(Color.muted).frame(minWidth: 52, alignment: .trailing)
        }
        .font(.subheadline).monospacedDigit()
    }

    private func load(fresh: Bool) async {
        guard let client = store.client else { return }
        loading = true
        defer { loading = false }
        world = (try? await client.sessionWorld()) ?? world
        do {
            data = try await client.sessionContext(sessionId, fresh: fresh)
            problem = nil
        } catch {
            if !Task.isCancelled { problem = sessionSay(error) }
        }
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
