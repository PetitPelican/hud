// La file d'attente : un panneau sur la saisie, repliable et de hauteur bornée ; chaque ligne se tire par sa
// poignée, part tout de suite, monte, descend ou se retire. Un toucher ouvre le message en entier, en pleine page.
import HudKit
import PhotosUI
import SwiftUI

struct QueueView: View {
    let sessionId: String
    let queued: [Queued]
    let paused: Bool
    /** Le clavier est ouvert : la file se réduit à son titre, la saisie passe devant. */
    var tight = false
    /** Le message qu'on ouvre : la page est au fil, elle survit à une file qui se vide. */
    @Binding var opened: QueuedRef?
    @Environment(Store.self) private var store
    @State private var open = true
    @State private var clearing = false
    @State private var heights: [String: CGFloat] = [:]
    @State private var tall: CGFloat = 0
    @State private var drag: (id: String, from: Int, dy: CGFloat)?
    @State private var loaded: [String: UIImage] = [:]
    @State private var zoomed: Zoom?

    var body: some View {
        VStack(spacing: 0) {
            header
            if shown {
                Color.line.frame(height: 1)
                // La hauteur des lignes, et pas plus de trois environ : la saisie garde sa place.
                ScrollView {
                    rows.onGeometryChange(for: CGFloat.self) { $0.size.height } action: { tall = $0 }
                }
                .scrollBounceBehavior(.basedOnSize)
                .frame(height: tall > 0 ? min(tall, 240) : nil)
            }
        }
        .background(Color.raised, in: .rect(cornerRadius: 16))
        .overlay(RoundedRectangle(cornerRadius: 16).strokeBorder(Color.line))
        .clipShape(.rect(cornerRadius: 16))
        .accessibilityElement(children: .contain)
        .accessibilityLabel("File d'attente des messages")
        .confirmationDialog("Vider la file d'attente ?", isPresented: $clearing, titleVisibility: .visible) {
            Button("Vider", role: .destructive) { store.queueClear(sessionId) }
        }
        .fullScreenCover(item: $zoomed) { SessionImageViewer(images: $0.images, index: $0.index) }
        .onAppear { if tight { open = false } }
        .onChange(of: tight) { _, now in if now { open = false } }
        .task(id: queued.flatMap(\.images)) {
            guard let client = store.client else { return }
            for name in queued.flatMap(\.images) where loaded[name] == nil {
                if let data = try? await client.data(client.request("api/sessions/\(sessionId)/attachments/\(name)")) { loaded[name] = UIImage(data: data) }
            }
        }
    }

    /** Clavier ouvert, la file et la saisie ne tiennent pas ensemble : l'une à la fois. */
    private var shown: Bool { open && !tight }

