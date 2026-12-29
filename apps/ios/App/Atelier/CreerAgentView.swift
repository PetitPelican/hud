// Créer un agent ou une équipe, en trois étapes comme sur le Mac.
import HudKit
import SwiftUI

struct AtelierCreateView: View {
    let done: (AtelierOutcome) -> Void

    @Environment(AtelierModel.self) private var model
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss

    @State private var setup: AtelierSetup?
    @State private var setupError: String?

    @State private var step = 1
    @State private var mode = "solo"
    @State private var unfolded: String?
    @State private var name = ""
    @State private var prefix = ""
    @State private var prefixEdited = false
    @State private var atRoot = true
    @State private var subFolder = ""
    @State private var picked = ""
    @State private var provider = "claude"
    @State private var cap = ""
    @State private var members = AtelierMember.trio
    @State private var profileId = "dev"
    @State private var domain = "all"
    @State private var harnaisProfil = "developpeur"
    @State private var tools = ["recherche web", "sous-agents", "envoi de fichiers"]
    @State private var workflows = ["parcours"]
    @State private var agentsMd = false
    @State private var pinned: Set<String> = []
    @State private var othersOpen = false
    @State private var preview: AtelierCreateResult?
    @State private var previewError: String?
    @State private var busy = false
    @State private var problem: String?
    @State private var confirming = false
    @State private var abandoning = false
    @State private var profileChecked = false

