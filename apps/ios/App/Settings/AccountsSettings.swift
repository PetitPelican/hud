// Comptes et quotas : connexion des agents, plusieurs abonnements, consommation des forfaits.
import HudKit
import SwiftUI

@MainActor @Observable
final class AccountsModel {
    var accounts: [AgentAccount]?
    var accountsError: String?
    var book: AccountProfiles?
    var bookError: String?
    var usage: PlanUsage?
    var usageError: String?
    var reading = false
    var machine: String?
    /** Dit une fois, après l'ajout d'un compte. */
    var note: String?

    var waiting: Bool { accounts?.contains(where: \.waiting) == true }

    func loadAccounts(_ client: HudClient?, fresh: Bool = false) async {
        guard let client else { return }
        do {
            accounts = try await client.accounts(fresh: fresh)
            accountsError = nil
        } catch {
            if !Task.isCancelled { accountsError = settingsErrorText(error) }
        }
    }

    func loadProfiles(_ client: HudClient?) async {
        guard let client else { return }
        do {
            book = try await client.accountProfiles()
            bookError = nil
        } catch {
            if !Task.isCancelled { bookError = settingsErrorText(error) }
        }
    }

    func loadUsage(_ client: HudClient?, fresh: Bool = false) async {
        guard let client else { return }
        reading = true
        defer { reading = false }
        do {
            usage = try await client.planUsage(fresh: fresh)
            usageError = nil
        } catch {
            if !Task.isCancelled { usageError = settingsErrorText(error) }
        }
    }

    func update(_ account: AgentAccount) {
        if let i = accounts?.firstIndex(where: { $0.provider == account.provider }) { accounts?[i] = account }
    }

    func providerUsage(_ provider: String) -> PlanUsage? {
        usage?.providers?[provider] ?? (provider == "claude" ? usage : nil)
    }

    /// La consommation d'un compte : la sienne si relevée, sinon celle de l'agent quand il est actif.
    func usage(of profile: AccountProfile) -> PlanUsage? {
        book?.usages?[profile.id] ?? (book?.isActive(profile) == true ? providerUsage(profile.provider) : nil)
    }

    /// Le compte qui paie cette session : son compte explicite, sinon le compte actif du moteur.
    func profile(for session: Session?) -> AccountProfile? {
        guard let session, let book else { return nil }
        let same = book.profiles.filter { $0.provider == session.provider }
        // Le compte où il tourne vraiment, dit par le service.
        if let found = same.first(where: { $0.id == session.accountId }) { return found }
        if let acc = session.account, !acc.isEmpty {
            if let found = same.first(where: { $0.id == acc || $0.label == acc || $0.shortLabel == acc || name(of: $0) == acc }) {
                return found
            }
        }
        return same.first { book.isActive($0) } ?? same.first
    }

    /// Dernier relevé déjà connu pour cette session, partagé entre l'accueil et tous les agents du même compte.
    func cachedUsage(for session: Session?) -> PlanUsage? {
        guard let session else { return nil }
        if let p = profile(for: session), let u = usage(of: p) { return u }
        return providerUsage(session.provider)
    }

    /// Un relevé de moins de deux minutes n'a pas besoin d'être redemandé en passant d'un agent à l'autre.
    func isFresh(_ u: PlanUsage?, maxAge: TimeInterval = 120) -> Bool {
        guard let at = u?.checkedAt else { return false }
        return Date().timeIntervalSince1970 - at / 1000 < maxAge
    }

    /// Met le relevé en commun pour tous les agents du même compte et le bouton Quotas de l'accueil.
    func remember(_ all: PlanUsage, for session: Session?) {
        if session?.outside != true { usage = all }
        guard let session, let mine = all.providers?[session.provider] ?? (session.provider == "claude" ? all : nil) else { return }
        if let p = profile(for: session) {
            var map = book?.usages ?? [:]
            map[p.id] = mine
            book?.usages = map
        }
    }

