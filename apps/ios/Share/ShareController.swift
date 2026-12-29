// « Partager » vers un agent : images, fichiers texte, liens et texte, avec un mot.
import HudKit
import SwiftUI
import UniformTypeIdentifiers

@objc(ShareController)
final class ShareController: UIViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        let items = (extensionContext?.inputItems as? [NSExtensionItem]) ?? []
        let view = ShareView(providers: items.flatMap { $0.attachments ?? [] }) { [weak self] in
            self?.extensionContext?.completeRequest(returningItems: nil)
        }
        let host = UIHostingController(rootView: view)
        addChild(host)
        host.view.frame = self.view.bounds
        host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        self.view.addSubview(host.view)
        host.didMove(toParent: self)
    }
}

struct ShareView: View {
    let providers: [NSItemProvider]
    let done: () -> Void
    @State private var note = ""
    @State private var sessions: [Session] = []
    @State private var projects: [Project] = []
    @State private var pictures: [Picture] = []
    @State private var texts: [String] = []
    @State private var target: Target?
    @State private var problem: String?
    @State private var sending = false
    /// Une pièce n'a pas pu être lue : envoyer le reste la ferait disparaître sans qu'on l'ait voulu.
    @State private var unreadable = false

    private enum Target: Equatable {
        case session(String)
        case new(Project)
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    TextField("Ajouter un message", text: $note, axis: .vertical).lineLimit(1...5)
                    if !pictures.isEmpty { Text("\(pictures.count) image\(pictures.count > 1 ? "s" : "")").foregroundStyle(.secondary) }
                    if !texts.isEmpty { Text("\(texts.count) texte ou lien").foregroundStyle(.secondary) }
                    if let problem { Text(problem).foregroundStyle(.red) }
                }
                Section {
                    ForEach(sessions) { s in
                        line(Listing.label(s, projects: projects), checked: target == .session(s.id)) { target = .session(s.id) }
                    }
                    Menu {
                        ForEach(projects) { p in Button(p.name) { target = .new(p) } }
                    } label: {
                        line(newName, checked: newName != "Nouvelle session", action: nil)
                    }
                }
            }
            .navigationTitle("Envoyer à")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Annuler", systemImage: "xmark", action: done) } }
            .safeAreaInset(edge: .bottom) {
                Button(sending ? "Envoi…" : "Envoyer") { Task { await send() } }
                    .font(.body.weight(.semibold))
                    .foregroundStyle(Color(.systemBackground))
                    .frame(maxWidth: .infinity, minHeight: 48)
                    .background(Color.primary, in: .capsule)
                    .disabled(sending || unreadable || target == nil || (pictures.isEmpty && texts.isEmpty && note.isEmpty))
                    .padding(.horizontal, 24).padding(.bottom, 8)
            }
        }
        .tint(.primary)
        .task { await load() }
    }

    private var newName: String {
        if case .new(let p) = target { return "Nouvelle session · \(p.name)" }
        return "Nouvelle session"
    }

    @ViewBuilder private func line(_ name: String, checked: Bool, action: (() -> Void)?) -> some View {
        let row = HStack {
            Text(name).foregroundStyle(.primary)
            Spacer()
            if checked { Image(systemName: "checkmark").foregroundStyle(.orange) }
        }
        .contentShape(.rect)
        if let action { Button(action: action) { row } } else { row }
    }

    private func load() async {
        for p in providers { await read(p) }
        guard let client = Vault.client else { return problem = "Ouvre d'abord HUD pour te connecter." }
        do {
            projects = (try? await client.bootstrap())?.projects ?? []
            // Les plus récentes d'abord, qui t'attendent en tête.
            sessions = try await client.sessions().filter { $0.archived != true && $0.kind != "chat" }.sorted { ($0.waits ? 1 : 0, $0.updatedAt) > ($1.waits ? 1 : 0, $1.updatedAt) }
        } catch { problem = error.localizedDescription }
    }

    private func read(_ p: NSItemProvider) async {
        do {
            if p.hasItemConformingToTypeIdentifier(UTType.image.identifier) {
                pictures.append(try Attach.picture(try await data(p, .image)))
            } else if p.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier) {
                let url = try await object(p, URL.self)
                texts.append(try Attach.text(name: url.lastPathComponent, data: Data(contentsOf: url)))
            } else if p.hasItemConformingToTypeIdentifier(UTType.url.identifier) {
                texts.append(try await object(p, URL.self).absoluteString)
            } else if p.hasItemConformingToTypeIdentifier(UTType.text.identifier) {
                texts.append(try await object(p, String.self))
            }
        } catch {
            unreadable = true
            problem = error.localizedDescription
        }
    }

    private func data(_ p: NSItemProvider, _ type: UTType) async throws -> Data {
        try await withCheckedThrowingContinuation { c in
            _ = p.loadDataRepresentation(for: type) { data, error in
                if let data { c.resume(returning: data) } else { c.resume(throwing: error ?? HudError("Élément illisible.")) }
            }
        }
    }

    private func object<T: _ObjectiveCBridgeable & Sendable>(_ p: NSItemProvider, _: T.Type) async throws -> T where T._ObjectiveCType: NSItemProviderReading {
        try await withCheckedThrowingContinuation { c in
            _ = p.loadObject(ofClass: T.self) { value, error in
                if let value { c.resume(returning: value) } else { c.resume(throwing: error ?? HudError("Élément illisible.")) }
            }
        }
    }

    private func send() async {
        guard let client = Vault.client, let target else { return }
        sending = true
        do {
            let id: String
            switch target {
            case .session(let existing): id = existing
            case .new(let p):
                id = try await client.create(provider: "claude", cwd: p.path).id
                // Une nouvelle tentative ne doit pas en ouvrir une seconde.
                self.target = .session(id)
            }
            try await client.prompt(id, text: ([note] + texts).filter { !$0.isEmpty }.joined(separator: "\n\n"), images: pictures)
            done()
        } catch {
            problem = error.localizedDescription
            sending = false
        }
    }
}