    private var header: some View {
        HStack(spacing: 8) {
            Button {
                if tight { UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil) }
                withAnimation(.snappy) { open = tight || !open }
            } label: {
                HStack(spacing: 7) {
                    Image(systemName: "chevron.right").font(.caption2.weight(.semibold)).foregroundStyle(Color.muted).rotationEffect(.degrees(shown ? 90 : 0))
                    Text("File d'attente").fontWeight(.medium).foregroundStyle(Color.ink)
                    Text("\(queued.count)").font(.caption2.monospacedDigit()).foregroundStyle(Color.muted)
                        .padding(.horizontal, 7).padding(.vertical, 2).background(Color.card, in: .capsule)
                    if paused {
                        Text("En pause").font(.caption2.weight(.medium)).foregroundStyle(Color.accentText)
                            .padding(.horizontal, 7).padding(.vertical, 2).background(Color.amber.opacity(0.15), in: .capsule)
                    }
                    Spacer(minLength: 0)
                }
                .lineLimit(1).frame(minHeight: 36).contentShape(.rect)
            }
            Button(paused ? "Reprendre" : "Pause") { store.queuePause(sessionId, !paused) }.frame(minHeight: 36)
            Button("Tout vider") { clearing = true }.frame(minHeight: 36)
        }
        .buttonStyle(.plain).font(.footnote).foregroundStyle(Color.muted)
        .padding(.horizontal, 12)
    }

    private var rows: some View {
        VStack(spacing: 0) {
            ForEach(Array(queued.enumerated()), id: \.element.id) { i, q in
                if i > 0 { Color.line.frame(height: 1) }
                row(i, q)
                    .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { heights[q.id] = $0 }
                    .background(drag?.id == q.id ? Color.card : .clear)
                    .offset(y: shift(i, q))
                    .zIndex(drag?.id == q.id ? 1 : 0)
            }
        }
    }

    /** En haut la place et les boutons, dessous le texte sur toute la largeur. */
    private func row(_ i: Int, _ q: Queued) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                if queued.count > 1 { handle(i, q) }
                Text(!paused && i == 0 ? "Suivant" : "#\(i + 1)").font(.caption2.monospacedDigit()).foregroundStyle(Color.muted)
                if let from = q.from { Text(from).font(.caption2.weight(.semibold)).foregroundStyle(Color.accentText).lineLimit(1) }
                Spacer(minLength: 0)
                HStack(spacing: 4) {
                    icon("bolt", "Envoyer maintenant") { store.queueSendNow(sessionId, q.id) }
                    if queued.count > 1 {
                        icon("chevron.up", "Monter dans la file", off: i == 0) { store.queueMove(sessionId, q.id, to: i - 1) }
                        icon("chevron.down", "Descendre dans la file", off: i == queued.count - 1) { store.queueMove(sessionId, q.id, to: i + 1) }
                    }
                    icon("pencil", "Modifier ce message") { opened = QueuedRef(id: q.id, writing: true) }
                    icon("xmark", "Retirer ce message") { store.unqueue(sessionId, q.id) }
                }
            }
            Button { opened = QueuedRef(id: q.id, writing: false) } label: {
                Text(line(q)).font(.subheadline).foregroundStyle(q.text.isEmpty ? Color.muted : Color.ink)
                    .lineLimit(3).multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading).contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityHint("Ouvre le message en entier")
            .padding(.trailing, 6).padding(.bottom, 6)
            if !q.images.isEmpty || !q.added.isEmpty { thumbs(q) }
        }
        .padding(.leading, 12).padding(.trailing, 6).padding(.top, 2)
    }

    /** Les images d'un message en attente, en miniature ; un toucher les montre en grand. */
    private func thumbs(_ q: Queued) -> some View {
        let shown = q.images.compactMap { loaded[$0] } + q.added.compactMap(image)
        return ScrollView(.horizontal) {
            HStack(spacing: 6) {
                ForEach(q.images, id: \.self) { name in thumb(loaded[name], among: shown) }
                ForEach(Array(q.added.enumerated()), id: \.offset) { _, p in thumb(image(p), among: shown) }
            }
        }
        .scrollIndicators(.hidden)
        .padding(.bottom, 4)
    }

    private func thumb(_ picture: UIImage?, among all: [UIImage]) -> some View {
        Button {
            if let picture, let at = all.firstIndex(of: picture) { zoomed = Zoom(images: all, index: at) }
        } label: { tile(picture) }
        .buttonStyle(.plain)
        .accessibilityLabel("Image jointe, toucher pour l'agrandir")
    }

    private func tile(_ picture: UIImage?) -> some View { QueuedTile(picture: picture) }

    private func image(_ p: Picture) -> UIImage? { Data(base64Encoded: p.data).flatMap { UIImage(data: $0) } }

    private func line(_ q: Queued) -> String {
        let n = q.images.count + q.added.count
        return q.text.isEmpty ? "\(n) image\(n > 1 ? "s" : "")" : q.text
    }

    private func icon(_ symbol: String, _ label: String, off: Bool = false, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol).font(.footnote).frame(width: 30, height: 36).contentShape(.rect)
        }
        .buttonStyle(.plain).foregroundStyle(Color.muted).disabled(off).opacity(off ? 0.25 : 1).accessibilityLabel(label)
    }

    /// Les six points : la ligne suit le doigt, les autres lui font place, elle tombe au lâcher.
    private func handle(_ i: Int, _ q: Queued) -> some View {
        VStack(spacing: 3) {
            ForEach(0..<3, id: \.self) { _ in
                HStack(spacing: 3) { ForEach(0..<2, id: \.self) { _ in Circle().frame(width: 2.5, height: 2.5) } }
            }
        }
        .foregroundStyle(Color.muted)
        .frame(width: 20, height: 36)
        .contentShape(.rect)
        .highPriorityGesture(
            DragGesture(minimumDistance: 2, coordinateSpace: .global)
                .onChanged { drag = (q.id, i, $0.translation.height) }
                .onEnded { _ in
                    if let drag, landing(drag) != drag.from { store.queueMove(sessionId, drag.id, to: landing(drag)) }
                    drag = nil
                }
        )
        .accessibilityHidden(true)
    }

    /// La place où tomberait la ligne tirée : on passe une voisine quand on en dépasse la moitié.
    private func landing(_ drag: (id: String, from: Int, dy: CGFloat)) -> Int {
        var place = drag.from
        var left = abs(drag.dy)
        let step = drag.dy > 0 ? 1 : -1
        while queued.indices.contains(place + step) {
            let height = heights[queued[place + step].id] ?? 42
            if left < height / 2 { break }
            left -= height
            place += step
        }
        return place
    }

    private func shift(_ i: Int, _ q: Queued) -> CGFloat {
        guard let drag else { return 0 }
        if drag.id == q.id { return drag.dy }
        let to = landing(drag)
        let height = (heights[drag.id] ?? 42) + 1
        if i > drag.from && i <= to { return -height }
        if i < drag.from && i >= to { return height }
        return 0
    }
}

