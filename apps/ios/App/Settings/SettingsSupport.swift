// Ce que toutes les pages des réglages partagent : la liste, l'attente, les erreurs, les confirmations.
import HudKit
import SwiftUI

/// Une page de réglages : liste sobre, cartes. Une page de premier rang dit son état sous son titre.
struct SettingsList<Content: View>: View {
    let title: String
    let intro: String?
    let content: Content
    @Environment(PadState.self) private var pad: PadState?

    init(title: String, intro: String? = nil, @ViewBuilder content: () -> Content) {
        self.title = title
        self.intro = intro
        self.content = content()
    }

    var body: some View {
        // À l'iPad le titre est grand, dans la page ; à l'iPhone la barre le porte.
        let large = pad != nil && intro != nil
        List { Group {
            if large || intro != nil {
                VStack(alignment: .leading, spacing: 6) {
                    if large { Text(title).font(.largeTitle.bold()).accessibilityAddTraits(.isHeader) }
                    if let intro { Text(intro).foregroundStyle(Color.muted).fixedSize(horizontal: false, vertical: true) }
                }
                .unruled()
            }
            Group { content }.unruled()
            }.unruled()
        }
        .listSectionSpacing(.compact)
        .contentMargins(.top, large ? 0 : nil, for: .scrollContent)
        .scrollContentBackground(.hidden)
        .scrollDismissesKeyboard(.interactively)
        .ground()
        .navigationTitle(large ? "" : title)
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// Ce que les réglages ont déjà lu : revenir sur une page montre la dernière valeur, relue en silence.
@MainActor enum Memory {
    static var values: [String: Any] = [:]

    static func kept<T>(_ key: String, _ make: () -> T) -> T {
        if let value = values[key] as? T { return value }
        let value = make()
        values[key] = value
        return value
    }

    static func clear() { values = [:] }
}

/// Un état de page qui survit à la page.
@MainActor @propertyWrapper struct Kept<Value>: DynamicProperty {
    @State private var value: Value?
    private let key: String

    init(_ key: String) {
        self.key = key
        _value = State(initialValue: Memory.values[key] as? Value)
    }

    var wrappedValue: Value? {
        get { value }
        nonmutating set {
            value = newValue
            Memory.values[key] = newValue
        }
    }
}

struct SettingsWaiting: View {
    let text: String

    var body: some View {
        HStack(spacing: 10) {
            ProgressView()
            Text(text).foregroundStyle(Color.muted)
        }
    }
}

/// Un chargement raté se dit dans la page, avec de quoi recommencer.
struct SettingsRetry: View {
    let message: String
    let retry: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(message).foregroundStyle(Color.muted)
            Button("Réessayer", action: retry).buttonStyle(.borderless).fontWeight(.semibold)
        }
    }
}

/// Un interrupteur et ce qu'il change.
struct SettingsToggle: View {
    let name: String
    var hint: String?
    let isOn: Binding<Bool>

    var body: some View {
        Toggle(isOn: isOn) {
            VStack(alignment: .leading, spacing: 2) {
                Text(name)
                if let hint { Text(hint).font(.footnote).foregroundStyle(Color.muted) }
            }
        }
        .tint(Color.amber)
    }
}

struct CopyButton: View {
    let text: String
    @State private var copied = false

    var body: some View {
        Button(copied ? "Copié" : "Copier", systemImage: copied ? "checkmark" : "doc.on.doc") {
            UIPasteboard.general.string = text
            copied = true
            Task {
                try? await Task.sleep(for: .seconds(2))
                copied = false
            }
        }
        .labelStyle(.iconOnly)
        .buttonStyle(.borderless)
    }
}

/// Ce que dit une panne ou une route que le service en marche n'a pas encore.
func settingsErrorText(_ error: any Error) -> String {
    if let e = error as? HudError, e.status == 404, e.errorDescription == "inconnu" {
        return "Le HUD en marche ne propose pas encore ça : il le fera après sa prochaine relance."
    }
    return error.localizedDescription
}

/// Un geste : rend le message d'erreur, ou rien s'il a réussi.
@MainActor func settingsAttempt(_ work: () async throws -> Void) async -> String? {
    do {
        try await work()
        return nil
    } catch {
        return settingsErrorText(error)
    }
}

/// Une question avant un geste qui retire, coupe ou ouvre quelque chose.
struct SettingsConfirmation {
    var title: String
    var message: String
    var button: String
    var destructive = true
    var action: @MainActor () -> Void
}

extension View {
    // L'alerte « HUD » de l'accueil ne passe pas par-dessus une feuille : les réglages ont la leur.
    func settingsFailure(_ message: Binding<String?>) -> some View {
        alert("HUD", isPresented: Binding(get: { message.wrappedValue != nil }, set: { if !$0 { message.wrappedValue = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(message.wrappedValue ?? "")
        }
    }

    func settingsConfirm(_ item: Binding<SettingsConfirmation?>) -> some View {
        alert(item.wrappedValue?.title ?? "", isPresented: Binding(get: { item.wrappedValue != nil }, set: { if !$0 { item.wrappedValue = nil } }), presenting: item.wrappedValue) { c in
            Button(c.button, role: c.destructive ? .destructive : nil) { c.action() }
            Button("Annuler", role: .cancel) {}
        } message: { c in
            Text(c.message)
        }
    }
}

func providerName(_ id: String) -> String { id == "claude" ? "Claude" : id == "antigravity" ? "Antigravity" : id }
