// Un fichier ouvert : texte numéroté, texte mis en forme, image, page. Et le moyen de le partager.
import HudKit
import SwiftUI

struct SessionFileViewer: View {
    let sessionId: String
    @State var path: String
    /// Les images du même dossier, pour passer de l'une à l'autre.
    var siblings: [String] = []
    @Environment(Store.self) private var store
    @State private var file: SessionFile?
    @State private var image: UIImage?
    @State private var shared: URL?
    @State private var problem: String?
    @State private var failure: String?
    @State private var source = false
    @State private var outline = false
    @State private var goto: Int?
    @State private var copied = false
    @State private var attempt = 0

    @AppStorage("fichier.retour") private var wrap = true
    @AppStorage("fichier.reperes") private var guides = true
    @AppStorage("fichier.espaces") private var spaces = false
    @AppStorage("fichier.tabulation") private var tab = 4
    @AppStorage("fichier.audela") private var beyond = false
    @AppStorage("fichier.htmlApercu") private var htmlPreview = true

    private var vector: Bool { path.lowercased().hasSuffix(".svg") }
    private var formatted: Bool { file?.kind == "html" || file?.kind == "markdown" }

    var body: some View {
        VStack(spacing: 0) {
            if let file {
                if formatted {
                    Picker("Affichage", selection: $source) {
                        Text("Aperçu").tag(false)
                        Text("Source").tag(true)
                    }
                    .pickerStyle(.segmented).padding(.horizontal, 16).padding(.bottom, 8)
                }
                if file.truncated == true && (source || file.kind == "text") {
                    Text("Le fichier est plus long : seul son début est montré ici.").font(.footnote).foregroundStyle(Color.accentText).padding(.bottom, 6)
                }
                content(file)
            } else if let problem {
                SessionRetry(message: problem) { attempt += 1 }
            } else {
                Text("Lecture…").foregroundStyle(Color.muted)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .ground()
        .navigationTitle(SessionFile.baseName(path))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                if let shared { ShareLink(item: shared) }
                Menu("Actions", systemImage: "ellipsis") { menu }
            }
            if siblings.count > 1, let i = siblings.firstIndex(of: path) {
                ToolbarItemGroup(placement: .bottomBar) {
                    Button("Image précédente", systemImage: "chevron.left") { path = siblings[i - 1] }.disabled(i == 0)
                    Spacer()
                    Text("\(i + 1) / \(siblings.count)").font(.footnote).monospacedDigit()
                    Spacer()
                    Button("Image suivante", systemImage: "chevron.right") { path = siblings[i + 1] }.disabled(i == siblings.count - 1)
                }
            }
        }
        .sheet(isPresented: $outline) { summary }
        .sessionAlert($failure)
        .task(id: "\(path) \(attempt)") { await load() }
    }

