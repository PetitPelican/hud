// Accès distant : les autres postes HUD, comment joindre celui-ci, le contrôle à distance des agents.
import HudKit
import SwiftUI

struct RemoteSettings: View {
    @Environment(Store.self) private var store
    @Kept("distant.postes") private var hosts: [RemoteHost]?
    @State private var hostsError: String?
    @State private var tests: [String: String] = [:]
    @Kept("distant.etat") private var status: RemoteStatus?
    @State private var statusError: String?
    @State private var busy = false
    @Kept("systeme.machine") private var machine: String?
    @State private var adding = false
    @State private var note: String?
    @State private var failure: String?
    @State private var confirmation: SettingsConfirmation?

    var body: some View {
        SettingsList(title: "Accès distant", intro: "Tes appareils parlent à \(store.hostName ?? machine ?? "ce Mac") par \(link.phrase).") {
            Section { diagram }.listRowBackground(Color.clear)
            postes
            if let hud = status?.hud {
                address(hud)
            } else if status == nil {
                Section(caption: "Cette machine") {
                    if let statusError { SettingsRetry(message: statusError) { Task { await loadStatus() } } }
                    else { SettingsWaiting(text: "Lecture de l'état réseau…") }
                }
            }
            if let status, status.claude != nil || status.antigravity != nil { control(status) }
        }
        .task {
            await loadHosts()
            await loadStatus()
            machine = (try? await store.client?.serviceInfo().machine) ?? machine
        }
        .refreshable {
            await loadHosts()
            await loadStatus()
        }
        .sheet(isPresented: $adding) {
            AddHostSheet { name in
                note = "Poste « \(name) » enregistré. Tu peux le tester."
                Task { await loadHosts() }
            }
        }
        .settingsFailure($failure)
        .settingsConfirm($confirmation)
    }

    /// Par où cet appareil joint la machine.
    private var link: (name: String, phrase: String) {
        if status?.hud?.tailscale?.ip != nil { return ("réseau privé", "ton réseau privé") }
        if status?.hud?.tunnel?.running == true { return ("accès protégé", "un accès protégé") }
        return ("réseau local", "le réseau local")
    }

    /// Cet appareil, le chemin, la machine : un coup d'œil dit si ça répond.
    private var diagram: some View {
        let pad = UIDevice.current.userInterfaceIdiom == .pad
        return HStack(spacing: 8) {
            station(pad ? "ipad" : "iphone", pad ? "Cet iPad" : "Cet iPhone", store.online ? "connecté" : "hors ligne", dot: nil)
            VStack(spacing: 6) {
                Line().stroke(store.online ? Color.amber : Color.muted, style: .init(lineWidth: 3, lineCap: .round, dash: [0.5, 10])).frame(height: 3)
                Image(systemName: "lock").font(.caption)
                Text(link.name).font(.caption)
            }
            .foregroundStyle(Color.muted)
            station("macmini", store.hostName ?? machine ?? "Ton Mac", store.online ? "Allumé, HUD répond" : "Ne répond pas", dot: store.online ? Color.ok : Color.bad)
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .combine)
    }

    private func station(_ symbol: String, _ name: String, _ state: String, dot: Color?) -> some View {
        VStack(spacing: 6) {
            Image(systemName: symbol).font(.system(size: 40, weight: .light)).frame(height: 48)
            Text(name).font(.headline).lineLimit(1)
            HStack(spacing: 5) {
                if let dot { Circle().fill(dot).frame(width: 7, height: 7) }
                Text(state).font(.footnote).foregroundStyle(Color.muted)
            }
        }
        .frame(minWidth: 96)
    }

    private struct Line: Shape {
        func path(in r: CGRect) -> Path {
            Path { p in
                p.move(to: .init(x: r.minX, y: r.midY))
                p.addLine(to: .init(x: r.maxX, y: r.midY))
            }
        }
    }

    private func address(_ hud: RemoteStatus.Hud) -> some View {
        Section(caption: "Adresse à donner à un nouvel appareil") {
            if let base = store.client?.base.absoluteString {
                HStack {
                    Text(base).font(.callout.monospaced()).lineLimit(1).truncationMode(.middle).textSelection(.enabled)
                    Spacer()
                    CopyButton(text: base)
                }
            }
            NavigationLink { AddressesPage(hud: hud) } label: {
                LabeledContent("Toutes les adresses", value: "\(hud.urls?.count ?? 0)")
            }
        }
    }

