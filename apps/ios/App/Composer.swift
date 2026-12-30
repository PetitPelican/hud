// La saisie : un champ qui grandit, « + » pour joindre et régler, le micro, envoyer ou arrêter.
import HudKit
import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

struct Attachments: Equatable, Codable {
    struct TextFile: Codable { var name: String; var text: String }
    var pictures: [Picture] = []
    var files: [TextFile] = []
    var isEmpty: Bool { pictures.isEmpty && files.isEmpty }
    static func == (a: Attachments, b: Attachments) -> Bool { a.pictures.map(\.data) == b.pictures.map(\.data) && a.files.map(\.text) == b.files.map(\.text) }
    func message(_ text: String) -> String { ([text] + files.map(\.text)).filter { !$0.isEmpty }.joined(separator: "\n\n") }
}

/// La saisie d'un fil.
struct Composer: View {
    let sessionId: String
    let suggestion: String?
    @Binding var sheet: ThreadSheet?
    @Binding var focus: Bool
    @Environment(Store.self) private var store
    @State private var sending = false
    @State private var insert: InsertKind?
    @Environment(PadState.self) private var pad: PadState?

    /// Ce qui est joint sans être parti suit le fil : gardé avec le texte, pas avec l'écran.
    private var attachments: Attachments {
        get { store.attached[sessionId] ?? Attachments() }
        nonmutating set { store.attached[sessionId] = newValue.isEmpty ? nil : newValue }
    }

    private var text: Binding<String> { Binding(get: { store.drafts[sessionId] ?? "" }, set: { store.drafts[sessionId] = $0 }) }

    var body: some View {
        let session = store.session(sessionId)
        let empty = text.wrappedValue.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && attachments.isEmpty
        VStack(alignment: .leading, spacing: 8) {
            if let suggestion, empty, session?.working != true {
                Button(suggestion) { text.wrappedValue = suggestion }.buttonStyle(.glass).lineLimit(1)
            }
            if text.wrappedValue.hasPrefix("/"), !text.wrappedValue.contains(" ") { commands(session?.commands ?? []) }
            Field(
                text: text, attachments: Binding(get: { attachments }, set: { attachments = $0 }), focus: $focus, placeholder: "Répondre",
                stop: session?.working == true && empty ? { store.cancel(sessionId) } : nil,
                canSend: !empty && !sending,
                // Même quand l'agent attend une réponse : ce qui s'écrit ici est un message, il passe devant.
                send: { send() },
                sendNow: { send(now: true) },
                pills: pills(session),
                pop: pad == nil ? { options() } : nil
            ) {
                if let session, session.models?.isEmpty == false {
                    Button { sheet = .model } label: {
                        Text("Modèle")
                        Text(Labels.model(session.models ?? [], current: session.model))
                        Image(systemName: "bolt")
                    }
                }
                if let session, let modes = session.modes, !modes.isEmpty {
                    Button { sheet = .mode } label: {
                        Text("Autorisation")
                        Text(modes.first { $0.id == session.mode }.map { Labels.mode($0).name } ?? "")
                        Image(systemName: "hand.raised")
                    }
                }
                Menu("Plus") {
                    if session?.kind != "chat" {
                        Button("Fichier du projet") { insert = .file }
                        Button("Dossier") { insert = .folder }
                    }
                    if session?.commands?.isEmpty == false { Button("Commandes") { text.wrappedValue = "/"; focus = true } }
                    Button("Services branchés") { insert = .connectors }
                    Button("Extensions") { insert = .plugins }
                }
            }
        }
        .padding(.horizontal, 16).padding(.bottom, 8).padding(.top, 6)
        // « @ » en début de mot : le fichier du projet à citer.
        .onChange(of: text.wrappedValue) { old, new in
            guard new.count == old.count + 1, new.hasSuffix("@"), session?.kind != "chat", insert == nil else { return }
            if new.dropLast().last?.isWhitespace != false { insert = .file }
        }
        .onChange(of: pad?.send) { _, _ in if !empty && !sending { send() } }
        .sheet(item: $insert) { kind in
            InsertSheet(kind: kind, cwd: session?.cwd, provider: session?.provider ?? "claude") { snippet in
                var typed = text.wrappedValue
                if snippet.hasPrefix("@"), typed.hasSuffix("@") { typed.removeLast() }
                text.wrappedValue = typed.isEmpty || typed.hasSuffix(" ") ? typed + snippet : typed + " " + snippet
                focus = true
            }
        }
    }