    func email(of profile: AccountProfile) -> String? {
        profile.email ?? (profile.isMain && book?.isActive(profile) == true ? accounts?.first { $0.provider == profile.provider }?.email : nil)
            ?? profile.label.components(separatedBy: " · ").first { $0.contains("@") }
    }

    /// Le nom d'un compte : « Compte principal » ne dit pas lequel, son adresse si.
    func name(of profile: AccountProfile) -> String {
        if let nom = profile.nom, !nom.isEmpty { return nom }
        guard profile.isMain, profile.label == "Compte principal", let email = email(of: profile) else { return profile.shortLabel }
        let house = email.split(separator: "@").last.map(String.init) ?? ""
        return ["gmail.com", "googlemail.com", "icloud.com", "me.com", "outlook.com", "hotmail.com", "hotmail.fr", "yahoo.com", "yahoo.fr", "proton.me", "free.fr", "orange.fr"].contains(house.lowercased()) ? "Perso" : email
    }

    /** Le compte dont la consommation se lit en ce moment. */
    var readingProfile: String?

    /// Chaque compte se relève de lui-même, l'un après l'autre : au plus toutes les dix minutes, sauf demande.
    func readAll(_ client: HudClient?, fresh: Bool = false) async {
        guard let client, readingProfile == nil, let profiles = book?.profiles else { return }
        defer { readingProfile = nil }
        for p in profiles {
            let age = book?.usages?[p.id]?.checkedAt.map { Date().timeIntervalSince1970 - $0 / 1000 } ?? .infinity
            guard fresh || age > 600, !Task.isCancelled else { continue }
            readingProfile = p.id
            try? await client.refreshProfileUsage(p.id)
            await loadProfiles(client)
        }
    }
}

/// La limite qui parle d'un forfait : la semaine tous modèles, sinon la première.
private func mainLimit(_ usage: PlanUsage?) -> UsageLimit? {
    guard let usage, usage.available else { return nil }
    return usage.limits.first { $0.window == "week" && ($0.name.localizedCaseInsensitiveContains("tous les mod") || $0.name.localizedCaseInsensitiveContains("all")) } ?? usage.limits.first
}

/// Une connexion en cours ou ratée : la page à ouvrir, le code à rendre.
private struct LoginSteps: View {
    let login: AgentAccount.Login
    let fallback: String
    let send: (String) -> Void
    let cancel: () -> Void
    let retry: () -> Void
    @State private var code = ""

    private var link: URL? { login.url.flatMap(URL.init(string:)).flatMap { $0.scheme == "https" ? $0 : nil } }
    private var typed: String { code.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        if login.status == "waiting" {
            HStack(alignment: .top, spacing: 10) {
                ProgressView()
                Text((login.message ?? fallback) + (link == nil || login.acceptsCode != true ? "" : " Pas devant elle ? Ouvre la page ici, connecte-toi, puis colle le code qu'elle donne."))
                    .font(.subheadline)
            }
            if let link { Link("Ouvrir la page de connexion", destination: link) }
            if let shown = login.code { LabeledContent("Code à retrouver sur la page") { Text(shown).monospaced().textSelection(.enabled) } }
            if login.acceptsCode == true {
                HStack {
                    TextField("Code donné par la page", text: $code).textInputAutocapitalization(.never).autocorrectionDisabled()
                    Button("Valider") {
                        send(typed)
                        code = ""
                    }
                    .buttonStyle(.borderless)
                    .disabled(typed.isEmpty)
                }
            }
            Button("Annuler", action: cancel)
        } else if login.status == "failed" {
            Text(login.message ?? "La connexion a échoué.").foregroundStyle(Color.bad)
            Button("Réessayer", action: retry)
        }
    }
}

struct AccountsSettings: View {
    @Environment(Store.self) private var store
    @State private var model = Memory.kept("comptes") { AccountsModel() }
    @State private var failure: String?
    @State private var adding = false