    private var postes: some View {
        Section {
            if let hosts {
                ForEach(hosts) { host in
                    HStack(spacing: 14) {
                        Image(systemName: "macmini").font(.title2.weight(.light)).accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(host.name)
                            if let test = tests[host.id] { Text(test).font(.footnote).foregroundStyle(Color.muted) }
                        }
                        Spacer()
                        Menu {
                            Section(host.hasCfAccess == true ? "\(host.url) · Zero Trust" : host.url) {
                                Button("Piloter") { store.switchHost(host.id, name: host.name) }
                                Button("Tester") { test(host) }
                                Button("Supprimer ce poste", role: .destructive) { remove(host) }
                            }
                        } label: {
                            Image(systemName: "ellipsis").frame(width: 36, height: 36).contentShape(.rect)
                        }
                        .accessibilityLabel("Actions")
                    }
                }
                Button("Ajouter un poste", systemImage: "plus") { adding = true }.foregroundStyle(Color.ink)
            } else if let hostsError {
                SettingsRetry(message: hostsError) { Task { await loadHosts() } }
            } else {
                SettingsWaiting(text: "Lecture des postes…")
            }
        } header: { Text("Autres postes HUD").captioned() }
        footer: { if let note { Text(note) } }
    }

    private func control(_ status: RemoteStatus) -> some View {
        Section(caption: "Contrôle à distance") {
            if let claude = status.claude {
                Toggle("Claude, à chaque session", isOn: Binding(
                    get: { claude.autoEnable },
                    set: { on in
                        if on {
                            confirmation = SettingsConfirmation(title: "Activer le contrôle à distance ?", message: "Chaque nouvelle session Claude ouvrira son lien sur claude.ai. Le réglage s'écrit dans tes réglages Claude.", button: "Activer", destructive: false) { claudeAuto(true) }
                        } else {
                            claudeAuto(false)
                        }
                    }
                ))
                .tint(Color.amber)
                .disabled(!claude.available || busy)
            }
            if let agy = status.antigravity {
                NavigationLink { AntigravityPage(status: status) { self.status = $0 } } label: {
                    LabeledContent("Antigravity", value: !agy.available ? "Indisponible" : agy.running ? "Actif" : "Arrêté")
                }
            }
        }
    }

    private func loadHosts() async {
        guard let client = store.client else { return }
        do {
            hosts = try await client.remoteHosts()
            hostsError = nil
        } catch {
            if !Task.isCancelled { hostsError = settingsErrorText(error) }
        }
    }

    private func loadStatus() async {
        guard let client = store.client else { return }
        do {
            status = try await client.remoteStatus()
            statusError = nil
        } catch {
            if !Task.isCancelled { statusError = settingsErrorText(error) }
        }
    }

    private func test(_ host: RemoteHost) {
        guard let client = store.client else { return }
        tests[host.id] = "Test…"
        Task {
            do {
                let r = try await client.testRemoteHost(host.id)
                tests[host.id] = r.ok ? "Connecté à \(r.machine ?? "HUD distant") (\(Labels.pluriel(r.sessionsCount ?? 0, "session")))." : r.error ?? "Connexion impossible."
            } catch {
                tests[host.id] = settingsErrorText(error)
            }
        }
    }

    private func remove(_ host: RemoteHost) {
        confirmation = SettingsConfirmation(title: "Supprimer « \(host.name) » ?", message: "Son adresse et son jeton sont effacés de la machine du service.", button: "Supprimer") {
            guard let client = store.client else { return }
            Task {
                failure = await settingsAttempt { try await client.removeRemoteHost(host.id) }
                await loadHosts()
            }
        }
    }

    private func claudeAuto(_ on: Bool) {
        guard let client = store.client else { return }
        busy = true
        Task {
            failure = await settingsAttempt { status = try await client.claudeRemote(autoEnable: on) }
            busy = false
        }
    }
}

/// Les adresses de cette machine, et ce qu'elles permettent : le détail, au toucher.
private struct AddressesPage: View {
    let hud: RemoteStatus.Hud

    var body: some View {
        SettingsList(title: "Adresses") {
            Section {
                ForEach(hud.urls ?? [], id: \.self) { link in
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(link.label)
                            Text(link.url).font(.caption.monospaced()).foregroundStyle(Color.muted).lineLimit(1).truncationMode(.middle)
                        }
                        Spacer()
                        CopyButton(text: link.url)
                    }
                }
                LabeledContent("Écoute", value: "\(hud.host):\(String(hud.port))")
                if let tunnel = hud.tunnel { Text(tunnelText(tunnel, hud.tailscale)).font(.footnote).foregroundStyle(Color.muted) }
            } footer: {
                Text(listening)
            }
        }
    }

    private var listening: String {
        if hud.exposed { return "Accessible depuis d'autres appareils (réseau local ou tunnel) avec ton jeton HUD." }
        if hud.tunnel?.running == true { return "Local uniquement (127.0.0.1) : le bon réglage avec un tunnel, qui passe par cette machine sans ouvrir de port." }
        return "Local uniquement (127.0.0.1). Pour piloter HUD depuis un autre poste ou ton téléphone, monte un tunnel sortant : aucun port à ouvrir. Réseau local seul : COCKPIT_HOST=0.0.0.0."
    }

    private func tunnelText(_ tunnel: RemoteStatus.Tunnel, _ network: RemoteStatus.PrivateNetwork?) -> String {
        if tunnel.running, let host = tunnel.hostname { return "Tunnel actif : HUD répond à https://\(host), derrière l'accès protégé" }
        if tunnel.running { return "Tunnel actif. Son adresse publique est réglée dans le tableau de bord du tunnel" }
        if let ip = network?.ip { return "Tunnel privé actif : \(network?.dnsName ?? ip)" }
        if tunnel.installed || network?.installed == true { return "Tunnel installé mais arrêté sur cette machine" }
        return "Aucun tunnel détecté sur cette machine"
    }
}