    var body: some View {
        NavigationStack {
            Group {
                if let overview = model.overview, let setup {
                    form(overview, setup)
                } else {
                    VStack {
                        AtelierWaiting(error: setupError ?? model.error) { await load() }
                    }
                    .padding(24)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }
            .frame(maxWidth: 640)
            .frame(maxWidth: .infinity)
            .background(Color.ground)
            .ground()
            .navigationTitle("Nouvel agent")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Annuler", systemImage: "xmark") { if name.isEmpty && cap.isEmpty { dismiss() } else { abandoning = true } }
                        .disabled(busy)
                        .confirmationDialog("Abandonner la création ?", isPresented: $abandoning, titleVisibility: .visible) {
                            Button("Abandonner", role: .destructive) { dismiss() }
                            Button("Continuer", role: .cancel) {}
                        }
                }
            }
        }
        .task { await load() }
    }

    private func load() async {
        guard let client = store.client else { return }
        setupError = nil
        if model.overview == nil { await model.load(client) }
        do {
            let read = try await client.atelierSetup()
            setup = read
            if let first = read.providers.first(where: \.available), !read.providers.contains(where: { $0.id == provider && $0.available }) {
                provider = first.id
            }
        } catch {
            if !Task.isCancelled { setupError = error.localizedDescription }
        }
        // La fiche proposée par défaut doit exister dans la bibliothèque lue.
        if !profileChecked, let profiles = model.overview?.profiles, !profiles.isEmpty {
            profileChecked = true
            if profileId != "libre" && !profiles.contains(where: { $0.id == profileId }) {
                let fallback = profiles.first { $0.id == "dev" } ?? profiles[0]
                profileId = fallback.id
                harnaisProfil = fallback.harnaisProfil
                tools = fallback.recommendedTools
            }
        }
    }

    // ── ce qui se déduit des choix ──

    private func root(_ overview: AtelierOverview) -> String { overview.atelierRoot ?? "" }

    private func chosenDir(_ overview: AtelierOverview, _ setup: AtelierSetup) -> String {
        if mode != "team_member" && atRoot { return root(overview) }
        if !picked.isEmpty && picked != root(overview) { return picked }
        return setup.projects.first?.path ?? ""
    }

    private func parentDir(_ overview: AtelierOverview, _ setup: AtelierSetup) -> String {
        Atelier.parentDir(mode: mode, atRoot: atRoot, atelierRoot: root(overview), chosen: chosenDir(overview, setup), subFolder: subFolder, name: name)
    }

    private func profile(_ overview: AtelierOverview) -> AtelierProfile? {
        profileId == "libre" ? nil : overview.profiles.first { $0.id == profileId }
    }

    private func request(_ overview: AtelierOverview, _ setup: AtelierSetup, dryRun: Bool) -> AtelierCreateRequest {
        let objective = cap.trimmingCharacters(in: .whitespacesAndNewlines)
        return AtelierCreateRequest(
            name: name.trimmingCharacters(in: .whitespacesAndNewlines),
            parentDir: parentDir(overview, setup),
            mode: mode,
            teamMembers: mode == "team_project" ? members : nil,
            harnaisProfil: harnaisProfil,
            profileSheet: mode == "team_project" ? nil : profile(overview)?.path,
            cap: objective.isEmpty ? nil : objective,
            provider: provider,
            enabledToolTypes: tools,
            enabledWorkflows: workflows,
            createAgentsMd: agentsMd,
            dryRun: dryRun
        )
    }

    private func canContinue(_ overview: AtelierOverview, _ setup: AtelierSetup) -> Bool {
        !Atelier.folderName(name).isEmpty && !parentDir(overview, setup).isEmpty
    }

    private func go(_ target: Int, _ overview: AtelierOverview, _ setup: AtelierSetup) {
        guard target == 1 || canContinue(overview, setup) else { return }
        if target == 3 && step != 3 {
            pinned = Set((profile(overview)?.recommendedTools ?? []) + tools)
            othersOpen = false
        }
        step = target
    }

    // ── l'écran ──

    private func form(_ overview: AtelierOverview, _ setup: AtelierSetup) -> some View {
        let wanted: AtelierCreateRequest? = step == 3 ? request(overview, setup, dryRun: true) : nil
        return AtelierScroll {
            steps(overview, setup)
            if let problem { Text(problem).font(.footnote).foregroundStyle(Color.bad) }
            switch step {
            case 1: shape(overview, setup)
            case 2: if mode == "team_project" { team() } else { sheets(overview) }
            default: budget(overview)
            }
        }
        .id(step)
        .disabled(busy)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            HStack(spacing: 10) {
                if step > 1 {
                    Button("Retour") { go(step - 1, overview, setup) }.buttonStyle(SecondaryButton())
                }
                if step < 3 {
                    Button("Suivant") { go(step + 1, overview, setup) }
                        .buttonStyle(PrimaryButton())
                        .disabled(step == 1 && !canContinue(overview, setup))
                } else {
                    Button(busy ? "Création…" : mode == "team_project" ? "Créer l'équipe et ouvrir" : "Créer l'agent et ouvrir") { confirming = true }
                        .buttonStyle(PrimaryButton())
                        .disabled(busy || preview?.ok != true)
                        .confirmationDialog("Créer « \(name.trimmingCharacters(in: .whitespaces)) » ?", isPresented: $confirming, titleVisibility: .visible) {
                            Button(mode == "team_project" ? "Créer l'équipe et ouvrir" : "Créer l'agent et ouvrir") { submit(overview, setup) }
                            Button("Annuler", role: .cancel) {}
                        } message: {
                            Text(mode == "team_project" ? "Les dossiers et consignes sont écrits sur le Mac et \(members.count) sessions s'ouvrent." : "Le dossier et les consignes sont écrits sur le Mac et une session s'ouvre.")
                        }
                }
            }
            .disabled(busy)
            .padding(.horizontal, 16).padding(.vertical, 10)
            .background(Color.ground)
        }
        .task(id: wanted) { await dryRun(wanted) }
    }

    private func note(_ text: String) -> some View {
        Text(text).font(.caption).foregroundStyle(Color.muted).multilineTextAlignment(.leading)
    }

    private func steps(_ overview: AtelierOverview, _ setup: AtelierSetup) -> some View {
        let names = ["1. Dossier", mode == "team_project" ? "2. Équipe" : "2. Fiche", "3. Outils"]
        return VStack(spacing: 6) {
            AtelierSteps(done: step, total: 3)
            HStack {
                ForEach(1...3, id: \.self) { n in
                    if n > 1 { Spacer() }
                    Button(names[n - 1]) { go(n, overview, setup) }
                        .font(.caption)
                        .foregroundStyle(n == step ? Color.ink : Color.muted)
                        .buttonStyle(.plain)
                        .accessibilityAddTraits(n == step ? .isSelected : [])
                }
            }
        }
    }

    // ── 1. forme et dossier ──

    @ViewBuilder
    private func shape(_ overview: AtelierOverview, _ setup: AtelierSetup) -> some View {
        AtelierGrid(minimum: 260) {
            modeRow("solo", "Agent seul", "Un dossier, une mission", "person")
            modeRow("team_project", "Équipe projet", "Trois agents, une mémoire", "person.3")
            modeRow("team_member", "Ajouter à une équipe", "Un agent de plus", "plus")
        }
        TextField(mode == "team_project" ? "Nom du nouveau projet" : "Nom du nouvel agent", text: Binding(get: { name }, set: { value in
            name = String(value.prefix(80))
            if !prefixEdited { prefix = Atelier.teamPrefix(name) }
        }))
        .autocorrectionDisabled()
        .atelierCard()
        .padding(.top, 4)
        VStack(alignment: .leading, spacing: 16) {
            let all = engines(setup)
            HStack(spacing: 12) {
                glyph("cpu")
                Text("Moteur")
                Spacer()
                Menu {
                    ForEach(all) { engine in
                        Button(engine.available ? engine.name : "\(engine.name) · \(engine.reason ?? "Indisponible")") { provider = engine.id }
                            .disabled(!engine.available)
                    }
                } label: {
                    HStack(spacing: 6) {
                        Text(all.first { $0.id == provider }?.name ?? "Claude")
                        Image(systemName: "chevron.up.chevron.down").font(.caption2)
                    }
                    .foregroundStyle(Color.muted)
                }
                .accessibilityLabel("Moteur")
            }
            if mode == "team_project" {
                HStack(spacing: 12) {
                    glyph("textformat")
                    Text("Préfixe")
                    TextField("TEST-", text: Binding(get: { prefix }, set: { prefix = String($0.prefix(16)); prefixEdited = true }))
                        .multilineTextAlignment(.trailing)
                        .textInputAutocapitalization(.characters)
                        .autocorrectionDisabled()
                }
            }
            folding("Emplacement", place(overview, setup), "folder")
            if unfolded == "Emplacement" { location(overview, setup) }
            folding("Objectif", cap.isEmpty ? "Facultatif" : cap, "text.bubble")
            if unfolded == "Objectif" {
                TextField("Ce que l'agent doit tenir, en une phrase", text: Binding(get: { cap }, set: { cap = String($0.prefix(600)) }), axis: .vertical)
                    .lineLimit(2...6)
            }
        }
        .atelierCard()
    }

    private func glyph(_ symbol: String) -> some View {
        Image(systemName: symbol).fontWeight(.light).frame(width: 24).accessibilityHidden(true)
    }

    /// Une ligne et sa valeur ; la toucher montre ses réglages dessous.
    private func folding(_ title: String, _ value: String, _ symbol: String) -> some View {
        Button {
            withAnimation(.snappy) { unfolded = unfolded == title ? nil : title }
        } label: {
            HStack(spacing: 12) {
                glyph(symbol)
                Text(title)
                Spacer()
                Text(value).foregroundStyle(Color.muted).lineLimit(1)
                AtelierChevron().rotationEffect(.degrees(unfolded == title ? 90 : 0))
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
    }

    private func place(_ overview: AtelierOverview, _ setup: AtelierSetup) -> String {
        if mode != "team_member" && atRoot { return subFolder.isEmpty ? "À la racine" : subFolder }
        let dir = chosenDir(overview, setup)
        return setup.projects.first { $0.path == dir }?.name ?? "Aucun"
    }

    private struct Engine: Identifiable {
        let id: String
        let name: String
        var available = true
        var reason: String?
    }

    private func engines(_ setup: AtelierSetup) -> [Engine] {
        if setup.providers.isEmpty { return [Engine(id: "claude", name: "Claude"), Engine(id: "antigravity", name: "Antigravity")] }
        return setup.providers.map { p in
            Engine(id: p.id, name: p.id == "claude" ? "Claude" : p.id == "antigravity" ? "Antigravity" : p.name, available: p.available, reason: p.reason)
        }
    }

    private func modeRow(_ id: String, _ title: String, _ hint: String, _ symbol: String) -> some View {
        Button { mode = id } label: { choice(symbol, title, hint, "", chosen: mode == id) }
            .buttonStyle(AtelierCardStyle(fill: mode == id ? Color.amber.opacity(0.16) : Color.card))
            .accessibilityAddTraits(mode == id ? .isSelected : [])
    }

    /// Une case à choisir : son icône, son nom, ce qu'elle fait, et la coche.
    private func choice(_ symbol: String, _ title: String, _ line: String, _ detail: String, chosen: Bool) -> some View {
        HStack(spacing: 12) {
            AtelierIcon(symbol: symbol, tint: chosen ? .accentText : nil)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.body.weight(.semibold))
                if !line.isEmpty { Text(line).font(detail.isEmpty ? .caption : .subheadline).foregroundStyle(detail.isEmpty ? Color.muted : Color.ink).multilineTextAlignment(.leading) }
                if !detail.isEmpty { note(detail) }
            }
            Spacer(minLength: 6)
            if chosen { Image(systemName: "checkmark").foregroundStyle(Color.accentText) }
        }
    }

    @ViewBuilder
    private func location(_ overview: AtelierOverview, _ setup: AtelierSetup) -> some View {
        let atelierRoot = root(overview)
        VStack(alignment: .leading, spacing: 12) {
            if mode != "team_member" {
                Picker("Emplacement", selection: Binding(get: { atRoot }, set: { atRoot = $0; if $0 { subFolder = "" } })) {
                    Text("À la racine").tag(true)
                    Text("Dans un dossier existant").tag(false)
                }
                .pickerStyle(.segmented)
            }
            if mode != "team_member" && atRoot {
                VStack(alignment: .leading, spacing: 3) {
                    note("Racine de l'atelier")
                    Text(atelierRoot.isEmpty ? "Chargement…" : atelierRoot).font(.caption.monospaced())
                }
                VStack(alignment: .leading, spacing: 4) {
                    note("Sous-dossier intermédiaire (facultatif)")
                    TextField("Ex. Projets, Clients… (vide = direct à la racine)", text: Binding(get: { subFolder }, set: { subFolder = String($0.prefix(48)) }))
                        .autocorrectionDisabled()
                }
            } else if setup.projects.isEmpty {
                note("Aucun projet connu sur ce Mac.")
            } else {
                Picker("Dossier", selection: Binding(get: { chosenDir(overview, setup) }, set: { picked = $0 })) {
                    ForEach(setup.projects) { project in
                        VStack(alignment: .leading) {
                            Text(project.name)
                            Text(project.path)
                        }
                        .tag(project.path)
                    }
                }
                .pickerStyle(.menu)
                note(chosenDir(overview, setup))
            }
            let target = Atelier.targetPath(parent: parentDir(overview, setup), name: name, mode: mode)
            if !target.isEmpty {
                VStack(alignment: .leading, spacing: 3) {
                    note("Nouveau dossier créé automatiquement")
                    Text(target).font(.caption.monospaced()).textSelection(.enabled)
                }
            }
        }
    }

    // ── 2. l'équipe ──

    private static let roles: [String: (title: String, color: Color, hint: String)] = [
        "po": ("PO · Produit", Color.codeA, "Cadrage, priorités et besoins métier. Ne déploie jamais en Production."),
        "qa": ("QA · Qualité", Color.live, "Tests, vérification critique et guichet unique des questions."),
        "ops": ("OPS · Production", Color.ok, "Code, infrastructure et seul autorisé en Production (avec accord)."),
        "nxt": ("NXT · Futur", Color.codeC, "Préparation des prochaines versions et chantiers d'exploration."),
    ]

    @ViewBuilder
    private func team() -> some View {
        let title = name.trimmingCharacters(in: .whitespaces)
        let hasNext = members.contains { $0.role == "nxt" }
        VStack(alignment: .leading, spacing: 6) {
            Text("Architecture posée pour « \(title.isEmpty ? "Projet" : title) »").font(.headline)
            note("La racine porte la mémoire partagée et les règles communes. Chaque agent travaille dans son propre dossier isolé et ne peut pas modifier les fichiers des autres.")
        }
        AtelierHeading("L’équipe", "\(members.count) agents")
        AtelierGrid(minimum: 260) {
            ForEach(members) { member in
                let role = Self.roles[member.role]
                HStack(alignment: .top, spacing: 12) {
                    AtelierAvatar(name: member.name)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(role?.title ?? member.name).font(.body.weight(.semibold))
                        note(role?.hint ?? "")
                        Text("agents/\(member.name)/").font(.caption.monospaced()).foregroundStyle(Color.muted)
                    }
                }
                .atelierCard()
            }
        }
        Button(hasNext ? "Retirer NXT" : "+ Ajouter NXT (versions futures)") {
            if hasNext { members.removeAll { $0.role == "nxt" } } else { members.append(AtelierMember(name: "NXT", role: "nxt")) }
        }
        .buttonStyle(SecondaryButton())
        AtelierHeading("Règles posées")
        VStack(alignment: .leading, spacing: 14) {
            rule("Séparation des pouvoirs", "Seul OPS peut toucher la Production, et uniquement avec un laissez-passer signé par toi.")
            rule("Guichet unique", "QA vérifie les livrables et centralise les questions pour t'éviter le bruit.")
            rule("17 gardes actives", "Secrets protégés, commits vérifiés et consignes partagées sur Claude comme sur Antigravity.")
        }
        .atelierCard()
    }

    private func rule(_ title: String, _ text: String) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(title).font(.subheadline.weight(.semibold))
            note(text)
        }
    }

    // ── 2. la fiche métier ──

    private static let domains: [(id: String, label: String, profiles: Set<String>)] = [
        ("tech", "Tech & Produit", ["dev", "po", "ops", "qa", "cto", "harness"]),
        ("data", "Données & BI", ["bi", "viz"]),
        ("design", "Design & Contenu", ["designer", "editeur", "marketing"]),
        ("conseil", "Conseil & Contrôle", ["comptable", "juriste", "hacker", "expert"]),
    ]

    private func domainOf(_ profile: AtelierProfile) -> String {
        Self.domains.first { $0.profiles.contains(profile.id.lowercased()) }?.id ?? (profile.harnaisProfil == "expert" ? "conseil" : "tech")
    }

    private static let symbols = ["dev": "chevron.left.forwardslash.chevron.right", "qa": "checkmark", "designer": "slider.horizontal.3", "po": "list.bullet.clipboard",
                                  "ops": "server.rack", "bi": "chart.bar", "viz": "chart.pie", "editeur": "pencil", "marketing": "megaphone", "comptable": "eurosign",
                                  "juriste": "building.columns", "hacker": "lock.shield", "cto": "cpu", "harness": "wrench.and.screwdriver"]

    @ViewBuilder
    private func sheets(_ overview: AtelierOverview) -> some View {
        let profiles = overview.profiles
        let filled = Self.domains.filter { d in profiles.contains { domainOf($0) == d.id } }
        Picker("Mémoire", selection: $harnaisProfil) {
            Text("Mémoire Projet").tag("developpeur")
            Text("Mémoire Expert").tag("expert")
        }
        .pickerStyle(.segmented)
        note(harnaisProfil == "expert" ? "Fiches métier libres (Expert)." : "Structure projet : 4 faits et un parcours.")
        AtelierHeading("Sa fiche", "son métier")
        AtelierChips(
            items: [AtelierChip(id: "all", label: "Tous \(profiles.count)")]
                + filled.map { d in AtelierChip(id: d.id, label: "\(d.label) \(profiles.filter { domainOf($0) == d.id }.count)") },
            selected: { $0 == domain },
            pick: { domain = $0 }
        )
        AtelierGrid(minimum: 260) {
            ForEach(profiles.filter { domain == "all" || domainOf($0) == domain }) { sheet in
                let on = profileId == sheet.id
                Button { apply(sheet) } label: {
                    choice(Self.symbols[sheet.id.lowercased()] ?? "person", sheet.name, sheet.tagline.isEmpty ? sheet.summary : sheet.tagline, facts(sheet), chosen: on)
                }
                .buttonStyle(AtelierCardStyle(fill: on ? Color.amber.opacity(0.16) : Color.card))
                .accessibilityAddTraits(on ? .isSelected : [])
            }
            Button { profileId = "libre" } label: { choice("bubble", "Sans fiche", "Un agent libre", "Tout à régler", chosen: profileId == "libre") }
                .buttonStyle(AtelierCardStyle(fill: profileId == "libre" ? Color.amber.opacity(0.16) : Color.card))
                .accessibilityAddTraits(profileId == "libre" ? .isSelected : [])
        }
    }

    private func facts(_ sheet: AtelierProfile) -> String {
        var parts = [sheet.profileClass == "conseiller" ? "Conseiller" : "Exécutant"]
        if let window = sheet.contextWindow { parts.append("\(Int((Double(window) / 1000).rounded())) k") }
        if sheet.harnaisProfil == "expert" { parts.append("Fiches expert") }
        if sheet.skillsCount > 0 { parts.append("\(sheet.skillsCount) savoir-faire") }
        let count = sheet.recommendedTools.count
        if count > 0 { parts.append("\(count) capacité\(count > 1 ? "s" : "")") }
        return parts.joined(separator: " · ")
    }

    private func apply(_ sheet: AtelierProfile) {
        profileId = sheet.id
        harnaisProfil = sheet.harnaisProfil.isEmpty ? "developpeur" : sheet.harnaisProfil
        tools = sheet.recommendedTools
        var wanted = ["parcours"]
        let id = sheet.id.lowercased()
        if ["bi", "pbi", "viz"].contains(id) { wanted.append("pbi") }
        if ["qa", "designer", "dev", "editeur"].contains(id) { wanted.append("ecart") }
        workflows = wanted
    }

    // ── 3. outils et budget ──

    @ViewBuilder
    private func budget(_ overview: AtelierOverview) -> some View {
        let types = overview.toolTypes
        let total = overview.catalogTokens
        let active = types.filter { tools.contains($0.id) }.reduce(0) { $0 + $1.estimatedTokens }
        let level = active <= 8000 ? "Léger et rapide." : active <= 18000 ? "Modéré." : "Lourd : contexte chargé."
        let main = types.filter { pinned.contains($0.id) }
        let others = types.filter { !pinned.contains($0.id) }

        VStack(alignment: .leading, spacing: 10) {
            AtelierWeight(tokens: active)
            AtelierBar(value: active, max: total, color: AtelierBar.tint(active))
            note("Sur ~\(Atelier.tokens(total)) possibles. \(level)")
        }
        .atelierCard()
        AtelierHeading(profile(overview) != nil ? "Pour cette fiche" : "Outils actifs", "\(main.filter { tools.contains($0.id) }.count) actives")
        AtelierGrid { ForEach(main) { AtelierToolToggle(type: $0, enabled: $tools) } }
        if !others.isEmpty {
            Button { withAnimation(.snappy) { othersOpen.toggle() } } label: {
                HStack {
                    Text("Autres outils")
                    Spacer()
                    Text("\(others.count)").foregroundStyle(Color.muted)
                    AtelierChevron().rotationEffect(.degrees(othersOpen ? 90 : 0))
                }
            }
            .buttonStyle(AtelierCardStyle())
            if othersOpen { AtelierGrid { ForEach(others) { AtelierToolToggle(type: $0, enabled: $tools) } } }
        }
        if !overview.workflows.isEmpty {
            AtelierHeading("Parcours", "0 jeton")
            ForEach(overview.workflows) { flow in
                Toggle(isOn: Binding(
                    get: { workflows.contains(flow.id) },
                    set: { on in
                        workflows.removeAll { $0 == flow.id }
                        if on { workflows.append(flow.id) }
                    }
                )) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(flow.name).font(.body.weight(.semibold))
                        note(flow.tagline)
                        Text(AtelierNames.command(flow.command)).font(.caption.monospaced()).foregroundStyle(Color.muted)
                    }
                }
                .tint(Color.ok)
                .atelierCard()
            }
        }
        VStack(alignment: .leading, spacing: 8) {
            Toggle("Créer aussi un pont AGENTS.md", isOn: $agentsMd).tint(Color.ok)
            Text("Facultatif : le harnais injecte déjà CLAUDE.md dans Antigravity automatiquement. Utile pour ouvrir le projet dans Codex ou Cursor.").font(.caption).foregroundStyle(Color.muted)
        }
        .atelierCard()
        AtelierHeading("Ce qui va être posé", "essai à blanc")
        if let previewError { Text(previewError).font(.footnote).foregroundStyle(Color.bad) }
        if let preview, preview.ok {
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 12) {
                    AtelierIcon(symbol: "folder", tint: .accentText)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(name.trimmingCharacters(in: .whitespaces)).font(.body.weight(.semibold))
                        note("\(preview.alreadyExists ? "Dossier existant" : "Nouveau dossier"), \(preview.files.count) fichier\(preview.files.count > 1 ? "s" : "")")
                    }
                    Spacer(minLength: 6)
                    AtelierTag(text: preview.alreadyExists ? "Additif" : "Nouveau", color: preview.alreadyExists ? .amber : Color.ok)
                }
                Text(preview.cwd).font(.caption.monospaced()).foregroundStyle(Color.muted).textSelection(.enabled)
                ForEach(Array(preview.files.enumerated()), id: \.offset) { _, file in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text(file.action == "create" ? "+" : file.action == "update" ? "~" : "=")
                            .foregroundStyle(file.action == "create" ? Color.ok : file.action == "update" ? Color.amber : Color.muted)
                            .accessibilityLabel(file.action == "create" ? "créé" : file.action == "update" ? "mis à jour" : "gardé")
                        Text(file.path).lineLimit(2).truncationMode(.middle)
                    }
                    .font(.caption.monospaced())
                }
            }
            .atelierCard()
        } else if previewError == nil {
            AtelierWaiting(text: "Aperçu…") {}
        }
    }

    // ── les gestes ──

    /// L'aperçu se refait à chaque changement : le bouton final ne s'allume que sur un aperçu à jour.
    private func dryRun(_ wanted: AtelierCreateRequest?) async {
        preview = nil
        previewError = nil
        guard let wanted, let client = store.client else { return }
        do {
            try await Task.sleep(for: .milliseconds(300))
            let reply = try await client.atelierCreate(wanted)
            guard !Task.isCancelled else { return }
            preview = reply
            if !reply.ok { previewError = reply.error ?? "Impossible de prévisualiser la création." }
        } catch {
            if !Task.isCancelled { previewError = error.localizedDescription }
        }
    }

    private func submit(_ overview: AtelierOverview, _ setup: AtelierSetup) {
        guard let client = store.client, !busy else { return }
        let wanted = request(overview, setup, dryRun: false)
        let team = mode == "team_project"
        let engine = provider
        let pre = prefix.trimmingCharacters(in: .whitespaces)
        let names = members.map(\.name).joined(separator: " · ")
        busy = true
        problem = nil
        Task {
            defer { busy = false }
            let result: AtelierCreateResult
            do {
                result = try await client.atelierCreate(wanted)
            } catch {
                problem = error.localizedDescription
                return
            }
            guard result.ok else {
                problem = result.error ?? "La création a échoué."
                return
            }
            // Le nouveau dossier doit porter son nom dans la liste des sessions.
            if let fresh = try? await client.atelierSetup(), !fresh.projects.isEmpty { store.projects = fresh.projects }
            if team && !result.createdAgents.isEmpty {
                do {
                    let head = try await openTeam(client, result.createdAgents, provider: engine, prefix: pre)
                    finish(AtelierOutcome(open: head))
                } catch {
                    problem = "Créé sur le Mac, mais ouverture impossible : \(error.localizedDescription)"
                }
                return
            }
            let first = result.createdAgents.first
            let cwd = first?.cwd ?? result.cwd
            let title = first?.name ?? wanted.name
            do {
                let existing = store.sessions.first { $0.archived != true && $0.kind != "chat" && Atelier.samePlace($0.cwd, cwd) }
                let id: String
                if let existing {
                    id = existing.id
                } else {
                    let session = try await client.atelierSession(provider: engine, cwd: cwd, title: title)
                    add(session)
                    id = session.id
                }
                let said = team ? "Équipe « \(wanted.name) » (\(names)) créée au harnais. Session \(title) ouverte." : "Agent « \(wanted.name) » créé dans \(result.cwd) et ouvert."
                finish(AtelierOutcome(notice: said, open: id))
            } catch {
                finish(AtelierOutcome(notice: "Créé dans \(result.cwd), mais ouverture impossible : \(error.localizedDescription)"))
            }
        }
    }

    /// QA en tête d'équipe, les autres rattachés à sa session.
    private func openTeam(_ client: HudClient, _ created: [AtelierCreated], provider: String, prefix: String) async throws -> String {
        let ordered = created.enumerated().sorted { a, b in (a.element.rank, a.offset) < (b.element.rank, b.offset) }.map(\.element)
        let lead = ordered[0]
        let parent = try await client.atelierSession(provider: provider, cwd: lead.cwd, title: prefix + lead.short)
        add(parent)
        for member in ordered.dropFirst() {
            var child = try await client.atelierSession(provider: provider, cwd: member.cwd, title: prefix + member.short)
            try await client.patch(child.id, "parentId", .text(parent.id))
            child.parentId = parent.id
            add(child)
        }
        return parent.id
    }

    /// La liste arrive aussi par la connexion vive ; on n'attend pas pour pouvoir ouvrir la session.
    private func add(_ session: Session) {
        if let i = store.sessions.firstIndex(where: { $0.id == session.id }) {
            if session.parentId != nil { store.sessions[i].parentId = session.parentId }
        } else {
            store.sessions.append(session)
        }
    }

    private func finish(_ outcome: AtelierOutcome) {
        done(outcome)
        dismiss()
    }
}