    var body: some View {
        SettingsList(title: "Comptes", intro: "L'anneau montre ce qui est dépensé cette semaine.") {
            profiles
            Section {
                NavigationLink { AgentLogins(model: model) } label: {
                    Label {
                        HStack {
                            Text("Connexion des agents")
                            Spacer()
                            if model.accounts?.contains(where: { $0.installed && $0.connected == false }) == true { Text("À connecter").foregroundStyle(Color.muted) }
                        }
                    } icon: { Image(systemName: "lock").fontWeight(.light).foregroundStyle(Color.muted).accessibilityHidden(true) }
                }
            }
        }
        .task { await load() }
        // Tant qu'une connexion attend, on regarde où elle en est.
        .task(id: model.waiting) {
            guard model.waiting else { return }
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(1.5))
                if Task.isCancelled { return }
                await model.loadAccounts(store.client)
            }
        }
        .onChange(of: model.waiting) { _, waiting in
            if !waiting { Task { await model.loadUsage(store.client, fresh: true) } }
        }
        .refreshable { await load(fresh: true) }
        .sheet(isPresented: $adding) { AddAccountSheet(model: model) }
        .settingsFailure($failure)
    }

    private var machine: String { model.machine ?? "la machine du service" }

    @ViewBuilder private var profiles: some View {
        if let book = model.book {
            ForEach(Engines.all, id: \.self) { provider in
                let list = book.profiles.filter { $0.provider == provider }
                if !list.isEmpty {
                    Section(caption: providerName(provider)) {
                        ForEach(list) { profile in
                            NavigationLink { ProfileSettings(model: model, profile: profile) } label: { line(profile, book) }
                        }
                    }
                }
            }
            Section {
                Button("Ajouter un compte", systemImage: "plus") { adding = true }.foregroundStyle(Color.ink)
            } footer: { if let note = model.note { Text(note) } }
        } else {
            Section(caption: "Multi-comptes") {
                if let error = model.bookError { SettingsRetry(message: error) { Task { await model.loadProfiles(store.client) } } }
                else { SettingsWaiting(text: "Lecture des comptes…") }
            }
        }
    }

    private func line(_ profile: AccountProfile, _ book: AccountProfiles) -> some View {
        let usage = model.usage(of: profile)
        let limit = mainLimit(usage)
        return HStack(spacing: 18) {
            ZStack {
                Circle().stroke(Color.muted.opacity(0.25), lineWidth: 6)
                if let limit { Circle().trim(from: 0, to: min(1, max(0, limit.used / 100))).stroke(Color.amber, style: .init(lineWidth: 6, lineCap: .butt)).rotationEffect(.degrees(-90)) }
                if let limit { Text("\(Int(limit.used.rounded())) %").font(.subheadline.bold()).monospacedDigit() }
                else if model.readingProfile == profile.id { ProgressView() }
                else { Text("—").foregroundStyle(Color.muted) }
            }
            .frame(width: 62, height: 62)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    AgentLogo(provider: profile.provider)
                    Text(model.name(of: profile)).font(.headline).lineLimit(1)
                }
                Group {
                    let who = [usage?.plan?.capitalized, model.email(of: profile)].compactMap { $0 }.joined(separator: " · ")
                    if !who.isEmpty { Text(who).lineLimit(1) }
                    if let reset = limit?.quotaReset() { Text(reset) }
                }
                .font(.footnote).foregroundStyle(Color.muted)
                // Sur iPhone la ligne est étroite : l'état passe sous le compte.
                if narrow { use(profile, book).padding(.top, 4) }
            }
            Spacer(minLength: 0)
            if !narrow { use(profile, book) }
        }
        .padding(.vertical, 4)
    }

    @ViewBuilder private func use(_ profile: AccountProfile, _ book: AccountProfiles) -> some View {
        if book.isActive(profile) {
            Label("Utilisé par tes agents", systemImage: "checkmark").font(.footnote.weight(.semibold)).foregroundStyle(Color.accentText).labelStyle(.titleAndIcon)
        } else {
            Button("Basculer") { activate(profile) }.buttonStyle(.bordered).buttonBorderShape(.capsule).tint(Color.ink)
        }
    }

    private var narrow: Bool { UIDevice.current.userInterfaceIdiom == .phone }

    private func activate(_ profile: AccountProfile) {
        guard let client = store.client else { return }
        Task {
            failure = await settingsAttempt { try await client.activateProfile(profile.id) }
            await model.loadProfiles(client)
            await model.loadUsage(client)
        }
    }

    private func load(fresh: Bool = false) async {
        let client = store.client
        await model.loadAccounts(client, fresh: fresh)
        await model.loadProfiles(client)
        if model.machine == nil { model.machine = try? await client?.serviceInfo().machine }
        await model.readAll(client, fresh: fresh)
    }
}

