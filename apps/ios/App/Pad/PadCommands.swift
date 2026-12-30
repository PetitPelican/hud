// Le clavier de l'iPad : la barre des menus d'iPadOS, et la page qui les rappelle.
import HudKit
import SwiftUI

/// Comment « Entrée » se comporte avec un clavier.
enum SendKey {
    static let key = "envoiClavier"
}

struct PadCommands: Commands {
    let pad: PadState
    let store: Store

    var body: some Commands {
        CommandGroup(replacing: .newItem) {
            Button("Nouvelle session") { pad.creating = store.tab == .chats ? "chat" : "code" }
                .keyboardShortcut("n").disabled(!pad.active)
        }
        CommandGroup(replacing: .appSettings) {
            Button("Réglages") { pad.settings = true }.keyboardShortcut(",").disabled(!pad.active)
        }
        CommandMenu("Session") {
            Group {
                Button("Rechercher") { pad.searching = true }.keyboardShortcut("k")
                Button("Joindre des fichiers") { pad.attach += 1 }.keyboardShortcut("u")
                Button("Fichiers modifiés ou suivi") { toggle(isCode ? .changes : .follow, else: .follow) }.keyboardShortcut("j")
                Button("Terminal") { if isCode { toggle(.terminal, else: nil) } }.keyboardShortcut("`", modifiers: .control)
                Button("Session précédente") { step(-1) }.keyboardShortcut(.upArrow, modifiers: .option)
                Button("Session suivante") { step(1) }.keyboardShortcut(.downArrow, modifiers: .option)
                Button("Changer d'agent par défaut") { nextAgent() }.keyboardShortcut("m", modifiers: [.command, .shift])
                Button("Fermer le panneau") { pad.panel = nil }.keyboardShortcut(".")
            }
            .disabled(!pad.active)
            Divider()
            Button("Autoriser la demande en attente") { if sendsInstead { pad.send += 1 } else { decide(\.allow) } }
                .keyboardShortcut(.return, modifiers: .command).disabled(!pad.active)
            Button("Toujours autoriser pour cette session") { decide(\.always) }
                .keyboardShortcut("a", modifiers: [.command, .option]).disabled(!pad.active)
            Button("Refuser la demande") { decide(\.reject) }
                .keyboardShortcut("n", modifiers: [.command, .option]).disabled(!pad.active)
        }
    }

    /// La demande d'autorisation du fil affiché ; un plan, lui, se lit avant de s'approuver.
    private var pending: Permission? { store.openId.flatMap { store.timelines[$0]?.pending.first { $0.plan == nil } } }

    /// « ⌘ Entrée » envoie et un message est en cours : la touche reste à la saisie.
    private var sendsInstead: Bool {
        UserDefaults.standard.string(forKey: SendKey.key) == "command" && !(store.openId.flatMap { store.drafts[$0] } ?? "").isEmpty
    }

    private func decide(_ which: KeyPath<Permission, Choice?>) {
        guard store.online, let id = store.openId, let permission = pending, let choice = permission[keyPath: which] else { return }
        store.decide(id, permission, choice)
    }

    private var isCode: Bool { store.openId.flatMap(store.session)?.kind != "chat" }

    /// Ouvre le panneau ; le même raccourci le referme (ou passe au suivi).
    private func toggle(_ panel: SessionPanel, else other: SessionPanel?) {
        guard store.openId != nil else { return }
        withAnimation(PadState.motion) { pad.panel = pad.panel == panel ? (other == panel ? nil : other) : panel }
    }

    private func step(_ by: Int) {
        let ids = store.tab == .chats
            ? Listing.conversations(store.sessions).map(\.id)
            : store.blocks.filter { !store.folded.contains($0.id) }.flatMap(\.rows).map(\.session.id)
        guard !ids.isEmpty else { return }
        let next = store.openId.flatMap { ids.firstIndex(of: $0) }.map { ($0 + by + ids.count) % ids.count } ?? 0
        store.open(ids[next])
    }

    private func nextAgent() {
        let key = "agentParDefaut"
        let now = UserDefaults.standard.string(forKey: key) ?? "claude"
        let ready = Engines.offered(store.engines)
        let next = ready[((ready.firstIndex(of: now) ?? -1) + 1) % ready.count]
        UserDefaults.standard.set(next, forKey: key)
        store.notice = "Agent par défaut : \(providerName(next))."
    }
}

struct ShortcutsSettings: View {
    @AppStorage(SendKey.key) private var send = "enter"

    /// Les raccourcis rangés par usage, en deux colonnes quand la page est large.
    private static let groups: [[(String, [(String, [String])])]] = [
        [
            ("Répondre à un agent", [("Autoriser", ["⌘", "↵"]), ("Toujours, pour la session", ["⌥", "⌘", "A"]), ("Refuser", ["⌥", "⌘", "N"])]),
            ("Dans la session", [("Joindre des fichiers", ["⌘", "U"]), ("Fichiers modifiés ou suivi", ["⌘", "J"]), ("Terminal", ["⌃", "`"]), ("Fermer le panneau", ["⌘", "."])]),
        ],
        [
            ("Aller ailleurs", [("Rechercher", ["⌘", "K"]), ("Nouvelle session", ["⌘", "N"]), ("Session précédente", ["⌥", "↑"]), ("Session suivante", ["⌥", "↓"]), ("Réglages", ["⌘", ","])]),
            ("Agents", [("Agent par défaut", ["⇧", "⌘", "M"])]),
        ],
    ]

    static var count: Int { groups.joined().reduce(0) { $0 + $1.1.count } }

    var body: some View {
        SettingsList(title: "Raccourcis", intro: "Maintiens ⌘ n'importe où pour les revoir.") {
            Section {
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .top, spacing: 24) {
                        ForEach(0..<2, id: \.self) { column($0) }
                    }
                    VStack(alignment: .leading, spacing: 20) { ForEach(0..<2, id: \.self) { column($0) } }
                }
                .listRowBackground(Color.clear)
            }
            Section(caption: "Saisie") {
                Picker("Envoyer avec", selection: $send) {
                    Text("Entrée").tag("enter")
                    Text("⌘ Entrée").tag("command")
                }
            }
        }
    }

    private func column(_ index: Int) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(Self.groups[index], id: \.0) { title, keys in
                Text(title).font(.subheadline.weight(.semibold)).foregroundStyle(Color.muted).padding(.top, 10)
                ForEach(keys, id: \.0) { name, strokes in
                    HStack(spacing: 4) {
                        Text(name).font(.subheadline).lineLimit(1)
                        Spacer(minLength: 8)
                        ForEach(strokes, id: \.self) { key in
                            Text(key).font(.footnote.weight(.medium)).frame(minWidth: 26, minHeight: 28)
                                .background(Color.raised, in: .rect(cornerRadius: 7))
                                .overlay(alignment: .bottom) { Capsule().fill(Color.line).frame(height: 2).padding(.horizontal, 4) }
                        }
                    }
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }
}
