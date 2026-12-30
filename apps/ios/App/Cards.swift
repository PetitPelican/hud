// Ce que l'agent demande : autoriser, choisir, approuver un plan. Un toucher suffit.
import HudKit
import SwiftUI

struct PermissionCard: View {
    let sessionId: String
    let permission: Permission
    @Environment(Store.self) private var store
    @Environment(PadState.self) private var pad: PadState?

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if pad == nil, let question = permission.guardQuestion {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Arrêté par une garde").font(.subheadline.weight(.semibold)).foregroundStyle(Color.accentText)
                    Text(question).font(.headline)
                }
            } else {
                Text(permission.heading).font(.headline)
            }
            Text(permission.detail ?? permission.title).font(.footnote.monospaced()).textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(14)
                .background(Color.ground, in: .rect(cornerRadius: 14))
            if pad != nil, permission.plain, let allow = permission.allow, let reject = permission.reject {
                // Avec un clavier : les trois sur une ligne, chacun avec sa touche.
                HStack(spacing: 10) {
                    if let always = permission.always {
                        Button { store.decide(sessionId, permission, always) } label: { keyed("Toujours pour cette session", "⌥⌘A").frame(minHeight: 44) }
                            .buttonStyle(.plain)
                    }
                    Spacer(minLength: 8)
                    Button { store.decide(sessionId, permission, reject) } label: { keyed("Refuser", "⌥⌘N") }
                        .buttonStyle(SecondaryButton(wide: false))
                    Button { store.decide(sessionId, permission, allow) } label: { keyed("Autoriser", "⌘↵") }
                        .buttonStyle(PrimaryButton(wide: false))
                }
            } else if permission.plain, let allow = permission.allow, let reject = permission.reject {
                HStack(spacing: 10) {
                    Button("Refuser") { store.decide(sessionId, permission, reject) }.buttonStyle(SecondaryButton())
                    Button("Autoriser") { store.decide(sessionId, permission, allow) }.buttonStyle(PrimaryButton())
                }
                if let always = permission.always {
                    Button("Toujours pour cette session") { store.decide(sessionId, permission, always) }
                        .buttonStyle(.plain).frame(maxWidth: .infinity, minHeight: 34)
                }
            } else {
                // Des choix propres à l'agent : on les montre tels qu'il les nomme.
                ForEach(permission.options, id: \.id) { choice in
                    Button(permission.onScreen ? choice.name : choice.label) { store.decide(sessionId, permission, choice) }.buttonStyle(SecondaryButton())
                }
            }
            if permission.plain, permission.allow != nil, permission.reject != nil {
                ForEach(permission.standing, id: \.id) { choice in
                    Button(choice.label(onScreen: true)) { store.decide(sessionId, permission, choice) }
                        .buttonStyle(.plain).multilineTextAlignment(.center).frame(maxWidth: .infinity, minHeight: 34)
                }
            }
        }
        .card(pad == nil ? 26 : 20)
    }

    private func keyed(_ name: String, _ key: String) -> some View {
        HStack(spacing: 8) {
            Text(name).lineLimit(1).minimumScaleFactor(0.8)
            Text(key).font(.caption).opacity(0.5).accessibilityHidden(true)
        }
        .padding(.horizontal, 6)
    }
}

/// La question d'un agent, posée sur le bas de l'écran comme dans l'app Claude : « 1 sur 3 », des lignes à choisir,
/// une réponse à écrire ou dicter, puis « Suivant » ou « Répondre ». La croix la replie pour relire le fil.
struct AskPanel: View {
    let sessionId: String
    let ask: Ask
    /** Le clavier est ouvert : la liste se fait plus courte. */
    var typing = false
    /** Ouverte dans le Suivi : la flèche la replie là. Les raccourcis restent à celle du fil. */
    var fold: (() -> Void)?
    @Environment(Store.self) private var store
    @Environment(PadState.self) private var pad: PadState?
    private var keys: Bool { pad != nil && fold == nil }
    @State private var dictation = Dictation()
    @State private var height: CGFloat = 0

    private var draft: AskDraft { store.askDrafts[ask.requestId] ?? AskDraft(ask) }

    private func change(_ edit: (inout AskDraft) -> Void) {
        var d = draft
        edit(&d)
        store.askDrafts[ask.requestId] = d
    }