/// Un compte précis : sa connexion, sa consommation, basculer dessus, le retirer.
/// La connexion de chaque agent sur la machine du service.
private struct AgentLogins: View {
    let model: AccountsModel
    @Environment(Store.self) private var store
    @State private var failure: String?
    @State private var confirmation: SettingsConfirmation?

    var body: some View {
        SettingsList(title: "Connexion des agents") {
            Section {
                if let accounts = model.accounts {
                    ForEach(accounts) { account in
                        row(account)
                        if let login = account.login {
                            LoginSteps(login: login, fallback: "Une page de connexion s'ouvre dans le navigateur de \(machine).",
                                       send: { code in act(account) { try await $0.accountCode(account.provider, code: code) } },
                                       cancel: { act(account) { try await $0.accountAction(account.provider, "cancel") } },
                                       retry: { act(account) { try await $0.accountAction(account.provider, "login") } })
                        }
                    }
                } else if let error = model.accountsError {
                    SettingsRetry(message: error) { Task { await model.loadAccounts(store.client) } }
                } else {
                    SettingsWaiting(text: "Vérification des comptes…")
                }
            }
        }
        // Tant qu'une connexion attend, on regarde où elle en est.
        .task(id: model.waiting) {
            guard model.waiting else { return }
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(1.5))
                if Task.isCancelled { return }
                await model.loadAccounts(store.client)
            }
        }
        .settingsFailure($failure)
        .settingsConfirm($confirmation)
    }

    private var machine: String { model.machine ?? "la machine du service" }

    private func hint(_ a: AgentAccount) -> String {
        if !a.installed { return a.detail ?? "Absent de la machine du service" }
        if a.connected == true {
            let account = a.email.map { email in a.organization.map { "\(email) (\($0))" } ?? email } ?? a.organization
            let who = [account, a.method].compactMap { $0 }
            return (["Connecté"] + who).joined(separator: " · ")
        }
        if a.connected == false { return "Non connecté" }
        return a.detail ?? "État inconnu"
    }

    private func row(_ account: AgentAccount) -> some View {
        HStack {
            VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(account.name).fontWeight(.medium)
                    if let version = account.version { Text(version).font(.caption).foregroundStyle(Color.muted).lineLimit(1) }
                }
                Text(hint(account)).font(.footnote).foregroundStyle(Color.muted)
            }
            Spacer()
            if account.connected == true {
                Menu {
                    Button("Se déconnecter", role: .destructive) {
                        confirmation = SettingsConfirmation(title: "Déconnecter \(account.name) ?", message: "\(account.name) sera déconnecté de \(machine), terminal compris.", button: "Se déconnecter") {
                            act(account) { try await $0.accountAction(account.provider, "logout") }
                        }
                    }
                } label: {
                    Image(systemName: "ellipsis").frame(width: 36, height: 36).contentShape(.rect)
                }
                .accessibilityLabel("Actions")
            } else if account.installed && !account.waiting && account.login?.status != "failed" {
                Button("Se connecter") { act(account) { try await $0.accountAction(account.provider, "login") } }
                    .buttonStyle(.borderless)
                    .fontWeight(.semibold)
            }
        }
    }

    private func act(_ account: AgentAccount, _ work: @escaping @MainActor (HudClient) async throws -> AgentAccount) {
        guard let client = store.client else { return }
        Task { failure = await settingsAttempt { model.update(try await work(client)) } }
    }
}

