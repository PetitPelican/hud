// Apparence : thème, densité, logo.
import SwiftUI

/// La densité « Compacte » : un cran de texte de moins que le réglage de l'iPhone, dans toute l'app.
enum Density: String {
    case normal, compact
    static let key = "densite"

    @MainActor func apply() {
        let sizes: [UIContentSizeCategory] = [
            .extraSmall, .small, .medium, .large, .extraLarge, .extraExtraLarge, .extraExtraExtraLarge,
            .accessibilityMedium, .accessibilityLarge, .accessibilityExtraLarge, .accessibilityExtraExtraLarge, .accessibilityExtraExtraExtraLarge,
        ]
        let system = sizes.firstIndex(of: UIApplication.shared.preferredContentSizeCategory) ?? 3
        for window in appWindows() {
            if self == .compact { window.traitOverrides.preferredContentSizeCategory = sizes[max(0, system - 1)] }
            else if window.traitOverrides.contains(UITraitPreferredContentSizeCategory.self) { window.traitOverrides.remove(UITraitPreferredContentSizeCategory.self) }
        }
    }
}

@MainActor private func appWindows() -> [UIWindow] {
    UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
}

struct AppearanceSettings: View {
    @AppStorage("appearance") private var appearance = "system"
    @AppStorage(Density.key) private var density = Density.normal
    @AppStorage(LogoChoice.key) private var logo = LogoChoice.contour
    @AppStorage(Greeting.key) private var name = ""

    var body: some View {
        SettingsList(title: "Apparence", intro: "Ce que tu touches change tout de suite.") {
            Section(caption: "Thème") {
                row {
                    ForEach([("light", "Clair"), ("dark", "Sombre"), ("system", "Automatique")], id: \.0) { id, label in
                        choice(label, selected: appearance == id) { appearance = id } art: { ThemeArt(style: id) }
                    }
                }
            }
            Section(caption: "Densité de la liste") {
                row {
                    choice("Confortable", selected: density == .normal) { density = .normal } art: { DensityArt(lines: 3) }
                    choice("Compacte", selected: density == .compact) { density = .compact } art: { DensityArt(lines: 6) }
                }
            }
            Section(caption: "Logo") {
                row {
                    ForEach(LogoChoice.allCases, id: \.self) { c in
                        choice(c.name, selected: logo == c) { pick(c) } art: {
                            Image(c.tile).resizable().frame(width: 92, height: 92).clipShape(.rect(cornerRadius: 21))
                        }
                        .accessibilityIdentifier("logo-" + c.rawValue)
                    }
                }
            }
            Section(caption: "Prénom, pour le mot d'accueil") {
                TextField("Facultatif", text: $name).textContentType(.givenName).autocorrectionDisabled()
            }
        }
        // Revenir à « Système » doit aussi se voir dans la feuille déjà ouverte.
        .onChange(of: appearance) { _, now in
            let style: UIUserInterfaceStyle = now == "light" ? .light : now == "dark" ? .dark : .unspecified
            for window in appWindows() { window.overrideUserInterfaceStyle = style }
        }
    }

    private func row(@ViewBuilder _ content: () -> some View) -> some View {
        HStack(alignment: .top, spacing: 12, content: content)
            .frame(maxWidth: .infinity, alignment: .leading)
            .listRowBackground(Color.clear)
    }

    /// Une vignette à toucher : le dessin, son nom, la coche.
    private func choice(_ name: String, selected: Bool, _ pick: @escaping () -> Void, @ViewBuilder art: () -> some View) -> some View {
        let drawing = art()
        return Button(action: pick) {
            VStack(spacing: 8) {
                drawing
                Text(name).font(.subheadline).foregroundStyle(Color.ink)
                Image(systemName: selected ? "checkmark.circle.fill" : "circle").font(.title3).foregroundStyle(selected ? Color.amber : Color.muted)
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(name)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    /// iOS annonce lui-même le changement d'icône par une alerte.
    private func pick(_ choice: LogoChoice) {
        guard choice != logo else { return }
        let before = logo
        logo = choice
        guard UIApplication.shared.supportsAlternateIcons else { return }
        // Refusé par iOS : la coche revient à ce que montre l'écran d'accueil.
        Task { do { try await UIApplication.shared.setAlternateIconName(choice.icon) } catch { logo = before } }
    }
}

/// L'écran en petit : la liste à gauche, le fil à droite. « Automatique » montre les deux moitiés.
private struct ThemeArt: View {
    let style: String

    var body: some View {
        ZStack {
            if style == "dark" { screen(dark: true) }
            else { screen(dark: false) }
            if style == "system" {
                screen(dark: true).mask { Triangle().fill(.black) }
            }
        }
        .frame(minWidth: 0, maxWidth: 118).frame(height: 76)
        .clipShape(.rect(cornerRadius: 10))
        .overlay { RoundedRectangle(cornerRadius: 10).stroke(Color.line) }
        .accessibilityHidden(true)
    }

    private func screen(dark: Bool) -> some View {
        let back = dark ? Color(white: 0.063) : .white
        let side = dark ? Color(white: 0.114) : Color(white: 0.95)
        return HStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 5) {
                bar(20, Color.amber)
                bar(24, .gray)
                bar(24, .gray)
                Spacer()
            }
            .padding(6).frame(width: 36, alignment: .leading).background(side)
            VStack(alignment: .leading, spacing: 5) {
                bar(34, .gray.opacity(0.5)).frame(maxWidth: .infinity, alignment: .trailing)
                bar(58, .gray)
                bar(46, .gray)
                Spacer()
            }
            .padding(6).background(back)
        }
    }

    private func bar(_ width: CGFloat, _ color: Color) -> some View {
        Capsule().fill(color).frame(width: width, height: 4)
    }

    private struct Triangle: Shape {
        func path(in r: CGRect) -> Path {
            Path { p in
                p.move(to: .init(x: r.maxX, y: r.minY))
                p.addLine(to: .init(x: r.maxX, y: r.maxY))
                p.addLine(to: .init(x: r.minX, y: r.maxY))
                p.closeSubpath()
            }
        }
    }
}

private struct DensityArt: View {
    let lines: Int

    var body: some View {
        VStack(spacing: lines > 3 ? 5 : 14) {
            ForEach(0..<lines, id: \.self) { _ in Capsule().fill(Color.muted).frame(height: 5) }
        }
        .padding(.horizontal, 14)
        .frame(minWidth: 0, maxWidth: 118).frame(height: 76)
        .background(Color.card, in: .rect(cornerRadius: 10))
        .accessibilityHidden(true)
    }
}