    var body: some View {
        let d = draft
        let i = min(d.page, ask.questions.count - 1)
        let q = ask.questions[i]
        VStack(spacing: 10) {
            HStack(spacing: 4) {
                if ask.questions.count > 1 {
                    arrow("chevron.left", "Question précédente", off: i == 0) { change { $0.go(i - 1) } }
                    Text("\(i + 1) sur \(ask.questions.count)").font(.subheadline).monospacedDigit()
                    arrow("chevron.right", "Question suivante", off: d.last) { change { $0.go(i + 1) } }
                } else {
                    Text(q.header ?? "Question").font(.subheadline).foregroundStyle(Color.muted).padding(.leading, 6)
                }
                Spacer()
                arrow("chevron.down", "Replier la question") { if let fold { fold() } else { store.askFolded.insert(ask.requestId) } }
            }
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    if let ms = ask.deferredMs {
                        let mins = max(1, Int((ms / 60_000).rounded()))
                        Text("Mise de côté après \(mins) min sans réponse : l’agent a continué. Ta réponse lui partira en message.")
                            .font(.caption)
                            .foregroundStyle(Color.accentText)
                            .padding(.horizontal, 6).padding(.bottom, 8)
                    }
                    Text(AttributedString(linking: q.question)).font(.headline).padding(.horizontal, 6).padding(.bottom, 10)
                    ForEach(Array(q.options.enumerated()), id: \.element.label) { n, option in
                        if n > 0 { Divider() }
                        row(n, option, on: d.picked(i).contains(option.label), multi: q.multiSelect)
                    }
                }
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { height = $0 }
            }
            .frame(height: min(height, typing ? 190 : 340))
            .scrollBounceBehavior(.basedOnSize)
            HStack(spacing: 8) {
                TextField("Écris ta réponse", text: Binding(get: { d.other(i) }, set: { text in change { $0.write(text) } }), axis: .vertical)
                    .lineLimit(1...3)
                Button {
                    if dictation.listening {
                        let said = dictation.stop()
                        if !said.isEmpty { change { $0.write($0.other(i).isEmpty ? said : $0.other(i) + " " + said) } }
                    } else {
                        Task { if let why = await dictation.start() { store.notice = why } }
                    }
                } label: {
                    Image(systemName: dictation.listening ? "checkmark" : "mic").frame(width: 36, height: 36).contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(dictation.listening ? "Terminer la dictée" : "Dicter la réponse")
            }
            .padding(.leading, 14).padding(.trailing, 4).padding(.vertical, 4)
            .background(Color.raised, in: .rect(cornerRadius: 16))
            HStack(spacing: 10) {
                Button("Écarter") { store.answer(sessionId, ask, nil) }.buttonStyle(SecondaryButton())
                Button(d.last ? "Répondre" : "Suivant") {
                    dictation.stop()
                    store.reply(sessionId, ask)
                }
                .buttonStyle(PrimaryButton())
                .disabled(!d.answered(i))
                .keyboardShortcut(keys ? KeyboardShortcut(.return, modifiers: .command) : nil)
            }
        }
        .padding(12)
        .background(Color.card, in: .rect(cornerRadius: 28))
        .onDisappear { dictation.stop() }
    }

    private func arrow(_ icon: String, _ label: String, off: Bool = false, _ action: @escaping () -> Void) -> some View {
        Button(action: action) { Image(systemName: icon).font(.subheadline.weight(.semibold)).frame(width: 40, height: 36).contentShape(.rect) }
            .buttonStyle(.plain).disabled(off).opacity(off ? 0.3 : 1).accessibilityLabel(label)
    }

    private func row(_ n: Int, _ option: Question.Option, on: Bool, multi: Bool) -> some View {
        Button { change { $0.toggle(option.label) } } label: {
            HStack(spacing: 12) {
                if keys, n < 9 { Text("⌘\(n + 1)").font(.caption).foregroundStyle(Color.muted).accessibilityHidden(true) }
                VStack(alignment: .leading, spacing: 3) {
                    Text(option.label)
                    if let d = option.description { Text(d).font(.footnote).foregroundStyle(Color.muted) }
                }
                .multilineTextAlignment(.leading)
                Spacer()
                Image(systemName: on ? (multi ? "checkmark.square.fill" : "checkmark.circle.fill") : (multi ? "square" : "circle"))
                    .foregroundStyle(on ? Color.accentText : Color.muted.opacity(0.5)).accessibilityHidden(true)
            }
            .padding(.horizontal, 6).padding(.vertical, 10)
            .frame(minHeight: 48)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .keyboardShortcut(keys && n < 9 ? KeyboardShortcut(KeyEquivalent(Character("\(n + 1)"))) : nil)
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

/// La question repliée : une ligne au-dessus de la saisie, pour y revenir.
struct AskBanner: View {
    let ask: Ask
    @Environment(Store.self) private var store

    var body: some View {
        HStack(spacing: 10) {
            Circle().fill(Color.accentText).frame(width: 8, height: 8).accessibilityHidden(true)
            Text("Il attend ta réponse").font(.subheadline)
            Spacer()
            Button("Voir") { store.askFolded.remove(ask.requestId) }.font(.subheadline.weight(.semibold)).buttonStyle(.plain).foregroundStyle(Color.accentText)
        }
        .padding(.horizontal, 16).frame(minHeight: 44).background(Color.card, in: .capsule)
    }
}

struct PlanSheet: View {
    let sessionId: String
    let permission: Permission
    var change: () -> Void
    @Environment(Store.self) private var store

    var body: some View {
        SheetFrame(title: "Plan") {
            ScrollView { MarkdownView(text: permission.plan ?? "").padding(20) }
                .safeAreaInset(edge: .bottom) {
                    VStack(spacing: 6) {
                        if let allow = permission.allow {
                            Button("Approuver et lancer") { store.decide(sessionId, permission, allow) }.buttonStyle(PrimaryButton())
                        }
                        if let reject = permission.reject {
                            Button("Demander un changement") {
                                store.decide(sessionId, permission, reject)
                                change()
                            }
                            .buttonStyle(.plain).foregroundStyle(Color.muted).frame(minHeight: 40)
                        }
                    }
                    .padding(.horizontal, 24).padding(.bottom, 4)
                            }
        }
    }
}