    /// Le menu « + » de l'iPhone, sous les pièces jointes : la valeur au bout de la ligne.
    private func options() -> [[PopItem]] {
        let session = store.session(sessionId)
        var settings: [PopItem] = []
        if let session, session.models?.isEmpty == false {
            settings.append(PopItem(title: "Modèle", value: Labels.model(session.models ?? [], current: session.model), chevron: true) { sheet = .model })
        }
        if let session, let modes = session.modes, !modes.isEmpty {
            settings.append(PopItem(title: "Autorisation", value: modes.first { $0.id == session.mode }.map { Labels.mode($0).name }, chevron: true) { sheet = .mode })
        }
        var more: [PopItem] = []
        if session?.kind != "chat" {
            more.append(PopItem(title: "Fichier du projet") { insert = .file })
            more.append(PopItem(title: "Dossier") { insert = .folder })
        }
        if session?.commands?.isEmpty == false {
            more.append(PopItem(title: "Commandes") {
                text.wrappedValue = "/"
                focus = true
            })
        }
        more.append(PopItem(title: "Services branchés") { insert = .connectors })
        more.append(PopItem(title: "Extensions") { insert = .plugins })
        return [settings, [PopItem(title: "Plus", children: more)]]
    }

    /// Le modèle (avec l'effort) et l'autorisation, sous le texte, comme dans l'app Claude.
    private func pills(_ session: Session?) -> [FieldPill] {
        guard let session else { return [] }
        var out: [FieldPill] = []
        if session.models?.isEmpty == false {
            let effort = session.options?.first(where: Labels.isEffort).flatMap { o in o.value == "default" ? nil : o.choices.first { $0.id == o.value } }
            out.append(FieldPill(id: "model", title: Labels.model(session.models ?? [], current: session.model), detail: effort.map(Labels.choice)) { sheet = .model })
        }
        if session.modes?.isEmpty == false {
            let mode = session.modes?.first { $0.id == session.mode }
            let name = mode.map { Labels.mode($0).name } ?? "Autorisation"
            out.append(FieldPill(id: "mode", title: name, icon: pad == nil ? "hand.raised" : nil) { sheet = .mode })
        }
        return out
    }

    @ViewBuilder private func commands(_ all: [Command]) -> some View {
        let typed = text.wrappedValue.dropFirst().lowercased()
        let found = all.filter { typed.isEmpty || $0.name.lowercased().contains(typed) }
        if !found.isEmpty {
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(found) { c in
                        Button { text.wrappedValue = Labels.commandName(c) + " " } label: {
                            Group {
                                if pad == nil {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(Labels.commandName(c)).font(.body.monospaced())
                                        if let d = Labels.command(c) { Text(d).font(.footnote).foregroundStyle(Color.muted).lineLimit(1) }
                                    }
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                } else {
                                    HStack {
                                        Text(Labels.commandName(c))
                                        Spacer()
                                        Text(c.description ?? "").font(.footnote).foregroundStyle(Color.muted).lineLimit(1)
                                    }
                                }
                            }
                            .frame(minHeight: 52).contentShape(.rect)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 16)
            }
            .frame(maxHeight: 220)
            .fixedSize(horizontal: false, vertical: found.count < 5)
            .background(Color.card, in: .rect(cornerRadius: 22))
        }
    }

    private func send(now: Bool = false) {
        sending = true
        Task {
            if await store.send(sessionId, text: attachments.message(text.wrappedValue), images: attachments.pictures, now: now) {
                text.wrappedValue = ""
                attachments = Attachments()
            }
            sending = false
        }
    }
}

struct FieldPill: Identifiable {
    let id: String
    let title: String
    var detail: String?
    /** À la place du nom, quand la ligne est étroite. */
    var icon: String?
    let action: () -> Void
}

