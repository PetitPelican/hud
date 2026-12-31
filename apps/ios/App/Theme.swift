// La forme des maquettes : fond noir, ambre en petites touches, gros boutons blancs
// en sombre et noirs en clair, cartes à peine détachées.
import SwiftUI

extension Color {
    static let amber = Color("AccentColor")
    // Les codes de l'écran de HUD (styles.css), en sombre puis en clair.
    static let ink = hud(0xEDEDEF, 0x09090B)
    static let muted = hud(0x8B8B93, 0x63636E)
    static let line = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? UIColor(white: 1, alpha: 0.08) : UIColor(hex: 0xE4E4E8) })
    static let accentText = hud(0xFFC247, 0x8F5700)
    static let ok = hud(0x34D399, 0x15803D)
    static let bad = hud(0xF87171, 0xDC2626)
    static let live = hud(0x60A5FA, 0x2563EB)
    /// Couleur signature Claude (orange chaud) ; Gemini / Antigravity reprend `live` (bleu).
    static let claudeTone = Color(red: 0.945, green: 0.561, blue: 0.255)
    static func providerTone(_ provider: String) -> Color { provider == "claude" ? .claudeTone : provider == "opencode" ? .ink : .live }
    /** Ce qui tourne en fond, derrière l'agent. */
    static let task = hud(0xA78BFA, 0x7C3AED)
    static let add = hud(0x0F2419, 0xE6F4EA)
    static let del = hud(0x2B1417, 0xFDE8E8)
    static let codeA = hud(0xF0A486, 0xB8573A)
    static let codeB = hud(0x7DD3A8, 0x15803D)
    static let codeC = hud(0xC4B5FD, 0x6D28D9)

    private static func hud(_ dark: UInt32, _ light: UInt32) -> Color {
        Color(uiColor: UIColor { UIColor(hex: $0.userInterfaceStyle == .dark ? dark : light) })
    }
    /// Le fond : « gris nuit », choisi sur écrans (24/12).
    static let ground = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? UIColor(white: 0.063, alpha: 1) : .white })
    static let card = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? UIColor(white: 0.114, alpha: 1) : UIColor(white: 0.95, alpha: 1) })
    static let raised = Color(uiColor: UIColor { $0.userInterfaceStyle == .dark ? UIColor(white: 0.165, alpha: 1) : UIColor(white: 0.90, alpha: 1) })
}

private extension UIColor {
    convenience init(hex: UInt32) {
        self.init(red: CGFloat(hex >> 16 & 255) / 255, green: CGFloat(hex >> 8 & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: 1)
    }
}

/// Le gros bouton d'un écran.
struct PrimaryButton: ButtonStyle {
    var wide = true
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.body.weight(.semibold))
            .foregroundStyle(Color.ground)
            .frame(maxWidth: wide ? .infinity : nil)
            .frame(minHeight: 48)
            .padding(.horizontal, 18)
            .background(Color.ink, in: .capsule)
            .opacity(!enabled ? 0.35 : configuration.isPressed ? 0.7 : 1)
    }
}

struct SecondaryButton: ButtonStyle {
    var wide = true

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.body.weight(.semibold))
            .foregroundStyle(Color.ink)
            .frame(maxWidth: wide ? .infinity : nil)
            .frame(minHeight: 48)
            .padding(.horizontal, wide ? 0 : 18)
            .background(Color.raised, in: .capsule)
            .opacity(configuration.isPressed ? 0.7 : 1)
    }
}

extension View {
    /// Des lignes sans carte ni trait : les groupes se séparent par l'espace.
    /// Le fond d'un écran entier.
    func ground() -> some View { scrollContentBackground(.hidden).background(Color.ground.ignoresSafeArea()) }
    func unruled() -> some View { listRowSeparator(.hidden).listRowBackground(Color.clear) }

    /// Le titre d'un groupe : petit et gris.
    func captioned() -> some View { font(.subheadline.weight(.regular)).foregroundStyle(Color.muted).textCase(nil) }

    func card(_ radius: CGFloat = 20) -> some View {
        padding(16).frame(maxWidth: .infinity, alignment: .leading).background(Color.card, in: .rect(cornerRadius: radius))
    }
}

/// Un agent travaille : le logo de HUD en mouvement.
struct Spinner: View {
    var body: some View {
        HudLoader(size: 16).accessibilityElement().accessibilityLabel("Travaille")
    }
}

/// Les deux dessins du logo, au choix dans les réglages : il vaut pour l'icône et pour le mot dans l'app.
enum LogoChoice: String, CaseIterable {
    case contour, inline
    static let key = "logo"
    var name: String { self == .contour ? "Contour" : "Inline" }
    var image: String { self == .contour ? "Logo" : "LogoInline" }
    var tile: String { self == .contour ? "TuileContour" : "TuileInline" }
    /// `nil` : l'icône d'origine.
    var icon: String? { self == .contour ? "AppIconContour" : nil }
}

struct LogoView: View {
    var width: CGFloat = 140
    @AppStorage(LogoChoice.key) private var choice = LogoChoice.inline
    var body: some View { Image(choice.image).resizable().scaledToFit().frame(width: width).accessibilityLabel("HUD") }
}

extension Date {
    /** « 14:20 », « hier », « 12 déc. » : comme une boîte de réception. */
    static func short(_ ms: Double) -> String {
        let date = Date(timeIntervalSince1970: ms / 1000)
        let fr = Locale(identifier: "fr_FR")
        if Calendar.current.isDateInToday(date) { return date.formatted(.dateTime.hour().minute().locale(fr)) }
        if Calendar.current.isDateInYesterday(date) { return "hier" }
        return date.formatted(.dateTime.day().month().locale(fr))
    }
}

extension Section where Parent == ModifiedContent<Text, Captioned>, Footer == EmptyView, Content: View {
    init(caption: String, @ViewBuilder content: () -> Content) {
        self.init(content: content, header: { Text(caption).modifier(Captioned()) })
    }
}

struct Captioned: ViewModifier {
    func body(content: Content) -> some View { content.captioned() }
}