private struct ProfileSettings: View {
    let model: AccountsModel
    let profile: AccountProfile
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var account: AgentAccount?
    @State private var error: String?
    @State private var failure: String?
    @State private var confirmation: SettingsConfirmation?
    @State private var reading = false
    @State private var name = ""

    private func rename() {
        let wanted = name.trimmingCharacters(in: .whitespaces)
        guard !wanted.isEmpty, let client = store.client else { return }
        Task {
            failure = await settingsAttempt { try await client.renameAccountProfile(profile.id, wanted) }
            await model.loadProfiles(client)
        }
    }

    private var active: Bool { model.book?.isActive(profile) == true }

    var body: some View {
        SettingsList(title: model.name(of: profile)) {
            Section(caption: "Nom") {
                TextField(model.name(of: profile), text: $name)
                    .submitLabel(.done)
                    .onSubmit(rename)
                    .accessibilityLabel("Nom du compte")
            }
            Section(caption: "Connexion") {
                if let account {
                    HStack {
                        Text(status(account))
                        Spacer()
                        if account.installed && account.connected != true && !account.waiting && account.login?.status != "failed" {
                            Button("Se connecter") { act { try await $0.profileAction(profile.id, "login") } }.buttonStyle(.borderless).fontWeight(.semibold)
                        }
                    }
                    if let login = account.login {
                        LoginSteps(login: login, fallback: "Une page de connexion s'ouvre dans le navigateur de la machine du service.",
                                   send: { code in act { try await $0.profileCode(profile.id, code: code) } },
                                   cancel: { act { try await $0.profileAction(profile.id, "cancel") } },
                                   retry: { act { try await $0.profileAction(profile.id, "login") } })
                    }
                } else if let error {
                    SettingsRetry(message: error) { Task { await load() } }
                } else {
                    SettingsWaiting(text: "Vérification de la connexion…")
                }
            }
            Section {
                if let usage = model.usage(of: profile) {
                    PlanView(usage: usage, provider: profile.provider, account: model.name(of: profile), reading: reading) { refresh() }
                        .padding(.vertical, 6)
                } else if reading {
                    SettingsWaiting(text: "Relevé en cours…")
                } else {
                    Button("Relever") { refresh() }
                }
            }
            Section {
                if !active {
                    Button("Basculer sur ce compte") {
                        perform { try await $0.activateProfile(profile.id) }
                    }
                }
                if !profile.isMain {
                    Button("Retirer ce compte", role: .destructive) {
                        confirmation = SettingsConfirmation(title: "Retirer « \(model.name(of: profile)) » ?", message: "Ce compte disparaît de la liste de HUD.", button: "Retirer") {
                            perform(then: { dismiss() }) { try await $0.removeAccountProfile(profile.id) }
                        }
                    }
                    .tint(Color.bad)
                }
            }
        }
        .task { await load() }
        .task(id: account?.waiting == true) {
            guard account?.waiting == true else { return }
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(1.5))
                if Task.isCancelled { return }
                await load()
            }
        }
        .settingsFailure($failure)
        .settingsConfirm($confirmation)
    }

    private func status(_ a: AgentAccount) -> String {
        if !a.installed { return "Agent non installé sur cette machine" }
        if a.connected == true { return ["Connecté", a.email].compactMap { $0 }.joined(separator: " · ") }
        if a.connected == false { return "Pas encore connecté" }
        return a.detail ?? "État inconnu"
    }

    private func load() async {
        guard let client = store.client else { return }
        do {
            account = try await client.profileAccount(profile.id)
            error = nil
        } catch {
            if !Task.isCancelled { self.error = settingsErrorText(error) }
        }
    }

    private func act(_ work: @escaping @MainActor (HudClient) async throws -> AgentAccount) {
        guard let client = store.client else { return }
        Task { failure = await settingsAttempt { account = try await work(client) } }
    }

    private func perform(then: @escaping @MainActor () -> Void = {}, _ work: @escaping @MainActor (HudClient) async throws -> Void) {
        guard let client = store.client else { return }
        Task {
            failure = await settingsAttempt { try await work(client) }
            await model.loadProfiles(client)
            if failure == nil { then() }
            await model.loadUsage(client)
        }
    }

    private func refresh() {
        guard let client = store.client else { return }
        reading = true
        Task {
            failure = await settingsAttempt { try await client.refreshProfileUsage(profile.id) }
            await model.loadProfiles(client)
            reading = false
        }
    }
}