/** Le message de la file qu'on ouvre ; `writing` : clavier sorti d'emblée. */
struct QueuedRef: Identifiable {
    let id: String
    let writing: Bool
}

private struct QueuedTile: View {
    let picture: UIImage?

    var body: some View {
        Color.card.frame(width: 56, height: 56)
            .overlay {
                if let picture { Image(uiImage: picture).resizable().scaledToFill() }
                else { Image(systemName: "photo").foregroundStyle(Color.muted) }
            }
            .clipShape(.rect(cornerRadius: 12))
            .contentShape(.rect)
    }
}

/// Un message de la file en pleine page : tout le texte sur toute la largeur, et ses images. On le corrige sur
/// place ; rien ne change tant qu'on n'a pas enregistré.
struct QueuedSheet: View {
    let sessionId: String
    let ref: QueuedRef
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var draft = ""
    @State private var original = ""
    @State private var focused = false
    /** Les images qu'on ajoute, et celles qu'on retire. */
    @State private var added: [Picture] = []
    @State private var dropped: Set<String> = []
    @State private var photos: [PhotosPickerItem] = []
    @State private var pickingPhotos = false
    @State private var camera = false
    @State private var loaded: [String: UIImage] = [:]
    @State private var zoomed: Zoom?

    private var queued: [Queued] { store.queue(sessionId).queued }
    /** `nil` : il est parti pendant qu'on le lisait ; le texte reste là, à recopier. */
    private var message: Queued? { queued.first { $0.id == ref.id } }
    private var kept: [String] { message?.images.filter { !dropped.contains($0) } ?? [] }
    private var next: String { draft.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var changed: Bool { draft != original || !added.isEmpty || !dropped.isEmpty }

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 8) {
                if message == nil { Text("Ce message vient de partir.").font(.footnote).foregroundStyle(Color.accentText) }
                strip
                ComposerText(text: $draft, focused: $focused, placeholder: "Message en attente", images: { add($0) }, sendKey: nil, send: {}, fill: true)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            .padding(.horizontal, 16).padding(.top, 8)
            .ground()
            .navigationTitle("En attente")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(changed ? "Annuler" : "Fermer") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Enregistrer") { save() }.disabled(!changed || message == nil || (next.isEmpty && kept.isEmpty && added.isEmpty && (message?.added.isEmpty ?? true)))
                }
            }
        }
        // Un glissement ne jette pas une correction en cours.
        .interactiveDismissDisabled(changed)
        .onAppear {
            original = message?.text ?? ""
            draft = original
            focused = ref.writing
        }
        .photosPicker(isPresented: $pickingPhotos, selection: $photos, maxSelectionCount: 6, matching: .images)
        .onChange(of: photos) { _, chosen in
            Task {
                for item in chosen { if let data = try? await item.loadTransferable(type: Data.self) { add(data) } }
                photos = []
            }
        }
        .fullScreenCover(isPresented: $camera) { Camera { add($0) }.ignoresSafeArea() }
        .fullScreenCover(item: $zoomed) { SessionImageViewer(images: $0.images, index: $0.index) }
        .task {
            guard let client = store.client else { return }
            for name in message?.images ?? [] {
                if let data = try? await client.data(client.request("api/sessions/\(sessionId)/attachments/\(name)")) { loaded[name] = UIImage(data: data) }
            }
        }
    }

    private var strip: some View {
        let waiting = (message?.added ?? []).compactMap(image)
        let all = kept.compactMap { loaded[$0] } + waiting + added.compactMap(image)
        return ScrollView(.horizontal) {
            HStack(spacing: 6) {
                ForEach(kept, id: \.self) { name in removable(loaded[name], among: all) { dropped.insert(name) } }
                ForEach(Array(waiting.enumerated()), id: \.offset) { _, p in QueuedTile(picture: p) }
                ForEach(Array(added.enumerated()), id: \.offset) { n, p in removable(image(p), among: all) { added.remove(at: n) } }
                Menu {
                    Button("Appareil photo") { camera = true }.disabled(!UIImagePickerController.isSourceTypeAvailable(.camera))
                    Button("Photos") { pickingPhotos = true }
                    if UIPasteboard.general.hasImages {
                        Button("Coller l'image") { if let data = UIPasteboard.general.image?.jpegData(compressionQuality: 0.9) { add(data) } }
                    }
                } label: {
                    Image(systemName: "photo.badge.plus").font(.body).foregroundStyle(Color.muted)
                        .frame(width: 56, height: 56)
                        .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Color.line, style: StrokeStyle(lineWidth: 1, dash: [4])))
                        .contentShape(.rect)
                }
                .menuOrder(.fixed)
                .accessibilityLabel("Ajouter une image")
            }
        }
        .scrollIndicators(.hidden)
    }

    /** La vignette : un toucher l'agrandit, sa croix la retire. */
    private func removable(_ picture: UIImage?, among all: [UIImage], remove: @escaping () -> Void) -> some View {
        Button {
            if let picture, let at = all.firstIndex(of: picture) { zoomed = Zoom(images: all, index: at) }
        } label: { QueuedTile(picture: picture) }
        .buttonStyle(.plain)
        .overlay(alignment: .topTrailing) {
            Button(action: remove) {
                Image(systemName: "xmark").font(.caption2.weight(.bold)).foregroundStyle(.white)
                    .frame(width: 20, height: 20).background(Color.black.opacity(0.65), in: .circle)
                    .frame(width: 30, height: 30).contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Retirer l'image")
        }
    }

    private func image(_ p: Picture) -> UIImage? { Data(base64Encoded: p.data).flatMap { UIImage(data: $0) } }

    private func add(_ data: Data) {
        guard let message else { return }
        guard kept.count + message.added.count + added.count < 6 else { return store.notice = "Six images au plus par message." }
        do { added.append(try Attach.picture(data)) } catch { store.notice = error.localizedDescription }
    }

    private func save() {
        store.queueEdit(sessionId, ref.id, next, images: added, drop: Array(dropped))
        dismiss()
    }
}

private struct Zoom: Identifiable {
    let id = UUID()
    let images: [UIImage]
    let index: Int
}
