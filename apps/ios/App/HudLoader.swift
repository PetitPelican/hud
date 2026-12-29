// Le logo de HUD qui travaille, repris de l'écran web : les arches du H, du U puis du D, l'une dans
// l'autre, et le point qui saute. Sans animation si le système la refuse.
import SwiftUI

struct HudLoader: View {
    var size: CGFloat = 20
    @Environment(\.accessibilityReduceMotion) private var still

    private struct Shape { let points: [Double]; let dot: (x: Double, y: Double, r: Double, alpha: Double) }
    private static let shapes = [
        Shape(points: [30, 82, 30, 70, 30, 62, 30, 52, 30, 38, 39, 31, 50, 31, 61, 31, 70, 38, 70, 52, 70, 62, 70, 70, 70, 82], dot: (30, 17, 6.2, 1)),
        Shape(points: [30, 22, 30, 34, 30, 42, 30, 52, 30, 66, 39, 73, 50, 73, 61, 73, 70, 66, 70, 52, 70, 42, 70, 34, 70, 22], dot: (50, 22, 4.6, 0.45)),
        Shape(points: [24, 30, 36, 30, 44, 30, 54, 30, 68, 30, 75, 39, 75, 50, 75, 61, 68, 70, 54, 70, 44, 70, 36, 70, 24, 70], dot: (24, 50, 4.6, 0.45)),
    ]

    var body: some View {
        TimelineView(.animation(paused: still)) { clock in
            Canvas { context, canvas in draw(&context, canvas, at: still ? 0 : clock.date.timeIntervalSinceReferenceDate) }
        }
        // La lueur déborde du dessin : la toile est plus grande que la place qu'il prend.
        .frame(width: size * 1.6, height: size * 1.6)
        .padding(-size * 0.3)
    }

    private func draw(_ context: inout GraphicsContext, _ canvas: CGSize, at time: Double) {
        let hold = 0.34, move = 0.86, step = hold + move
        let cycle = time.truncatingRemainder(dividingBy: step * Double(Self.shapes.count))
        let index = min(Self.shapes.count - 1, Int(cycle / step))
        let from = Self.shapes[index], to = Self.shapes[(index + 1) % Self.shapes.count]
        let raw = max(0, (cycle - Double(index) * step - hold) / move)
        let k = raw <= 0 ? 0 : raw >= 1 ? 1 : raw < 0.5 ? pow(2, 10 * (2 * raw - 1)) / 2 : (2 - pow(2, -10 * (2 * raw - 1))) / 2
        func mix(_ a: Double, _ b: Double) -> Double { a + (b - a) * k }

        let p = zip(from.points, to.points).map(mix)
        var arch = Path()
        arch.move(to: CGPoint(x: p[0], y: p[1]))
        for i in stride(from: 2, to: p.count, by: 6) {
            arch.addCurve(to: CGPoint(x: p[i + 4], y: p[i + 5]), control1: CGPoint(x: p[i], y: p[i + 1]), control2: CGPoint(x: p[i + 2], y: p[i + 3]))
        }
        let breath = 0.5 + 0.5 * sin(time * 2.8)
        let r = mix(from.dot.r, to.dot.r) * (0.94 + 0.08 * breath) * 1.08
        let dot = CGRect(x: mix(from.dot.x, to.dot.x) - r, y: mix(from.dot.y, to.dot.y) - sin(k * .pi) * 6.5 - r, width: 2 * r, height: 2 * r)

        let unit = size / 100
        context.translateBy(x: (canvas.width - size) / 2, y: (canvas.height - size) / 2)
        context.scaleBy(x: unit, y: unit)
        context.addFilter(.shadow(color: .amber.opacity(0.7), radius: size * (0.08 + 0.05 * breath)))
        context.drawLayer { layer in
            layer.stroke(arch, with: .color(.amber), style: .init(lineWidth: 15, lineCap: .round, lineJoin: .round))
            // Le creux de l'arche laisse voir le fond, quel qu'il soit.
            var hollow = layer
            hollow.blendMode = .destinationOut
            hollow.stroke(arch, with: .color(.black), style: .init(lineWidth: 5.8, lineCap: .round, lineJoin: .round))
            layer.fill(Path(ellipseIn: dot), with: .color(.amber.opacity(mix(from.dot.alpha, to.dot.alpha))))
        }
    }
}