private struct AddAccountSheet: View {
    let model: AccountsModel
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var provider = "claude"
    @State private var label = ""
    @State private var agy = ""
    @State private var adding = false
    @State private var failure: String?

    private var name: String { label.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        CompactSheet(
            title: "Ajouter un compte",
            horizontalPadding: 16,
            trailing: {
                Button(adding ? "Ajout…" : "Ajouter") { add() }
                    .buttonStyle(CompactHeaderPill())
                    .disabled(name.isEmpty || adding)
            }
        ) {
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 4) {
                    ForEach(["claude", "antigravity"], id: \.self) { id in
                        let active = id == provider
                        Button { withAnimation(.snappy) { provider = id } } label: {
                            HStack(spacing: 6) {
                                AgentLogo(provider: id, size: 13)
                                Text(providerName(id))
                                    .font(.system(size: 14, weight: active ? .semibold : .medium))
                                    .foregroundStyle(active ? Color.ink : Color.muted)
                            }
                            .frame(maxWidth: .infinity)
                            .frame(height: 30)
                            .background(active ? Color.raised : .clear, in: .rect(cornerRadius: 9))
                            .contentShape(.rect)
                        }
                        .buttonStyle(.plain)
                        .accessibilityAddTraits(active ? .isSelected : [])
                    }
                }
                .padding(3)
                .background(Color.card, in: .rect(cornerRadius: 12))

                VStack(alignment: .leading, spacing: 4) {
                    Text("Nom du compte")
                        .font(.caption)
                        .foregroundStyle(Color.muted)
                    TextField(provider == "claude" ? "Claude Pro" : "Google Pro", text: $label)
                        .font(.subheadline)
                }
                .padding(.vertical, 10)
                .padding(.horizontal, 12)
                .background(Color.card, in: .rect(cornerRadius: 12))

                if provider == "antigravity" {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Identifiant AGY_ACCOUNT (optionnel)")
                            .font(.caption)
                            .foregroundStyle(Color.muted)
                        TextField("compte@exemple.com", text: $agy)
                            .font(.subheadline)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                    }
                    .padding(.vertical, 10)
                    .padding(.horizontal, 12)
                    .background(Color.card, in: .rect(cornerRadius: 12))
                }
            }
        }
        .settingsFailure($failure)
    }

    private func add() {
        guard let client = store.client else { return }
        adding = true
        let account = agy.trimmingCharacters(in: .whitespacesAndNewlines)
        Task {
            failure = await settingsAttempt { try await client.addAccountProfile(provider: provider, label: name, agyAccount: provider == "antigravity" && !account.isEmpty ? account : nil) }
            adding = false
            guard failure == nil else { return }
            await model.loadProfiles(client)
            model.note = "Compte ajouté, sans basculer dessus. Connecte-le depuis sa page ; il ne devient actif que si tu touches « Basculer »."
            dismiss()
        }
    }
}

private extension AccountProfile {
    /// Le nom du compte seul : l'adresse se lit dans son détail.
    var shortLabel: String {
        let kept = label.components(separatedBy: " · ").filter { !$0.contains("@") }.joined(separator: " · ")
        return kept.isEmpty ? label : kept
    }
}