/// Le champ lui-même, partagé avec l'écran « nouvelle session ».
struct Field<Extra: View>: View {
    @Binding var text: String
    @Binding var attachments: Attachments
    @Binding var focus: Bool
    let placeholder: String
    var stop: (() -> Void)?
    let canSend: Bool
    let send: () -> Void
    /** L'éclair ; rien sur l'écran d'une nouvelle session. */
    var sendNow: (() -> Void)?
    var pills: [FieldPill]
    /** À l'iPhone : les groupes du menu « + » qui suivent les pièces jointes. */
    var pop: (() -> [[PopItem]])?
    /** Le clavier est à ce champ. */
    var typing: Binding<Bool>
    @ViewBuilder var extra: Extra

    @Environment(Store.self) private var store
    @State private var photos: [PhotosPickerItem] = []
    @State private var pickingPhotos = false
    @State private var pickingFile = false
    @State private var camera = false
    @State private var zoomed: Zoomed?
    @State private var dictation = Dictation()
    @State private var focused = false
    @Environment(PadState.self) private var pad: PadState?
    @AppStorage(SendKey.key) private var sendKey = "enter"

    init(text: Binding<String>, attachments: Binding<Attachments>, focus: Binding<Bool>, placeholder: String, stop: (() -> Void)? = nil,
         canSend: Bool, send: @escaping () -> Void, sendNow: (() -> Void)? = nil, pills: [FieldPill] = [], pop: (() -> [[PopItem]])? = nil, typing: Binding<Bool> = .constant(false), @ViewBuilder extra: () -> Extra) {
        (_text, _attachments, _focus) = (text, attachments, focus)
        (self.placeholder, self.stop, self.canSend, self.send, self.pills) = (placeholder, stop, canSend, send, pills)
        self.pop = pop
        self.sendNow = sendNow
        self.typing = typing
        self.extra = extra()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if !attachments.isEmpty { chips }
            if dictation.listening { listening } else { field }
        }
        .padding(8)
        .glassEffect(.regular, in: .rect(cornerRadius: 30))
        .onDrop(of: [.item], isTargeted: nil) { drop($0) }
        .photosPicker(isPresented: $pickingPhotos, selection: $photos, maxSelectionCount: 6, matching: .images)
        .onChange(of: photos) { _, chosen in Task { await load(chosen) } }
        .fileImporter(isPresented: $pickingFile, allowedContentTypes: [.text, .sourceCode, .json, .image, .data]) { result in
            if let url = try? result.get() { attach(url) }
        }
        .fullScreenCover(isPresented: $camera) { Camera { data in add(data) }.ignoresSafeArea() }
        .fullScreenCover(item: $zoomed) { SessionImageViewer(images: $0.images, index: $0.index) }
        .onChange(of: focus) { _, wanted in if wanted { focused = true; focus = false } }
        .onChange(of: focused) { _, now in typing.wrappedValue = now }
        .onDisappear { dictation.stop() }
        .onChange(of: pad?.attach) { _, _ in pickingFile = true }
    }

    /// Le texte au-dessus et les boutons dessous, comme dans l'app Claude ; sans réglage à montrer, une ligne.
    @ViewBuilder private var field: some View {
        if pad == nil && pills.isEmpty {
            HStack(alignment: .bottom, spacing: 8) {
                add
                input
                buttons
            }
            .buttonStyle(.plain)
        } else {
            VStack(alignment: .leading, spacing: 4) {
                input.padding(.horizontal, 10)
                HStack(spacing: 6) {
                    add
                    ForEach(pills) { pill in
                        Button(action: pill.action) {
                            if let icon = pill.icon {
                                Round(icon: icon)
                            } else {
                                // Le nom se lit toujours en entier : quand la ligne est étroite, c'est l'effort qui s'efface.
                                ViewThatFits(in: .horizontal) {
                                    HStack(spacing: 4) {
                                        Text(pill.title)
                                        if let detail = pill.detail { Text(detail).foregroundStyle(Color.muted) }
                                    }
                                    Text(pill.title)
                                }
                                .font(.subheadline).lineLimit(1).padding(.horizontal, 11).frame(height: 40).background(Color.raised, in: .capsule)
                            }
                        }
                        // La bulle prend la place libre avant l'espace qui la suit, sinon l'effort s'efface pour rien.
                        .layoutPriority(1)
                        .accessibilityLabel(pill.id == "model" ? "Modèle : \(pill.title) \(pill.detail ?? "")" : "Autorisation : \(pill.title)")
                    }
                    Spacer(minLength: 0).layoutPriority(-1)
                    buttons
                }
            }
            .buttonStyle(.plain)
        }
    }

    @ViewBuilder private var add: some View {
        if let pop {
            PopMenu(items: {
                [[
                    PopItem(title: "Appareil photo", disabled: !UIImagePickerController.isSourceTypeAvailable(.camera)) { camera = true },
                    PopItem(title: "Photos") { pickingPhotos = true },
                    PopItem(title: "Fichiers") { pickingFile = true },
                ] + (UIPasteboard.general.hasImages ? [PopItem(title: "Coller l'image") { paste() }] : [])] + pop()
            }) { Round(icon: "plus") }
            .accessibilityLabel("Ajouter")
        } else {
            Menu {
                Section {
                    Button("Appareil photo") { camera = true }.disabled(!UIImagePickerController.isSourceTypeAvailable(.camera))
                    Button("Photos") { pickingPhotos = true }
                    Button("Fichiers") { pickingFile = true }
                    if UIPasteboard.general.hasImages { Button("Coller l'image") { paste() } }
                }
                Section { extra }
            } label: { Round(icon: "plus") }
            .menuOrder(.fixed)
            .accessibilityLabel("Ajouter")
        }
    }

    private var input: some View {
        ComposerText(text: $text, focused: $focused, placeholder: placeholder, images: { add($0) },
                     sendKey: pad != nil && canSend ? (sendKey == "command" ? .command : []) : nil, send: send)
    }

    @ViewBuilder private var buttons: some View {
        Button {
            Task { if let why = await dictation.start() { store.notice = why } }
        } label: { Round(icon: "mic") }
        .accessibilityLabel("Dicter")
        if let sendNow, !text.isEmpty || !attachments.isEmpty {
            Button(action: sendNow) { Round(icon: "bolt") }.disabled(!canSend).accessibilityLabel("Envoyer tout de suite")
        }
        if let stop {
            Button(action: stop) { Round(icon: "stop.fill") }.accessibilityLabel("Arrêter")
        } else if pad != nil || !text.isEmpty || !attachments.isEmpty {
            // À l'iPhone, le bouton d'envoi n'apparaît qu'avec quelque chose à envoyer.
            Button(action: send) { Round(icon: "arrow.up", filled: true) }.disabled(!canSend).accessibilityLabel("Envoyer")
        }
    }

    private var listening: some View {
        HStack(spacing: 8) {
            Button { dictation.stop() } label: { Round(icon: "xmark") }.accessibilityLabel("Annuler la dictée")
            HStack(spacing: 2) {
                ForEach(Array(dictation.levels.enumerated()), id: \.offset) { _, level in
                    Capsule().fill(Color.ink).frame(width: 2.5, height: 4 + 24 * level)
                }
            }
            .frame(maxWidth: .infinity, alignment: .trailing).clipped()
            // Le texte dicté revient dans le champ : on le relit avant de l'envoyer.
            Button {
                let said = dictation.stop()
                if !said.isEmpty { text = text.isEmpty ? said : text + " " + said }
                focused = true
            } label: { Round(icon: "checkmark", filled: true) }.accessibilityLabel("Terminer la dictée")
        }
        .buttonStyle(.plain)
    }

    private struct Zoomed: Identifiable {
        let id = UUID()
        let images: [UIImage]
        let index: Int
    }

    private var chips: some View {
        let decoded: [(Int, UIImage)] = attachments.pictures.enumerated().compactMap { i, p in
            guard let data = Data(base64Encoded: p.data), let image = UIImage(data: data) else { return nil }
            return (i, image)
        }
        let all = decoded.map(\.1)
        return ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(Array(decoded.enumerated()), id: \.element.0) { pos, pair in
                    Button {
                        zoomed = Zoomed(images: all, index: pos)
                    } label: {
                        Image(uiImage: pair.1)
                            .resizable()
                            .scaledToFill()
                            .frame(width: 58, height: 58)
                            .clipShape(.rect(cornerRadius: 12))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Image jointe, toucher pour l'agrandir")
                    .overlay(alignment: .topTrailing) {
                        Button {
                            let idx = pair.0
                            if attachments.pictures.indices.contains(idx) { attachments.pictures.remove(at: idx) }
                        } label: {
                            Image(systemName: "xmark")
                                .font(.system(size: 9, weight: .bold))
                                .foregroundStyle(.white)
                                .frame(width: 18, height: 18)
                                .background(Color.black.opacity(0.7), in: .circle)
                                .frame(width: 28, height: 28, alignment: .topTrailing)
                                .contentShape(.rect)
                        }
                        .buttonStyle(.plain)
                        .padding(2)
                        .accessibilityLabel("Retirer l'image")
                    }
                }
                ForEach(Array(attachments.files.enumerated()), id: \.offset) { i, f in
                    Button { attachments.files.remove(at: i) } label: {
                        Label(f.name, systemImage: "xmark").font(.footnote).padding(10).background(Color.raised, in: .capsule)
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    private func load(_ chosen: [PhotosPickerItem]) async {
        for item in chosen {
            if let data = try? await item.loadTransferable(type: Data.self) { add(data) }
        }
        photos = []
    }

    private func add(_ data: Data) {
        guard attachments.pictures.count < 6 else { return store.notice = "Six images au plus par message." }
        do { attachments.pictures.append(try Attach.picture(data)) } catch { store.notice = error.localizedDescription }
    }

    private func paste() {
        if let data = UIPasteboard.general.image?.jpegData(compressionQuality: 0.9) { add(data) }
    }

    /// Une image ou un fichier lâché sur la saisie.
    private func drop(_ given: [NSItemProvider]) -> Bool {
        for item in given {
            _ = item.loadFileRepresentation(for: item.registeredContentTypes.first { $0.conforms(to: .image) } ?? item.registeredContentTypes.first ?? .item) { url, _, _ in
                // La copie prêtée par le système disparaît au retour : on en garde une.
                guard let url else { return }
                let kept = URL.temporaryDirectory.appending(path: UUID().uuidString).appending(path: url.lastPathComponent)
                try? FileManager.default.createDirectory(at: kept.deletingLastPathComponent(), withIntermediateDirectories: true)
                guard (try? FileManager.default.copyItem(at: url, to: kept)) != nil else { return }
                Task { @MainActor in
                    attach(kept)
                    try? FileManager.default.removeItem(at: kept.deletingLastPathComponent())
                }
            }
        }
        return !given.isEmpty
    }

    private func attach(_ url: URL) {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        do {
            let data = try Data(contentsOf: url)
            if UTType(filenameExtension: url.pathExtension)?.conforms(to: .image) == true { add(data) }
            else { attachments.files.append(.init(name: url.lastPathComponent, text: try Attach.text(name: url.lastPathComponent, data: data))) }
        } catch { store.notice = error.localizedDescription }
    }
}

struct Round: View {
    let icon: String
    var filled = false
    @Environment(\.isEnabled) private var enabled

    var body: some View {
        Image(systemName: icon)
            .font(.body.weight(.semibold))
            .foregroundStyle(filled ? Color.ground : Color.ink)
            .frame(width: 40, height: 40)
            .background(filled ? (enabled ? Color.amber : Color.amber.opacity(0.35)) : Color.raised, in: .circle)
            .contentShape(.circle)
    }
}

struct Camera: UIViewControllerRepresentable {
    var shot: (Data) -> Void
    @Environment(\.dismiss) private var dismiss

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_: UIImagePickerController, context _: Context) {}

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let parent: Camera
        init(_ parent: Camera) { self.parent = parent }

        func imagePickerController(_: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            if let data = (info[.originalImage] as? UIImage)?.jpegData(compressionQuality: 0.9) { parent.shot(data) }
            parent.dismiss()
        }

        func imagePickerControllerDidCancel(_: UIImagePickerController) { parent.dismiss() }
    }
}
