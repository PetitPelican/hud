// L'écran d'un terminal du Mac : SwiftTerm, et sa liaison à lui, qui se reprend seule.
// Seul fichier à importer SwiftTerm : ses « Color » et « Terminal » heurtent ceux d'à côté.
import HudKit
import SwiftTerm
import SwiftUI

@MainActor @Observable
final class SessionTermLink: NSObject, @preconcurrency TerminalViewDelegate {
    let screen: TerminalView
    /// Le terminal montré.
    private(set) var termId: String?
    var terminals: [SessionTerminal] = []
    private(set) var online = false
    var control = false { didSet { if screen.controlModifier != control { screen.controlModifier = control } } }
    var failure: String?

    @ObservationIgnored private var socket: URLSessionWebSocketTask?
    @ObservationIgnored private var loop: Task<Void, Never>?
    @ObservationIgnored private var sessionId = ""
    /// Ce qu'on relit ne doit rien renvoyer au shell : ses anciennes questions ont déjà leur réponse.
    @ObservationIgnored private var muted = false
    @ObservationIgnored private var dark: Bool?
    @ObservationIgnored private var released: NSObjectProtocol?

    override init() {
        screen = TerminalView(frame: .zero, font: .monospacedSystemFont(ofSize: 12.5, weight: .regular))
        super.init()
        screen.terminalDelegate = self
        // La rangée de touches est la nôtre, visible même clavier fermé.
        screen.inputAccessoryView = nil
        screen.getTerminal().changeHistorySize(5000)
        screen.getTerminal().setCursorStyle(.steadyBlock)
    }

    // ── la liaison ──

    var running: Bool { loop != nil }

