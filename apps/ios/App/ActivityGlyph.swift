// Une animation par famille de gestes, comme à l'écran web, une seule à la fois : l'invite pour une commande, les lignes
// pour une lecture, la loupe, le globe pour le web, le logo de HUD pour le reste, l'orbite violette quand seul un programme
// tourne en fond. Le geste exact se lit en mots. Une page servie ne bouge pas.
import SwiftUI

struct ActivityGlyph: View {
    /** "think", "write", "execute", "read", "search", "edit", "fetch", ou "task" pour ce qui tourne en fond. */
    let kind: String
    var size: CGFloat = 18
    /** Dessiné sans mouvement : une autre animation est déjà à l'écran pour cet agent. */
    var fixed = false
    @Environment(\.accessibilityReduceMotion) private var still

    static func verb(_ kind: String) -> String {
        switch kind {
        case "write": "Rédige"
        case "execute": "Lance une commande"
        case "read": "Lit"
        case "search": "Cherche"
        case "edit": "Modifie"
        case "fetch": "Consulte le web"
        case "task": "Tâche de fond"
        case "serve": "Page servie"
        default: "Réfléchit"
        }
    }

    private var command: Bool { kind == "execute" }
    private var reading: Bool { kind == "read" }
    private var logo: Bool { !["execute", "read", "search", "fetch", "task", "serve"].contains(kind) }

    var body: some View {
        Group {
            if logo {
                HudLoader(size: size - 2)
            } else {
                TimelineView(.animation(minimumInterval: 1 / 30, paused: still || fixed || kind == "serve")) { clock in
                    Canvas { context, canvas in
                        context.scaleBy(x: canvas.width / 18, y: canvas.height / 18)
                        draw(&context, at: still || fixed || kind == "serve" ? 0 : clock.date.timeIntervalSinceReferenceDate)
                    }
                }
                .frame(width: size, height: size)
            }
        }
        .accessibilityElement()
        .accessibilityLabel(Self.verb(kind))
    }

    private func draw(_ context: inout GraphicsContext, at t: Double) {
        let pen = StrokeStyle(lineWidth: 1.6, lineCap: .round, lineJoin: .round)
        func line(_ points: [CGPoint]) -> Path { Path { p in p.addLines(points) } }
        if command { // une invite, le curseur clignote
            let amber = GraphicsContext.Shading.color(.accentText)
            context.stroke(line([CGPoint(x: 3, y: 5), CGPoint(x: 7.5, y: 9), CGPoint(x: 3, y: 13)]), with: amber, style: pen)
            if t.truncatingRemainder(dividingBy: 1) < 0.55 { context.stroke(line([CGPoint(x: 9.5, y: 13), CGPoint(x: 15, y: 13)]), with: amber, style: pen) }
            return
        }
        if reading { // des lignes parcourues l'une après l'autre
            let at = Int(t * 3) % 3
            for i in 0..<3 {
                var row = context
                row.opacity = i == at ? 1 : 0.3
                let y = 5 + Double(i) * 4
                row.stroke(line([CGPoint(x: 3, y: y), CGPoint(x: i == 2 ? 11 : 15, y: y)]), with: .color(.accentText), style: pen)
            }
            return
        }
        func disc(_ x: Double, _ y: Double, _ r: Double) -> Path { Path(ellipseIn: CGRect(x: x - r, y: y - r, width: 2 * r, height: 2 * r)) }
        if kind == "search" { // la loupe qui balaie
            let amber = GraphicsContext.Shading.color(.accentText)
            let x = 7.5 + cos(t * 4) * 1.8, y = 7.5 + sin(t * 4) * 1.8
            context.stroke(disc(x, y, 4), with: amber, style: pen)
            context.stroke(line([CGPoint(x: x + 2.9, y: y + 2.9), CGPoint(x: x + 5.4, y: y + 5.4)]), with: amber, style: pen)
            return
        }
        if kind == "fetch" { // le web : un globe qui tourne
            let blue = GraphicsContext.Shading.color(.live)
            let thin = StrokeStyle(lineWidth: 1.1, lineCap: .round)
            context.fill(disc(9, 9, 7), with: .color(.live.opacity(0.18)))
            context.stroke(disc(9, 9, 7), with: blue, style: pen)
            context.stroke(line([CGPoint(x: 2, y: 9), CGPoint(x: 16, y: 9)]), with: blue, style: thin)
            // Les méridiens de la face visible vont d'un bord à l'autre : c'est ce qui fait tourner la sphère.
            for offset in [0, 0.5] {
                let k = 9.33 * sin(((t / 1.8 + offset).truncatingRemainder(dividingBy: 1) - 0.5) * .pi)
                let meridian = Path { p in
                    p.move(to: CGPoint(x: 9, y: 2))
                    p.addCurve(to: CGPoint(x: 9, y: 16), control1: CGPoint(x: 9 + k, y: 2), control2: CGPoint(x: 9 + k, y: 16))
                }
                context.stroke(meridian, with: blue, style: thin)
            }
            return
        }
        let task = kind == "task"
        let ink = GraphicsContext.Shading.color(task ? .task : .ok)
        var ring = context
        ring.opacity = task ? 0.3 : 0.45
        ring.stroke(disc(9, 9, task ? 7 : 6.2), with: ink, style: StrokeStyle(lineWidth: 1.6))
        context.fill(disc(9, 9, 2.6), with: ink)
        if task {
            let a = t * 2 * .pi / 1.6 - .pi / 2
            context.fill(disc(9 + 7 * cos(a), 9 + 7 * sin(a), 2.1), with: ink)
        }
    }
}

/// Le geste affiché : ils s'enchaînent parfois plusieurs fois par seconde, l'écran, lui, reste calme (la règle de l'écran
/// web). Un geste plus bref que 0,4 s ne se montre pas, un geste montré tient au moins 2 s ; mot et signe changent ensemble.
struct CalmActivity<Content: View>: View {
    let kind: String
    @ViewBuilder let content: (String) -> Content
    @State private var shown: String?
    @State private var since = Date.now

    var body: some View {
        content(shown ?? kind)
            .task(id: kind) {
                guard let current = shown else { shown = kind; return }
                guard current != kind else { return }
                try? await Task.sleep(for: .seconds(max(0.4, 2 - Date.now.timeIntervalSince(since))))
                guard !Task.isCancelled else { return }
                shown = kind
                since = .now
            }
    }
}
