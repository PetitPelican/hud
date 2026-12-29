// Une animation par geste : d'un coup d'œil, on sait ce que fait l'agent (25/12). La réflexion garde le
// logo de HUD ; le programme resté en fond a la sienne, en violet. Sans mouvement si le système le refuse.
import SwiftUI

struct ActivityGlyph: View {
    /** "think", "write", "execute", "read", "search", "edit", "fetch", ou "task" pour ce qui tourne en fond. */
    let kind: String
    var size: CGFloat = 18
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

    var body: some View {
        Group {
            if kind == "think" {
                HudLoader(size: size - 2)
            } else {
                TimelineView(.animation(minimumInterval: 1 / 30, paused: still)) { clock in
                    Canvas { context, canvas in
                        context.scaleBy(x: canvas.width / 18, y: canvas.height / 18)
                        draw(&context, at: still ? 0 : clock.date.timeIntervalSinceReferenceDate)
                    }
                }
                .frame(width: size, height: size)
            }
        }
        .accessibilityElement()
        .accessibilityLabel(Self.verb(kind))
    }

    private func draw(_ context: inout GraphicsContext, at t: Double) {
        let ink = GraphicsContext.Shading.color(kind == "task" ? .task : kind == "serve" ? .ok : kind == "fetch" ? .live : .accentText)
        let pen = StrokeStyle(lineWidth: 1.6, lineCap: .round, lineJoin: .round)
        func path(_ points: [(Double, Double)]) -> Path {
            Path { p in p.addLines(points.map { CGPoint(x: $0.0, y: $0.1) }) }
        }
        func disc(_ x: Double, _ y: Double, _ r: Double) -> Path { Path(ellipseIn: CGRect(x: x - r, y: y - r, width: 2 * r, height: 2 * r)) }

        switch kind {
        case "write": // trois points qui sautillent
            for i in 0..<3 { context.fill(disc(4 + Double(i) * 5, 10 - max(0, sin(t * 6 - Double(i) * 0.9)) * 3.5, 1.7), with: ink) }
        case "execute": // une invite, le curseur clignote
            context.stroke(path([(3, 5), (7.5, 9), (3, 13)]), with: ink, style: pen)
            if t.truncatingRemainder(dividingBy: 1) < 0.55 { context.stroke(path([(9.5, 13), (15, 13)]), with: ink, style: pen) }
        case "read": // des lignes parcourues l'une après l'autre
            let at = Int(t * 3) % 3
            for i in 0..<3 {
                var row = context
                row.opacity = i == at ? 1 : 0.3
                row.stroke(path([(3, 5 + Double(i) * 4), (i == 2 ? 11 : 15, 5 + Double(i) * 4)]), with: ink, style: pen)
            }
        case "search": // la loupe qui balaie
            let x = 7.5 + cos(t * 4) * 1.8, y = 7.5 + sin(t * 4) * 1.8
            context.stroke(disc(x, y, 4), with: ink, style: pen)
            context.stroke(path([(x + 2.9, y + 2.9), (x + 5.4, y + 5.4)]), with: ink, style: pen)
        case "edit": // le crayon qui écrit sa ligne
            let k = (t * 1.1).truncatingRemainder(dividingBy: 1)
            let x = 3 + k * 7
            context.stroke(path([(x, 12), (x + 6, 4)]), with: ink, style: StrokeStyle(lineWidth: 2.6, lineCap: .round))
            context.stroke(path([(3, 15), (x + 0.5, 15)]), with: ink, style: pen)
        case "fetch": // le web : un globe qui tourne
            context.fill(disc(9, 9, 7), with: .color(.live.opacity(0.18)))
            context.stroke(disc(9, 9, 7), with: ink, style: pen)
            let thin = StrokeStyle(lineWidth: 1.1, lineCap: .round)
            context.stroke(path([(2, 9), (16, 9)]), with: ink, style: thin)
            // Les méridiens de la face visible vont d'un bord à l'autre : c'est ce qui fait tourner la sphère.
            for offset in [0, 0.5] {
                let k = 9.33 * sin(((t / 1.8 + offset).truncatingRemainder(dividingBy: 1) - 0.5) * .pi)
                let meridian = Path { p in
                    p.move(to: CGPoint(x: 9, y: 2))
                    p.addCurve(to: CGPoint(x: 9, y: 16), control1: CGPoint(x: 9 + k, y: 2), control2: CGPoint(x: 9 + k, y: 16))
                }
                context.stroke(meridian, with: ink, style: thin)
            }
        case "serve": // une page servie : balise verte qui rayonne doucement
            if still {
                var halo = context
                halo.opacity = 0.45
                halo.stroke(disc(9, 9, 6.2), with: ink, style: StrokeStyle(lineWidth: 1.4))
            } else {
                let p = (t / 2.2).truncatingRemainder(dividingBy: 1)
                let eased = 1 - pow(1 - p, 2)
                var wave = context
                wave.opacity = (1 - eased) * 0.8
                wave.stroke(disc(9, 9, 2.8 + eased * 4.8), with: ink, style: StrokeStyle(lineWidth: 1.4))
            }
            context.fill(disc(9, 9, 2.6), with: ink)
        default: // en fond : un point en orbite autour d'un autre
            var orbit = context
            orbit.opacity = 0.3
            orbit.stroke(disc(9, 9, 7), with: ink, style: pen)
            context.fill(disc(9, 9, 2.6), with: ink)
            let a = t * 2 * .pi / 1.6 - .pi / 2
            context.fill(disc(9 + 7 * cos(a), 9 + 7 * sin(a), 2.1), with: ink)
        }
    }
}