    @ViewBuilder private func content(_ file: SessionFile) -> some View {
        if file.kind == "image" && !vector {
            if let image { SessionZoomImage(image: image).ignoresSafeArea(edges: .bottom) }
            else if let problem { SessionRetry(message: problem) { attempt += 1 } }
            else { ProgressView().frame(maxHeight: .infinity) }
        } else if file.kind == "pdf" || vector || (file.kind == "html" && !source) {
            if let url = store.client?.sessionRawURL(file) { Web(url: url).ignoresSafeArea(edges: .bottom) }
        } else if file.kind == "markdown" && !source {
            ScrollView {
                MarkdownView(text: file.text ?? "").textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading).padding(16)
            }
        } else if let text = file.text {
            SessionCode(text: text, wrap: wrap, guides: guides, spaces: spaces, tab: tab, beyond: beyond, goto: $goto)
        } else {
            Text("Ce fichier binaire n'a pas d'aperçu texte.").foregroundStyle(Color.muted).frame(maxHeight: .infinity)
        }
    }

    @ViewBuilder private var menu: some View {
        if let file {
            // Le chemin et le poids : dans le menu, pas au-dessus du texte.
            Section("\(file.path) · \(SessionFile.size(file.size))") {}
            if file.text != nil {
                Button(copied ? "Contenu copié" : "Copier le contenu") { Task { await copyText(file) } }
            }
            if image != nil {
                Button(copied ? "Copié" : "Copier l'image") {
                    UIPasteboard.general.image = image
                    copied = true
                }
            }
            if file.kind == "markdown" { Button("Sommaire") { outline = true } }
        }
        SessionFileActions(sessionId: sessionId, path: path, failure: $failure)
        if file?.text != nil {
            Menu("Lecture") {
                Toggle("Retour à la ligne automatique", isOn: $wrap)
                Toggle("Repères d'indentation", isOn: $guides)
                Toggle("Afficher les espaces", isOn: $spaces)
                Toggle("Défilement au-delà de la fin", isOn: $beyond)
                Toggle("Ouvrir le HTML en aperçu", isOn: $htmlPreview)
                Picker("Taille de tabulation", selection: $tab) {
                    ForEach([2, 4, 8], id: \.self) { Text("\($0)").tag($0) }
                }
                .pickerStyle(.menu)
            }
        }
    }

    private var summary: some View {
        let titles = SessionFile.outline(file?.text ?? "")
        return CompactSheet(title: "Sommaire", expandable: true, maxCompactHeight: 420) {
            if titles.isEmpty {
                Text("Aucun titre dans ce fichier.")
                    .font(.subheadline)
                    .foregroundStyle(Color.muted)
                    .padding(.vertical, 8)
                    .padding(.horizontal, 4)
            } else {
                VStack(alignment: .leading, spacing: 2) {
                    ForEach(titles) { h in
                        Button {
                            source = true
                            goto = h.line
                            outline = false
                        } label: {
                            Text(h.title)
                                .font(.system(size: h.level == 1 ? 15 : 14, weight: h.level == 1 ? .semibold : .regular))
                                .foregroundStyle(h.level > 2 ? Color.muted : Color.ink)
                                .lineLimit(2)
                                .padding(.leading, CGFloat(h.level - 1) * 14)
                                .padding(.vertical, 7)
                                .padding(.horizontal, 8)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .contentShape(.rect)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
    }

    private func load() async {
        guard let client = store.client else { return }
        (file, image, shared, problem, goto, copied) = (nil, nil, nil, nil, nil, false)
        do {
            let read = try await client.sessionFile(sessionId, path: path)
            source = read.kind == "html" && !htmlPreview
            file = read
            // Le service ne sert pas un aperçu au-delà de 32 Mo.
            guard read.size <= 32 * 1024 * 1024 else { return }
            let data = try await client.sessionRaw(read)
            if read.kind == "image" { image = UIImage(data: data) }
            if read.kind == "image" && image == nil && !vector { problem = "Cette image ne s'affiche pas ici." }
            // Partager donne le fichier, pas son adresse : elle expire et reste privée.
            let folder = URL.temporaryDirectory.appending(path: "partage-" + UUID().uuidString)
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let copy = folder.appending(path: read.name)
            try data.write(to: copy, options: .completeFileProtection)
            shared = copy
        } catch {
            if Task.isCancelled { return }
            if file == nil || file?.kind == "image" { problem = sessionSay(error) }
        }
    }

    private func copyText(_ file: SessionFile) async {
        if file.truncated != true {
            UIPasteboard.general.string = file.text
            copied = true
            return
        }
        guard let client = store.client else { return }
        do {
            UIPasteboard.general.string = String(decoding: try await client.sessionRaw(file), as: UTF8.self)
            copied = true
        } catch { failure = sessionSay(error) }
    }
}

/// Des images en plein écran, pour les jointures du fil et de la saisie : pincer, copier, partager, passer à la suivante.
struct SessionImageViewer: View {
    let images: [UIImage]
    @State var index = 0
    @State private var copied = false
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Group {
                if images.indices.contains(index) { SessionZoomImage(image: images[index]).ignoresSafeArea(edges: .bottom) }
            }
            .ground()
            .navigationTitle(images.count > 1 ? "\(index + 1) / \(images.count)" : "Image")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Fermer", systemImage: "xmark") { dismiss() }.fontWeight(.light).foregroundStyle(Color.ink) }
                ToolbarItemGroup(placement: .topBarTrailing) {
                    if images.indices.contains(index) {
                        Button(copied ? "Copié" : "Copier", systemImage: copied ? "checkmark" : "doc.on.clipboard") {
                            UIPasteboard.general.image = images[index]
                            copied = true
                        }
                        ShareLink(item: Image(uiImage: images[index]), preview: SharePreview("Image", image: Image(uiImage: images[index])))
                    }
                }
                if images.count > 1 {
                    ToolbarItemGroup(placement: .bottomBar) {
                        Button("Image précédente", systemImage: "chevron.left") { index -= 1 }.disabled(index <= 0)
                        Spacer()
                        Button("Image suivante", systemImage: "chevron.right") { index += 1 }.disabled(index >= images.count - 1)
                    }
                }
            }
            .onChange(of: index) { _, _ in copied = false }
        }
    }
}

/// Le texte tel qu'il est : numéros de ligne, repères d'indentation, espaces montrés sur demande.
private struct SessionCode: View {
    let text: String
    let wrap: Bool
    let guides: Bool
    let spaces: Bool
    let tab: Int
    let beyond: Bool
    @Binding var goto: Int?
    @State private var lines: [String] = []
    @State private var widest = 0
    @ScaledMetric(relativeTo: .caption) private var size: CGFloat = 12

    var body: some View {
        GeometryReader { space in
            let gutter = CGFloat(String(max(1, lines.count)).count) * size * 0.62 + 4
            ScrollViewReader { reader in
                ScrollView(wrap ? .vertical : [.vertical, .horizontal]) {
                    LazyVStack(alignment: .leading, spacing: 1) {
                        ForEach(lines.indices, id: \.self) { i in
                            HStack(alignment: .firstTextBaseline, spacing: 8) {
                                Text("\(i + 1)").foregroundStyle(Color.muted.opacity(0.7)).frame(width: gutter, alignment: .trailing)
                                Text(shown(lines[i])).fixedSize(horizontal: !wrap, vertical: true)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                            }
                            .id(i + 1)
                        }
                    }
                    .font(.system(size: size, design: .monospaced))
                    .textSelection(.enabled)
                    .padding(.horizontal, 10)
                    .padding(.bottom, beyond ? space.size.height * 0.8 : 16)
                    // Sans retour à la ligne, la largeur se calcule : une liste paresseuse ne la connaît pas.
                    .frame(width: wrap ? space.size.width : max(space.size.width, gutter + CGFloat(widest) * size * 0.62 + 36), alignment: .leading)
                }
                .onChange(of: goto, initial: true) { _, line in
                    guard let line, !lines.isEmpty else { return }
                    reader.scrollTo(line, anchor: .top)
                    goto = nil
                }
                .onChange(of: lines.count) { _, _ in
                    guard let line = goto else { return }
                    reader.scrollTo(line, anchor: .top)
                    goto = nil
                }
            }
        }
        .task(id: "\(tab) \(text.count)") {
            let split = text.split(separator: "\n", omittingEmptySubsequences: false).map { String($0.hasSuffix("\r") ? $0.dropLast() : $0) }
            widest = split.map { line in line.count + line.count(where: { c in c == "\t" }) * (tab - 1) }.max() ?? 0
            lines = split
        }
    }

    private func shown(_ line: String) -> AttributedString {
        var out = AttributedString()
        var column = 0
        var leading = true
        var run = ""
        func flush() {
            out += AttributedString(run)
            run = ""
        }
        func faint(_ s: String) {
            flush()
            var a = AttributedString(s)
            a.foregroundColor = Color.muted.opacity(0.5)
            out += a
        }
        for c in line {
            if c == " " || c == "\t" {
                let width = c == "\t" ? tab - column % tab : 1
                for k in 0..<width {
                    if guides && leading && column > 0 && column % tab == 0 { faint("│") }
                    else if spaces && c == "\t" && k == 0 { faint("→") }
                    else if spaces && c == " " { faint("·") }
                    else { run += " " }
                    column += 1
                }
            } else {
                leading = false
                run.append(c)
                column += 1
            }
        }
        flush()
        return out.characters.isEmpty ? AttributedString(" ") : out
    }
}

/// Une image qu'on pince, qu'on déplace, et qu'un double toucher passe de « ajustée » à « taille réelle ».
private struct SessionZoomImage: UIViewRepresentable {
    let image: UIImage

    func makeUIView(context: Context) -> Scroll { Scroll() }
    func updateUIView(_ view: Scroll, context: Context) { view.show(image) }

    final class Scroll: UIScrollView, UIScrollViewDelegate {
        private let picture = UIImageView()
        private var fitted = CGSize.zero

        override init(frame: CGRect) {
            super.init(frame: frame)
            delegate = self
            minimumZoomScale = 1
            maximumZoomScale = 8
            picture.contentMode = .scaleAspectFit
            picture.isAccessibilityElement = true
            picture.accessibilityLabel = "Image"
            addSubview(picture)
            let tap = UITapGestureRecognizer(target: self, action: #selector(toggle))
            tap.numberOfTapsRequired = 2
            addGestureRecognizer(tap)
        }

        required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

        func show(_ image: UIImage) {
            guard picture.image !== image else { return }
            picture.image = image
            fitted = .zero
            setNeedsLayout()
        }

        override func layoutSubviews() {
            super.layoutSubviews()
            guard fitted != bounds.size, bounds.width > 0 else { return }
            fitted = bounds.size
            zoomScale = 1
            picture.frame = bounds
            contentSize = bounds.size
        }

        func viewForZooming(in scrollView: UIScrollView) -> UIView? { picture }

        /// Un pixel de l'image pour un pixel de l'écran.
        @objc private func toggle() {
            guard let image = picture.image, bounds.width > 0, bounds.height > 0 else { return }
            let fit = min(bounds.width / image.size.width, bounds.height / image.size.height)
            let real = 1 / (max(1, traitCollection.displayScale) * fit)
            setZoomScale(zoomScale > 1.01 ? 1 : min(maximumZoomScale, max(2, real)), animated: true)
        }
    }
}
