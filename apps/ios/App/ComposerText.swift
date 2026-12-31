// Le texte de la saisie. Un champ SwiftUI ne prend que du texte : le clavier n'y propose pas la
// capture d'écran copiée. Celui-ci accepte les images, qu'on colle depuis le clavier ou le menu.
import SwiftUI
import UniformTypeIdentifiers

struct ComposerText: UIViewRepresentable {
    @Binding var text: String
    @Binding var focused: Bool
    let placeholder: String
    var images: (Data) -> Void
    /** Clavier matériel : les touches de « Entrée » qui envoient ; `nil` : elle va à la ligne. */
    var sendKey: UIKeyModifierFlags?
    var send: () -> Void
    /** Prend toute la place qu'on lui donne et y défile : la page d'un message en attente. */
    var fill = false

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> Area {
        let view = Area()
        view.delegate = context.coordinator
        view.font = .preferredFont(forTextStyle: .body)
        view.adjustsFontForContentSizeCategory = true
        view.backgroundColor = .clear
        view.textColor = .label
        view.tintColor = UIColor(Color.amber)
        view.textContainerInset = UIEdgeInsets(top: 9, left: 0, bottom: 9, right: 0)
        view.textContainer.lineFragmentPadding = 0
        view.isScrollEnabled = false
        view.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        view.pasteConfiguration = UIPasteConfiguration(acceptableTypeIdentifiers: [UTType.image.identifier, UTType.text.identifier])
        return view
    }

    func updateUIView(_ view: Area, context: Context) {
        context.coordinator.parent = self
        if view.text != text {
            view.text = text
            view.selectedRange = NSRange(location: (text as NSString).length, length: 0)
        }
        view.hint.text = placeholder
        view.hint.isHidden = !text.isEmpty
        view.accessibilityLabel = placeholder
        view.accessibilityIdentifier = "saisie"
        view.images = images
        view.sendKey = sendKey
        view.send = send
        // Uniquement quand le lien `focused` change côté SwiftUI : jamais contre un repli natif en cours côté UIKit.
        if context.coordinator.lastFocused != focused {
            context.coordinator.lastFocused = focused
            if focused != view.isFirstResponder {
                let wanted = focused
                Task { @MainActor in
                    if wanted { view.becomeFirstResponder() } else { view.resignFirstResponder() }
                }
            }
        }
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: Area, context _: Context) -> CGSize? {
        guard let width = proposal.width, width > 0, width < .infinity else { return nil }
        if fill {
            uiView.isScrollEnabled = true
            return CGSize(width: width, height: proposal.height.flatMap { $0 < .infinity ? $0 : nil } ?? 200)
        }
        let line = uiView.font?.lineHeight ?? 22
        // Au-delà elle défile : plus haute, ses boutons passaient sous le clavier.
        let most = ceil(min(line * 7, (uiView.window?.bounds.height ?? 900) * 0.22)) + 18
        let height = ceil(uiView.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude)).height)
        uiView.isScrollEnabled = height > most
        return CGSize(width: width, height: min(height, most))
    }

    final class Coordinator: NSObject, UITextViewDelegate {
        var parent: ComposerText
        var lastFocused: Bool
        init(_ parent: ComposerText) {
            self.parent = parent
            self.lastFocused = parent.focused
        }

        func textViewDidChange(_ view: UITextView) {
            parent.text = view.text
            (view as? Area)?.hint.isHidden = !view.text.isEmpty
        }

        func textViewDidBeginEditing(_: UITextView) {
            lastFocused = true
            if !parent.focused { parent.focused = true }
        }

        func textViewDidEndEditing(_: UITextView) {
            lastFocused = false
            if parent.focused { parent.focused = false }
        }
    }

    final class Area: UITextView {
        let hint = UILabel()
        var images: (Data) -> Void = { _ in }
        var sendKey: UIKeyModifierFlags?
        var send: () -> Void = {}

        override init(frame: CGRect, textContainer: NSTextContainer?) {
            super.init(frame: frame, textContainer: textContainer)
            hint.textColor = .placeholderText
            hint.font = .preferredFont(forTextStyle: .body)
            hint.adjustsFontForContentSizeCategory = true
            hint.isAccessibilityElement = false
            hint.translatesAutoresizingMaskIntoConstraints = false
            addSubview(hint)
            // Glisser vers le bas sur une saisie courte ferme le clavier ; une saisie longue, elle, défile.
            let down = UIPanGestureRecognizer(target: self, action: #selector(dragged))
            down.cancelsTouchesInView = false
            addGestureRecognizer(down)
            NSLayoutConstraint.activate([
                hint.leadingAnchor.constraint(equalTo: frameLayoutGuide.leadingAnchor),
                hint.trailingAnchor.constraint(lessThanOrEqualTo: frameLayoutGuide.trailingAnchor),
                hint.topAnchor.constraint(equalTo: frameLayoutGuide.topAnchor, constant: 9),
            ])
        }

        @available(*, unavailable) required init?(coder _: NSCoder) { nil }

        private var picture: Bool { UIPasteboard.general.hasImages && !UIPasteboard.general.hasStrings }

        override func canPerformAction(_ action: Selector, withSender sender: Any?) -> Bool {
            if action == #selector(paste(_:)), picture { return true }
            return super.canPerformAction(action, withSender: sender)
        }

        override func paste(_ sender: Any?) {
            guard picture else { return super.paste(sender) }
            for image in UIPasteboard.general.images ?? [] { take(image) }
        }

        override func canPaste(_ providers: [NSItemProvider]) -> Bool {
            providers.contains { $0.canLoadObject(ofClass: UIImage.self) } || super.canPaste(providers)
        }

        override func paste(itemProviders: [NSItemProvider]) {
            let pictures = itemProviders.filter { $0.canLoadObject(ofClass: UIImage.self) && !$0.canLoadObject(ofClass: NSString.self) }
            guard !pictures.isEmpty else { return super.paste(itemProviders: itemProviders) }
            for provider in pictures {
                _ = provider.loadObject(ofClass: UIImage.self) { [weak self] image, _ in
                    guard let data = (image as? UIImage)?.jpegData(compressionQuality: 0.9) else { return }
                    Task { @MainActor in self?.images(data) }
                }
            }
        }

        private func take(_ image: UIImage) {
            if let data = image.jpegData(compressionQuality: 0.9) { images(data) }
        }

        override var keyCommands: [UIKeyCommand]? {
            guard let sendKey else { return super.keyCommands }
            let command = UIKeyCommand(input: "\r", modifierFlags: sendKey, action: #selector(sendNow))
            command.wantsPriorityOverSystemBehavior = true
            return [command]
        }

        @objc private func sendNow() { send() }

        @objc private func dragged(_ pan: UIPanGestureRecognizer) {
            let move = pan.translation(in: self)
            if !isScrollEnabled, move.y > 30, move.y > abs(move.x) { resignFirstResponder() }
        }
    }
}
