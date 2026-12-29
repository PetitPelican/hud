// Nouvelle session ou conversation : le logo, le dossier, et ce qu'on veut faire.
import HudKit
import SwiftUI

/// L'écran « nouvelle session » de l'iPad.
struct NewSessionView: View {
    let kind: String
    @Environment(\.dismiss) private var dismiss
    @State private var importing = false

    var body: some View {
        VStack(spacing: 16) {
            HStack {
                RoundButton(title: "Fermer", symbol: "xmark", size: 44) { dismiss() }
                Spacer()
                if kind == "code" {
                    RoundButton(title: "Importer des sessions", symbol: "square.and.arrow.down", size: 44) { importing = true }
                }
            }
            EmptyScreen(phrase: kind == "code" ? "On lance quoi ?" : "On parle de quoi ?")
            Starter(kind: kind) { dismiss() }
        }
        .padding(16)
        .frame(maxWidth: 760)
        .frame(maxWidth: .infinity)
        .background(Color.ground)
        .sheet(isPresented: $importing) { ImportSheet() }
    }
}

struct ImportSheet: View {
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ImportSettings().toolbar { ToolbarItem(placement: .cancellationAction) { Button("Fermer", systemImage: "xmark") { dismiss() }.fontWeight(.light).foregroundStyle(Color.ink) } }
        }
    }
}

/// La saisie qui ouvre une session : dossier, modèle et autorisation au-dessus du champ.
struct Starter: View {
    let kind: String
    /** À l'iPhone, posée en bas de la liste : les choix n'apparaissent qu'en écrivant. */
    var typing: Binding<Bool>?
    var done: () -> Void = {}
    @Environment(Store.self) private var store
    @State private var folder: Project?
    @State private var text = ""
    @State private var attachments = Attachments()
    @State private var focus = false
    @State private var isolate = false
    @State private var sending = false
    @AppStorage("dossier") private var last = ""
    @AppStorage("agentParDefaut") private var agent = "claude"
    @AppStorage("copieIsolee") private var isolateByDefault = false
    @State private var importing = false
    @State private var model: String?
    @State private var mode: String?
    @Environment(PadState.self) private var pad: PadState?

    /// Les modèles et les modes ne sont connus qu'une fois une session ouverte : ceux de la dernière.
    private var recent: Session? {
        store.sessions.filter { $0.provider == agent && $0.kind != "chat" && $0.models?.isEmpty == false }.max { $0.updatedAt < $1.updatedAt }
    }

    /// Les projets connus de HUD, puis les dossiers déjà ouverts par une session.
    private var folders: [Project] {
        var out = store.projects
        var known = Set(out.map(\.path))
        for s in store.sessions.sorted(by: { $0.updatedAt > $1.updatedAt }) where s.kind != "chat" {
            let path = s.worktree?.origin ?? s.cwd
            if known.insert(path).inserted { out.append(Project(name: Listing.place(path, projects: []).label, path: path)) }
        }
        return out
    }

    private func title(_ p: Project) -> String {
        let at = Listing.place(p.path, projects: store.projects)
        return "\(at.group) / \(at.label)"
    }

    private var chosen: Bool { typing == nil || typing?.wrappedValue == true || !text.isEmpty || !attachments.isEmpty }

    var body: some View {
        VStack(spacing: 12) {
            if chosen {
                HStack(spacing: 8) {
                    if kind == "code" {
                        Menu {
                            Picker("Dossier", selection: $folder) {
                                ForEach(folders) { Text(title($0)).tag(Project?.some($0)) }
                            }
                        } label: { pill(folder.map { Listing.place($0.path, projects: store.projects).label } ?? "Dossier") }
                    }
                    if let models = recent?.models {
                        let all = Labels.models(models, current: model ?? "default")
                        Menu {
                            Picker("Modèle", selection: Binding(get: { all.checked ?? "" }, set: { model = $0 })) {
                                ForEach(all.list) { Text($0.name).tag($0.id) }
                            }
                        } label: { pill(Labels.model(models, current: model ?? "default")) }
                        .layoutPriority(1)
                    }
                    if kind == "code", let modes = recent?.modes, !modes.isEmpty {
                        // Sans aucune demande ne se choisit que dans la session, avec sa confirmation.
                        let safe = modes.filter { !Labels.dangerous($0.id) }
                        Menu {
                            Picker("Autorisation", selection: Binding(get: { picked ?? "default" }, set: { mode = $0 })) {
                                ForEach(safe) { Text(Labels.mode($0).name).tag($0.id) }
                            }
                        } label: { pill(safe.first { $0.id == picked ?? "default" }.map { Labels.mode($0).name } ?? "Manuel") }
                        .layoutPriority(1)
                    }
                }
                .frame(maxWidth: .infinity, alignment: pad == nil ? .leading : .center)
            }
            Field(
                text: $text, attachments: $attachments, focus: $focus,
                placeholder: typing == nil ? (kind == "code" ? "Que veux-tu faire ?" : "De quoi veux-tu parler ?") : kind == "code" ? "Démarrer une session" : "Parler à \(providerName(agent))",
                canSend: !sending && store.online && (kind == "chat" || folder != nil) && !(text.isEmpty && attachments.isEmpty),
                send: send,
                pop: pad != nil ? nil : {
                    kind == "code" ? [[
                        PopItem(title: "Copie isolée", value: isolate ? "Oui" : "Non") { isolate.toggle() },
                        PopItem(title: "Importer des sessions") { importing = true },
                    ]] : []
                },
                typing: typing ?? .constant(false)
            ) {
                if kind == "code" { Toggle("Copie isolée", systemImage: "square.on.square.dashed", isOn: $isolate) }
            }
        }
        .sheet(isPresented: $importing) { ImportSheet() }
        .onAppear {
            if folder == nil { folder = folders.first { $0.path == last } ?? folders.first }
            isolate = isolateByDefault
            if typing == nil { focus = true }
        }
        // La liste arrive après l'écran : le dossier proposé aussi.
        .onChange(of: folders) { _, now in if folder == nil { folder = now.first { $0.path == last } ?? now.first } }
    }

    /// Le mode choisi ici, sinon celui qu'on a pris la dernière fois dans ce dossier — jamais un mode sans demandes.
    private var picked: String? {
        if let mode { return mode }
        guard kind == "code", let path = folder?.path, let known = store.rememberedMode(agent, path), !Labels.dangerous(known) else { return nil }
        return known
    }

    private func pill(_ name: String) -> some View {
        HStack(spacing: 6) {
            Text(name).lineLimit(1)
            Image(systemName: "chevron.down").font(.caption2.weight(.semibold)).foregroundStyle(Color.muted)
        }
        .font(.subheadline).foregroundStyle(Color.ink)
        .padding(.horizontal, 14).frame(height: 36).background(Color.raised, in: .capsule)
    }

    private func send() {
        sending = true
        // Rendu avant de changer d'écran : sinon iOS rouvre le clavier au retour, sans la saisie.
        closeKeyboard()
        Task {
            if let folder { last = folder.path }
            if await store.start(provider: agent, cwd: kind == "code" ? folder?.path : nil, kind: kind, isolate: isolate, model: model, mode: picked, text: attachments.message(text), images: attachments.pictures) {
                (text, attachments) = ("", Attachments())
                done()
            }
            sending = false
        }
    }
}