private struct AntigravityPage: View {
    @State var status: RemoteStatus
    let changed: (RemoteStatus) -> Void
    @Environment(Store.self) private var store
    @State private var machineName = ""
    @State private var output = ""
    @State private var busy = false
    @State private var failure: String?
    @State private var confirmation: SettingsConfirmation?

    var body: some View {
        SettingsList(title: "Antigravity") {
            if let agy = status.antigravity {
                Section {
                    if !agy.available {
                        Text(agy.statusText ?? "Antigravity indisponible.").foregroundStyle(Color.muted)
                    } else {
                        LabeledContent("Accès à distance", value: agy.statusText ?? (agy.running ? "Actif" : "Arrêté"))
                        LabeledContent("Serveur local", value: agy.serverActive.map { $0 ? "Actif" : "Inactif" } ?? "État non annoncé")
                        TextField("Nom de cette machine (optionnel)", text: $machineName).autocorrectionDisabled()
                        if busy {
                            SettingsWaiting(text: "Antigravity répond…")
                        } else if agy.running {
                            Button("Code d'appairage") { remote("pair") }
                            Button("Arrêter", role: .destructive) {
                                confirmation = SettingsConfirmation(title: "Arrêter le contrôle à distance ?", message: "Antigravity ne sera plus pilotable à distance.", button: "Arrêter") { remote("stop") }
                            }
                            .tint(Color.bad)
                        } else {
                            Button("Démarrer") {
                                confirmation = SettingsConfirmation(title: "Démarrer le contrôle à distance ?", message: "Antigravity sur cette machine devient pilotable à distance.", button: "Démarrer", destructive: false) { remote("start") }
                            }
                        }
                        if !output.isEmpty { Text(output).font(.caption.monospaced()).textSelection(.enabled) }
                    }
                }
            }
        }
        .onAppear { if machineName.isEmpty { machineName = status.antigravity?.instanceName ?? "" } }
        .settingsFailure($failure)
        .settingsConfirm($confirmation)
    }

    private func remote(_ action: String) {
        guard let client = store.client else { return }
        busy = true
        let name = machineName.trimmingCharacters(in: .whitespacesAndNewlines)
        Task {
            failure = await settingsAttempt {
                let r = try await client.antigravityRemote(action, name: action == "start" && !name.isEmpty ? name : nil)
                status = r.state
                changed(r.state)
                output = r.output
            }
            busy = false
        }
    }
}

struct AddHostSheet: View {
    let added: (String) -> Void
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var url = ""
    @State private var token = ""
    @State private var protected = false
    @State private var accessId = ""
    @State private var accessSecret = ""
    @State private var sending = false
    @State private var failure: String?

    private func clean(_ s: String) -> String { s.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        NavigationStack {
            SettingsList(title: "Ajouter un poste") {
                Section {
                    TextField("Nom (ex. Poste du bureau)", text: $name)
                    TextField("Adresse (ex. https://poste-distant.exemple.dev)", text: $url)
                        .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                    SecureField("Jeton HUD du poste distant", text: $token)
                } footer: {
                    Text("Le jeton se lit sur le poste distant, dans ~/.agent-cockpit/token.")
                }
                Section {
                    Button(protected ? "Masquer l'accès protégé" : "Ajouter le jeton d'un accès protégé (optionnel)") { protected.toggle() }
                    if protected {
                        TextField("Identifiant du jeton d'accès", text: $accessId).textInputAutocapitalization(.never).autocorrectionDisabled()
                        SecureField("Secret du jeton d'accès", text: $accessSecret)
                    }
                }
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Annuler") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Ajouter") { add() }.disabled(sending || clean(name).isEmpty || clean(url).isEmpty || clean(token).isEmpty)
                }
            }
            .settingsFailure($failure)
        }
        .presentationBackground(Color.ground)
    }

    private func add() {
        guard let client = store.client else { return }
        sending = true
        let id = protected ? clean(accessId) : ""
        let secret = protected ? clean(accessSecret) : ""
        Task {
            failure = await settingsAttempt {
                try await client.addRemoteHost(name: clean(name), url: clean(url), token: clean(token), accessId: id.isEmpty ? nil : id, accessSecret: secret.isEmpty ? nil : secret)
            }
            sending = false
            if failure == nil {
                added(clean(name))
                dismiss()
            }
        }
    }
}