    func start(_ client: HudClient, sessionId: String) {
        stop()
        self.sessionId = sessionId
        // Ctrl ne vaut que pour la touche suivante : l'écran le relâche de lui-même.
        released = NotificationCenter.default.addObserver(forName: Notification.Name("SwiftTerm.TerminalView.controlModifierReset"), object: screen, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.control = false }
        }
        loop = Task { [weak self] in
            var attempt = 0
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(Backoff.delay(attempt: attempt)))
                if Task.isCancelled { return }
                let ws = client.socket()
                self?.socket = ws
                ws.resume()
                if let id = self?.termId { self?.attach(id) }
                do {
                    while !Task.isCancelled {
                        let message = try await ws.receive()
                        attempt = 0
                        self?.online = true
                        guard case .string(let text) = message, let said = try? JSONDecoder().decode(TerminalMessage.self, from: Data(text.utf8)) else { continue }
                        self?.take(said)
                    }
                } catch {}
                ws.cancel(with: .goingAway, reason: nil)
                self?.online = false
                attempt += 1
            }
        }
    }

    func stop() {
        if let termId { say(TerminalMessage.detach(termId)) }
        loop?.cancel()
        loop = nil
        socket?.cancel(with: .goingAway, reason: nil)
        socket = nil
        online = false
        if let released { NotificationCenter.default.removeObserver(released) }
        released = nil
    }

    private func say(_ frame: String) { socket?.send(.string(frame)) { _ in } }

    private func attach(_ id: String) {
        say(TerminalMessage.attach(id))
        let terminal = screen.getTerminal()
        say(TerminalMessage.resize(id, cols: terminal.cols, rows: terminal.rows))
    }

    private func take(_ message: TerminalMessage) {
        switch message {
        case .data(let id, let data, let reset) where id == termId:
            online = true
            if reset {
                screen.getTerminal().resetToInitialState()
                muted = true
                screen.feed(text: data)
                muted = false
            } else {
                screen.feed(text: data)
            }
        case .list(let session, let list) where session == sessionId:
            terminals = list
        case .failure(let message):
            failure = message
        default:
            break
        }
    }

    func show(_ id: String?) {
        guard id != termId else { return }
        if let termId { say(TerminalMessage.detach(termId)) }
        termId = id
        screen.getTerminal().resetToInitialState()
        screen.feed(text: "")
        if let id { attach(id) }
    }

    // ── les touches ──

    func type(_ text: String) {
        guard let termId else { return }
        // Le service n'accepte que 64 000 caractères à la fois.
        var rest = Substring(text)
        repeat {
            say(TerminalMessage.input(termId, String(rest.prefix(16_000))))
            rest = rest.dropFirst(16_000)
        } while !rest.isEmpty
    }

    func arrow(_ letter: String) { type((screen.getTerminal().applicationCursor ? "\u{1b}O" : "\u{1b}[") + letter) }

    func keyboard() {
        if screen.isFirstResponder { _ = screen.resignFirstResponder() }
        else { _ = screen.becomeFirstResponder() }
    }

    // ── les couleurs de l'écran web ──

    func paint(dark: Bool) {
        guard self.dark != dark else { return }
        self.dark = dark
        let night: [UInt32] = [0x3a3a37, 0xff3a30, 0x32d74b, 0xffd014, 0x0099ff, 0xff2c56, 0xb796ff, 0xeaecf0, 0x828282, 0xff5047, 0x32d74b, 0xffd014, 0x0087ee, 0xff2c56, 0xb796ff, 0xededed]
        let day: [UInt32] = [0x2b2b29, 0xb03f2a, 0x3a7247, 0x87600c, 0x2c5fb3, 0x7d4b99, 0x1f6f6b, 0x6b6a65, 0x6b6a65, 0xb5412b, 0x3d7649, 0x8a630e, 0x3769bf, 0x8a56a6, 0x21726e, 0x3a3a37]
        screen.installColors((dark ? night : day).map { hex in
            SwiftTerm.Color(red: UInt16(hex >> 16 & 0xff) * 257, green: UInt16(hex >> 8 & 0xff) * 257, blue: UInt16(hex & 0xff) * 257)
        })
        screen.nativeForegroundColor = dark ? .white : UIColor(red: 20 / 255, green: 20 / 255, blue: 19 / 255, alpha: 1)
        screen.nativeBackgroundColor = dark ? UIColor(white: 0.063, alpha: 1) : .white
        screen.backgroundColor = dark ? UIColor(white: 0.063, alpha: 1) : .white
        screen.caretColor = .systemBlue
        screen.keyboardAppearance = dark ? .dark : .light
    }

    // ── ce que SwiftTerm demande ──

    func send(source: TerminalView, data: ArraySlice<UInt8>) {
        if !muted { type(String(decoding: data, as: UTF8.self)) }
    }

    func sizeChanged(source: TerminalView, newCols: Int, newRows: Int) {
        if let termId { say(TerminalMessage.resize(termId, cols: newCols, rows: newRows)) }
    }

    func setTerminalTitle(source: TerminalView, title: String) {}
    func hostCurrentDirectoryUpdate(source: TerminalView, directory: String?) {}
    func scrolled(source: TerminalView, position: Double) {}
    func rangeChanged(source: TerminalView, startY: Int, endY: Int) {}

    func requestOpenLink(source: TerminalView, link: String, params: [String: String]) {
        if let url = URL(string: link), url.scheme == "https" { UIApplication.shared.open(url) }
    }

    func clipboardCopy(source: TerminalView, content: Data) {
        // Un texte relu ne touche pas au presse-papiers.
        if !muted { UIPasteboard.general.string = String(decoding: content, as: UTF8.self) }
    }
}

struct SessionTermScreen: UIViewRepresentable {
    let link: SessionTermLink
    @Environment(\.colorScheme) private var scheme

    func makeUIView(context: Context) -> TerminalView {
        link.paint(dark: scheme == .dark)
        return link.screen
    }

    func updateUIView(_ view: TerminalView, context: Context) { link.paint(dark: scheme == .dark) }
}
