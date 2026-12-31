// L'état de l'app : la liste, les fils ouverts, et la liaison en direct qui se rattrape seule.
import HudKit
import SwiftUI
import UserNotifications

enum AppTab: String { case agents, chats, pages, atelier }

@MainActor @Observable
final class Store {
    var client: HudClient? = Vault.client
    var sessions: [Session] = []
    var sections: [ListSection] = []
    var projects: [Project] = []
    var timelines: [String: Timeline] = [:]
    var drafts: [String: String] = [:]
    var attached: [String: Attachments] = [:]
    /** Une question à la fois : les réponses déjà données, et les choix cochés de la question en cours. */
    /** Les réponses en cours d'écriture, et les questions repliées pour relire le fil, par demande. */
    var askDrafts: [String: AskDraft] = [:]
    var askFolded: Set<String> = []
    /// Les questions dont la réponse est partie : leur carte s'efface au toucher, sans attendre le Mac.
    private var askSent: Set<String> = []
    /** Les moteurs d'agent prêts sur le Mac ; vide tant qu'il ne l'a pas dit. */
    var engines: [String] = []
    /** Les sorties coupées déjà redemandées. */
    @ObservationIgnored private var filling: Set<String> = []
    /** Touché dans un fil : le fichier que « Fichiers » doit ouvrir, la commande que « Terminal » doit écrire. */
    var fileToOpen: [String: String] = [:]
    var commandToType: [String: String] = [:]
    var tab = AppTab.agents
    /** Le tiroir de l'iPhone. */
    var drawer = false
    var path: [String] = []
    var chatPath: [String] = []
    var online = false
    /** Écrits et pas encore reçus par HUD : ils partent dès que la liaison est là. */
    var outbox = Store.loadOutbox() { didSet { if outbox != oldValue { keepOutbox() } } }
    /** Partis à l'instant : pas encore la peine de les dire en attente. */
    var fresh: Set<String> = []
    /** Coupé depuis assez longtemps pour le dire. */
    var unreachable = false
    var notice: String?
    /// Les avis de consommation encore ouverts, le plus haut d'abord.
    private(set) var usageAlerts: [UsageAlert] = []
    private var dismissedAlerts = Set(UserDefaults.standard.stringArray(forKey: "avisFermes") ?? [])
    var usageAlert: UsageAlert? {
        let now = Date.now.timeIntervalSince1970 * 1000
        return usageAlerts.filter { !dismissedAlerts.contains($0.cle) && ($0.resetsAt ?? .infinity) > now }.max { $0.seuil < $1.seuil }
    }
    func dismissAlert(_ alert: UsageAlert) {
        // Fermer le plus haut ferme aussi les seuils plus bas du même compte.
        for a in usageAlerts where a.accountId == alert.accountId && a.seuil <= alert.seuil { dismissedAlerts.insert(a.cle) }
        UserDefaults.standard.set(Array(dismissedAlerts.suffix(50)), forKey: "avisFermes")
    }
    private func add(_ alert: UsageAlert) {
        usageAlerts.removeAll { $0.cle == alert.cle }
        usageAlerts.append(alert)
    }
    /** Où en sont les alertes, dit dans les réglages : jamais par une fenêtre. */
    var alertState = "Pas encore demandées"
    /** Les groupes repliés de la liste. */
    /** Le nom du poste distant piloté, s'il y en a un. */
    var hostName: String?
    /** Compte les dépôts, pour redessiner la liste après chacun. */
    var drops = 0
    var folded = Store.load(Set<String>.self, "folded") ?? [] { didSet { Store.save(folded, "folded") } }
    var seen = Store.load(Seen.self, "seen") ?? Seen() { didSet { if seen != oldValue { scheduleSeenSave() } } }
    var arrangement = Store.load(Arrangement.self, "arrangement") ?? Arrangement() { didSet { Store.save(arrangement, "arrangement") } }

    @ObservationIgnored private var loop: Task<Void, Never>?
    @ObservationIgnored private var socket: URLSessionWebSocketTask?
    @ObservationIgnored private var deviceToken: String?
    @ObservationIgnored private var grace: Task<Void, Never>?
    @ObservationIgnored private var acks: [String: CheckedContinuation<Bool, Never>] = [:]
    @ObservationIgnored private var flushing: Task<Void, Never>?
    @ObservationIgnored private var sent: [String: Outbox.Item] = [:]
    @ObservationIgnored private var keepTask: Task<Void, Never>?
    @ObservationIgnored private var seenTask: Task<Void, Never>?
    @ObservationIgnored private var lastBadge: Int?
    @ObservationIgnored private var replaying: Set<String> = []
    @ObservationIgnored private var replayBuffer: [String: [HudEvent]] = [:]
    private static let waitingFile = URL.applicationSupportDirectory.appending(path: "envois.json")
    private static let cache = URL.cachesDirectory.appending(path: "liste.json")
    private static let kept = URL.applicationSupportDirectory.appending(path: "brouillons.json")

    /// Ce qu'on a laissé en quittant l'app : la conversation ouverte, et ce qui n'est pas parti.
    private struct Left: Codable {
        var open: String?
        var drafts: [String: String]
        var attached: [String: Attachments]
    }

    private struct Snapshot: Codable {
        var sessions: [Session]
        var sections: [ListSection]
        var projects: [Project]
    }

    init() {
        // La dernière liste connue s'affiche avant que le réseau réponde.
        if client != nil, let data = try? Data(contentsOf: Self.cache), let s = try? JSONDecoder().decode(Snapshot.self, from: data) {
            (sessions, sections, projects) = (s.sessions, s.sections, s.projects)
        }
        guard client != nil, let data = try? Data(contentsOf: Self.kept), let left = try? JSONDecoder().decode(Left.self, from: data) else { return }
        (drafts, attached) = (left.drafts, left.attached)
        if let id = left.open, session(id) != nil { open(id) }
    }

    /// iOS peut fermer l'app dès qu'elle passe derrière (le temps d'aller chercher une image) : tout se range là.
    func stash() {
        let left = Left(open: hostName == nil ? openId : nil, drafts: drafts.filter { !$0.value.isEmpty }, attached: attached)
        try? FileManager.default.createDirectory(at: .applicationSupportDirectory, withIntermediateDirectories: true)
        try? JSONEncoder().encode(left).write(to: Self.kept, options: .atomic)
    }

    func forget() {
        try? FileManager.default.removeItem(at: Self.kept)
        (drafts, attached, path, chatPath) = ([:], [:], [], [])
        outbox = Outbox()
    }

    private static func load<T: Decodable>(_: T.Type, _ key: String) -> T? {
        UserDefaults.standard.data(forKey: key).flatMap { try? JSONDecoder().decode(T.self, from: $0) }
    }
    private static func save(_ value: some Encodable, _ key: String) { UserDefaults.standard.set(try? JSONEncoder().encode(value), forKey: key) }

    /// La deuxième ligne d'un agent : ce qu'il a dit en dernier, sinon quand.
    func detail(_ row: HudKit.Row) -> String { Listing.detail(row) ?? Date.short(row.session.updatedAt) }

    var blocks: [Block] { Listing.agents(sessions, sections: sections, projects: projects, arrangement: arrangement, seen: seen, held: openId == held ? held : nil) }
    /// La session ouverte alors qu'elle n'était pas lue : sa ligne ne file pas dans son dossier pendant qu'on la lit.
    var held: String?
    var waitingCount: Int { sessions.count { $0.waits && $0.archived != true } }
    func session(_ id: String) -> Session? { sessions.first { $0.id == id } }
    func label(_ s: Session) -> String { Listing.label(s, projects: projects) }
    var openId: String? { tab == .agents ? path.last : tab == .chats ? chatPath.last : nil }

    func open(_ id: String) {
        // Une alerte vient toujours du poste du service : on y revient avant d'ouvrir son fil.
        if hostName != nil, session(id) == nil { switchHost(nil) }
        if session(id)?.kind == "chat" {
            tab = .chats
            chatPath = [id]
        } else {
            tab = .agents
            path = [id]
        }
    }

    // ── la connexion ──
    func connect(address: String, token: String) async -> String? {
        guard let url = HudClient.url(address) else { return "Adresse refusée : il faut une adresse en https." }
        do {
            let c = try await HudClient.connect(base: url, token: token)
            Vault.keep(c)
            client = c
            resume()
            return nil
        } catch { return error.localizedDescription }
    }

    func disconnect() {
        pause()
        Memory.clear()
        if let client {
            let token = deviceToken
            Task {
                if let token { _ = try? await client.send("api/push/apns/remove", json: ["token": token]) }
                _ = try? await client.send("api/logout", json: [String: String]())
            }
        }
        hostName = nil
        Vault.keep(nil)
        try? FileManager.default.removeItem(at: Self.cache)
        forget()
        client = nil
        (sessions, sections, projects, timelines, path, chatPath) = ([], [], [], [:], [], [])
    }

    /// Piloter un autre poste, ou revenir sur celui-ci : tout ce qui est à l'écran se relit là-bas.
    func switchHost(_ id: String?, name: String? = nil) {
        guard client != nil else { return }
        pause()
        Memory.clear()
        client?.host = id
        hostName = id == nil ? nil : name
        (sessions, sections, projects, timelines, path, chatPath) = ([], [], [], [:], [], [])
        if id == nil, let data = try? Data(contentsOf: Self.cache), let s = try? JSONDecoder().decode(Snapshot.self, from: data) {
            (sessions, sections, projects) = (s.sessions, s.sections, s.projects)
        }
        tab = .agents
        resume()
    }

    // ── la liaison ──
    func resume() {
        guard client != nil else { return }
        pause()
        loop = Task { await run() }
        lost()
        askForAlerts()
    }

    func pause() {
        loop?.cancel()
        loop = nil
        socket?.cancel(with: .goingAway, reason: nil)
        socket = nil
        online = false
        grace?.cancel()
        grace = nil
        unreachable = false
        replaying.removeAll()
        replayBuffer.removeAll()
        for id in Array(acks.keys) { settle(id, false) }
    }

    private func lost() {
        online = false
        guard grace == nil else { return }
        grace = Task {
            try? await Task.sleep(for: .seconds(3))
            if !Task.isCancelled { unreachable = true }
        }
    }

    private func found() {
        online = true
        unreachable = false
        grace?.cancel()
        grace = nil
        flush()
    }

    private func run() async {
        var attempt = 0
        while !Task.isCancelled, let client {
            try? await Task.sleep(for: .seconds(Backoff.delay(attempt: attempt)))
            if Task.isCancelled { return }
            let ws = client.socket()
            socket = ws
            ws.resume()
            for id in Set([path.last, chatPath.last].compactMap { $0 }) { subscribe(id) }
            Task { await loadProjects() }
            // Un écran ouvert après coup reçoit les avis encore en cours ; un service d'avant n'en a pas.
            Task { for alert in (try? await client.usageAlerts()) ?? [] { add(alert) } }
            // Une liaison morte ne le dit pas toujours : on la sonde, et on la coupe si elle reste muette.
            let watch = Task {
                while !Task.isCancelled {
                    try? await Task.sleep(for: .seconds(15))
                    let silent = Task { try await Task.sleep(for: .seconds(10)); ws.cancel() }
                    ws.sendPing { error in if error == nil { silent.cancel() } else { ws.cancel() } }
                }
            }
            do {
                while !Task.isCancelled {
                    let message = try await ws.receive()
                    attempt = 0
                    if !online { found() }
                    if case .string(let s) = message {
                        // Les gros paquets (rejeux, liste) sont décodés hors fil principal pour garder l'UI fluide.
                        let decoded: ServerMessage? = if s.utf8.count >= 4096 {
                            await Task.detached(priority: .userInitiated) { Self.decodeMessage(s) }.value
                        } else {
                            Self.decodeMessage(s)
                        }
                        if let m = decoded { handle(m) }
                    }
                }
            } catch {
                attempt += 1
            }
            watch.cancel()
            replaying.removeAll()
            replayBuffer.removeAll()
            if Task.isCancelled { return }
            lost()
            // La liaison a sauté : une réponse partie n'est peut-être pas arrivée, sa carte revient.
            askSent = []
            for id in Array(acks.keys) { settle(id, false) }
            // Une connexion refusée ne se répare pas en insistant.
            do { _ = try await client.sessions() } catch let e as HudError where e.status == 401 && client.host == nil && !Task.isCancelled {
                disconnect()
                return
            } catch {}
        }
    }

    private func loadProjects() async {
        guard let b = try? await client?.bootstrap() else { return }
        projects = b.projects
        engines = (b.providers ?? []).filter(\.available).map(\.id)
        keep()
    }

    private func handle(_ m: ServerMessage) {
        switch m {
        case .sessions(let all):
            sessions = all
            changed()
        case .session(let s):
            if let i = sessions.firstIndex(where: { $0.id == s.id }) { sessions[i] = s } else { sessions.append(s) }
            changed()
        case .usageAlert(let alert):
            add(alert)
        case .sections(let all):
            sections = all
            keep()
        case .event(let e):
            if replaying.contains(e.sessionId) {
                replayBuffer[e.sessionId, default: []].append(e)
            } else {
                timelines[e.sessionId, default: Timeline()].apply([e])
            }
            if e.type == "error" { askAgain(e.sessionId) }
        case .events(let id, let list):
            if replaying.contains(id) {
                replayBuffer[id, default: []].append(contentsOf: list)
            } else {
                timelines[id, default: Timeline()].apply(list)
                fillTrimmed(id)
            }
        case .replayDone(let id, _):
            replaying.remove(id)
            if let buffered = replayBuffer.removeValue(forKey: id), !buffered.isEmpty {
                timelines[id, default: Timeline()].apply(buffered)
            }
        case .failure(let message, let sessionId, let clientId):
            notice = message
            if let sessionId { askAgain(sessionId) }
            if let clientId {
                if let item = outbox.items.first(where: { $0.id == clientId }) ?? sent[clientId] { outbox.refuse(item, message) }
                settle(clientId, false)
            }
        case .ack(let clientId): settle(clientId, true)
        case .other: break
        }
    }

    private nonisolated static func decodeMessage(_ text: String) -> ServerMessage? {
        try? JSONDecoder().decode(ServerMessage.self, from: Data(text.utf8))
    }

    private func scheduleSeenSave() {
        let snapshot = seen
        seenTask?.cancel()
        seenTask = Task {
            try? await Task.sleep(for: .seconds(1))
            guard !Task.isCancelled else { return }
            Task.detached(priority: .utility) {
                if let data = try? JSONEncoder().encode(snapshot) { UserDefaults.standard.set(data, forKey: "seen") }
            }
        }
    }

    private func changed() {
        seen.see(sessions, open: openId)
        // Finie sous les yeux : lue aussi. App en arrière-plan, personne ne la regarde.
        if let id = openId, session(id)?.status == "idle", UIApplication.shared.applicationState == .active { markRead(id) }
        let badge = waitingCount
        if badge != lastBadge {
            lastBadge = badge
            UNUserNotificationCenter.current().setBadgeCount(badge)
        }
        keep()
    }

    private func keep() {
        guard client?.host == nil else { return } // la liste gardée est celle de ce poste
        // Regroupe les écritures disque et les sort du fil principal (en allégeant les commandes inutiles au démarrage).
        let slim = sessions.map { var s = $0; s.commands = []; return s }
        let snap = Snapshot(sessions: slim, sections: sections, projects: projects)
        let target = Self.cache
        keepTask?.cancel()
        keepTask = Task {
            try? await Task.sleep(for: .milliseconds(1200))
            guard !Task.isCancelled else { return }
            Task.detached(priority: .utility) {
                try? JSONEncoder().encode(snap).write(to: target, options: .completeFileProtectionUntilFirstUserAuthentication)
            }
        }
    }

    private func say(_ object: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: object) else { return }
        socket?.send(.string(String(decoding: data, as: UTF8.self))) { _ in }
    }

    // ── une conversation ──
    func subscribe(_ id: String) {
        let last = timelines[id]?.lastSeq ?? 0
        if last == 0 {
            replaying.insert(id)
            replayBuffer[id] = []
            say(["type": "subscribe", "sessionId": id, "lastSeq": 0, "batch": true, "tail": 600])
        } else {
            say(["type": "subscribe", "sessionId": id, "lastSeq": last, "batch": true])
        }
    }
    func look(_ id: String) {
        subscribe(id)
        if let s = session(id), seen.unread(s) { held = id }
        seen.see(sessions, open: id)
        markRead(id)
    }
    func leave(_ id: String) {
        if held == id { held = nil }
        seen.see(sessions, open: nil)
        markRead(id)
        if id != path.last, id != chatPath.last {
            replaying.remove(id)
            replayBuffer.removeValue(forKey: id)
            say(["type": "unsubscribe", "sessionId": id])
        }
    }
    /** Lue ici, elle l'est sur les autres appareils : le service le retient. Sans liaison, on le redira à l'ouverture. */
    private func markRead(_ id: String) {
        guard let s = session(id), (s.readSeq ?? -1) < s.lastSeq, let client else { return }
        Task { try? await client.patch(id, "read", .flag(true)) }
    }
    // Les gestes sur une conversation passent par la même file que les messages : sans réseau ils attendent, dits en
    // clair, et partent dans l'ordre au retour.
    func cancel(_ id: String) { act(id, .init("cancel", turn: timelines[id]?.turnStart), "Arrêter l'agent") }
    /// Arrêter un seul travail en parallèle : jamais mis en attente, un arrêt tardif viserait autre chose.
    func cancelSubagent(_ id: String, _ work: String) -> Bool {
        guard online else {
            notice = "Le service ne répond pas : l'arrêt n'est pas parti."
            return false
        }
        say(["type": "cancel_subagent", "sessionId": id, "id": work])
        return true
    }
    func unqueue(_ id: String, _ queueId: String) { act(id, .init("unqueue", queueId: queueId), "Retirer de la file : \(queuedText(id, queueId))") }
    func queueEdit(_ id: String, _ queueId: String, _ text: String, images: [Picture] = [], drop: [String] = []) {
        act(id, .init("queue_edit", queueId: queueId, text: text, images: images.isEmpty ? nil : images, drop: drop.isEmpty ? nil : drop), "Corriger dans la file : \(text)")
    }
    func queueMove(_ id: String, _ queueId: String, to index: Int) { act(id, .init("queue_move", queueId: queueId, toIndex: index), "Déplacer dans la file : \(queuedText(id, queueId))") }
    func queueSendNow(_ id: String, _ queueId: String) { act(id, .init("queue_send_now", queueId: queueId), "Envoyer maintenant : \(queuedText(id, queueId))") }
    func queuePause(_ id: String, _ paused: Bool) { act(id, .init("queue_pause", paused: paused), paused ? "Mettre la file en pause" : "Reprendre la file") }
    func queueClear(_ id: String) { act(id, .init("queue_clear", ids: queue(id).queued.map(\.id)), "Vider la file") }
    private func queuedText(_ id: String, _ queueId: String) -> String { queue(id).queued.first { $0.id == queueId }?.text ?? "un message" }

    /** La file de cette conversation, les gestes encore en attente déjà appliqués. */
    func queue(_ id: String) -> (queued: [Queued], paused: Bool) {
        let t = timelines[id]
        return queueAfter(online ? [] : pendingActs(id), t?.queued ?? [], paused: t?.queuePaused == true)
    }
    private func pendingActs(_ id: String) -> [Outbox.Act] { outbox.list(id, host: client?.host).compactMap(\.act) }
    /** Les demandes auxquelles un geste en attente répond déjà : leur carte s'efface. */
    var decided: Set<String> { Set(outbox.items.compactMap(\.act?.requestId)) }

    private func act(_ id: String, _ act: Outbox.Act, _ label: String) {
        guard let client else { return }
        hold(Outbox.Item(id: UUID().uuidString, sessionId: id, host: client.host, text: label, act: act))
    }

    func setModel(_ id: String, _ model: String) { act(id, .init("set_model", model: model), "Changer de modèle") }

    /// Claude ↔ Antigravity, sur la même conversation : le contexte suit au message d'après.
    func switchAgent(_ id: String, to provider: String, force: Bool = false) async { _ = await attempt { try await $0.sessionSwitch(id, provider: provider, force: force) } }
    /// Le mode choisi dans un dossier se retrouve à la prochaine session ouverte là, comme sur le Mac.
    func setMode(_ id: String, _ mode: String) {
        if let s = session(id), s.kind != "chat" {
            var modes = Self.load([String: String].self, "modes") ?? [:]
            modes[Self.modeKey(s.provider, s.worktree?.origin ?? s.cwd)] = mode
            Self.save(modes, "modes")
        }
        act(id, .init("set_mode", mode: mode), "Changer d'autorisation")
    }
    func rememberedMode(_ provider: String, _ cwd: String) -> String? { Self.load([String: String].self, "modes")?[Self.modeKey(provider, cwd)] }
    private static func modeKey(_ provider: String, _ cwd: String) -> String { "\(provider)|\(cwd.lowercased())" }
    func setOption(_ id: String, _ option: String, _ value: String) { act(id, .init("set_option", option: option, value: value), "Changer un réglage") }

    /// Le message est gardé d'abord, envoyé ensuite : sans réseau il attend, app fermée comprise, et part dans
    /// l'ordre au retour. Rend faux seulement quand il n'y a aucun Mac où l'envoyer.
    func send(_ id: String, text: String, images: [Picture], now: Bool = false) async -> Bool {
        guard let client else { return false }
        hold(Outbox.Item(id: UUID().uuidString, sessionId: id, host: client.host, text: text, images: images, now: now ? true : nil))
        return true
    }

    /// Gardé d'abord, envoyé ensuite ; dit « en attente » seulement s'il traîne.
    private func hold(_ item: Outbox.Item) {
        if online {
            fresh.insert(item.id)
            Task {
                try? await Task.sleep(for: .seconds(3))
                fresh.remove(item.id)
            }
        }
        outbox.add(item)
        flush()
    }

    /** Ce qui est à dire « en attente » dans ce fil. */
    func waiting(_ id: String) -> [Outbox.Item] {
        outbox.list(id, host: client?.host).filter { !online || $0.refused != nil || !fresh.contains($0.id) }
    }
    func drop(_ itemId: String) {
        if let request = outbox.items.first(where: { $0.id == itemId })?.act?.requestId { askSent.remove(request) }
        outbox.remove(itemId)
    }
    func retry(_ itemId: String) {
        outbox.retry(itemId)
        flush()
    }

    private func flush() {
        guard flushing == nil else { return }
        flushing = Task {
            while !Task.isCancelled, online, let socket, let client, let item = outbox.next(host: client.host) {
                if let act = item.act {
                    guard await perform(act, on: item.sessionId, socket) else { break }
                    outbox.remove(item.id)
                } else if await deliver(item, on: socket) {
                    sent[item.id] = outbox.remove(item.id)
                } else if outbox.next(host: client.host)?.id == item.id {
                    break // pas parti : la liaison suivante le reprendra
                }
            }
            flushing = nil
        }
    }

    /// Un geste n'a pas d'accusé : un aller-retour sur la liaison dit qu'il est bien arrivé. Rend faux s'il reste à envoyer.
    private func perform(_ act: Outbox.Act, on id: String, _ socket: URLSessionWebSocketTask) async -> Bool {
        if act.type == "cancel" {
            // Au retour, le fil se rattrape d'abord : on n'arrête que le tour qui était visé.
            subscribe(id)
            for _ in 0..<50 where (timelines[id]?.lastSeq ?? 0) < (session(id)?.lastSeq ?? 0) { try? await Task.sleep(for: .milliseconds(100)) }
            guard session(id)?.working == true, act.turn == nil || timelines[id]?.turnStart == act.turn else {
                if session(id)?.working == true { notice = "L'agent était passé à un autre tour : il n'a pas été arrêté." }
                return true
            }
        }
        for frame in act.frames(id) { say(frame) }
        return await withCheckedContinuation { done in
            let once = Once(done)
            socket.sendPing { error in Task { @MainActor in once.settle(error == nil) } }
            Task {
                try? await Task.sleep(for: .seconds(10))
                if once.settle(false) { socket.cancel() }
            }
        }
    }

    private func deliver(_ item: Outbox.Item, on socket: URLSessionWebSocketTask) async -> Bool {
        let pictures = item.images.map { ["mimeType": $0.mimeType, "data": $0.data] }
        var frame: [String: Any] = ["type": "prompt", "sessionId": item.sessionId, "text": item.text, "images": pictures, "clientId": item.id]
        if item.now == true { frame["now"] = true }
        guard let data = try? JSONSerialization.data(withJSONObject: frame) else { return false }
        return await withCheckedContinuation { done in
            acks[item.id] = done
            socket.send(.string(String(decoding: data, as: UTF8.self))) { error in
                if error != nil { Task { @MainActor in self.settle(item.id, false) } }
            }
            Task {
                try? await Task.sleep(for: .seconds(20))
                // Sans accusé, la liaison est morte sans le dire : la refaire relance l'envoi.
                if acks[item.id] != nil { socket.cancel() }
                settle(item.id, false)
            }
        }
    }

    private static func loadOutbox() -> Outbox {
        (try? Data(contentsOf: waitingFile)).flatMap { try? JSONDecoder().decode(Outbox.self, from: $0) } ?? Outbox()
    }
    private func keepOutbox() {
        try? FileManager.default.createDirectory(at: .applicationSupportDirectory, withIntermediateDirectories: true)
        try? JSONEncoder().encode(outbox).write(to: Self.waitingFile, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    private func settle(_ clientId: String, _ ok: Bool) { acks.removeValue(forKey: clientId)?.resume(returning: ok) }

    func decide(_ id: String, _ permission: Permission, _ choice: Choice) {
        act(id, .init("permission", requestId: permission.requestId, optionId: choice.id), "\(choice.label) : \(permission.title)")
    }

    /// Valide la question à l'écran ; tout part quand il n'en manque plus.
    func reply(_ id: String, _ ask: Ask) {
        var draft = askDrafts[ask.requestId] ?? AskDraft(ask)
        let all = draft.next()
        askDrafts[ask.requestId] = draft
        if let all { answer(id, ask, all) }
    }

    /// La question qui attend encore une réponse de l'humain.
    /// Une question que plus personne n'attend (tour fini, relance) ne prend pas la saisie : elle reste au Suivi.
    func openAsk(_ id: String) -> Ask? {
        let asked = session(id)?.status == "waiting_question"
        return unanswered(timelines[id]?.asks ?? []).first { !$0.abandoned || asked }
    }
    /// Sans celles dont la réponse est déjà partie, la plus pressée d'abord.
    func unanswered(_ asks: [Ask]) -> [Ask] { asks.filter { !askSent.contains($0.requestId) && !decided.contains($0.requestId) }.byUrgency }

    /// L'adresse d'une page publiée pendant une coupure : sa sortie arrive coupée, on la relit.
    private func fillTrimmed(_ id: String) {
        guard let client, let trimmed = timelines[id]?.trimmed else { return }
        for (tool, seq) in trimmed where filling.insert("\(id)/\(tool)").inserted {
            Task {
                let output = try? await client.toolOutput(id, seq: seq)
                timelines[id]?.fill(tool, output: output)
                filling.remove("\(id)/\(tool)")
            }
        }
    }

    /// Le Mac n'a pas pu la passer : la carte revient.
    private func askAgain(_ id: String) {
        for ask in timelines[id]?.asks ?? [] { askSent.remove(ask.requestId) }
    }

    func answer(_ id: String, _ ask: Ask, _ answers: [HudClient.Answer]?) {
        let request = ask.requestId
        withAnimation(.snappy) { _ = askSent.insert(request) }
        // Ni confirmation ni refus au bout d'une demi-minute : mieux vaut la remontrer.
        Task {
            try? await Task.sleep(for: .seconds(30))
            askSent.remove(request)
        }
        guard let answers else { return act(id, .init("dismiss", requestId: request), "Écarter la question") }
        act(id, .init("answer", requestId: request, answers: answers), "Ta réponse : " + answers.flatMap { $0.selected + [$0.other].compactMap { $0 } }.joined(separator: ", "))
    }

    /// Ouvre une session et lui donne son premier message.
    func start(provider: String, cwd: String?, kind: String, isolate: Bool, model: String? = nil, mode: String? = nil, text: String, images: [Picture]) async -> Bool {
        var made: Session?
        guard await attempt({ made = try await $0.create(provider: provider, cwd: cwd, kind: kind, isolate: isolate, model: model, mode: mode) }), let s = made else { return false }
        if !sessions.contains(where: { $0.id == s.id }) { sessions.append(s) }
        subscribe(s.id)
        let sent = await send(s.id, text: text, images: images)
        if !sent { drafts[s.id] = text }
        open(s.id)
        return true
    }

    func patch(_ id: String, _ field: String, _ value: JSONField) {
        Task { _ = await attempt { try await $0.patch(id, field, value) } }
    }

    func delete(_ id: String) {
        Task {
            _ = await attempt { try await $0.delete(id) }
            path.removeAll { $0 == id }
            chatPath.removeAll { $0 == id }
        }
    }

    func addSection(_ name: String) {
        Task { _ = await attempt { try await $0.addSection(name) } }
    }
    func renameSection(_ id: String, _ name: String) { arrange { try await $0.renameSection(id, name: name) } }
    func removeSection(_ id: String) { arrange { try await $0.removeSection(id) } }

    /// Un cran plus haut ou plus bas parmi les sections visibles : une position entre ses nouvelles voisines.
    func moveSection(_ section: ListSection, among shown: [ListSection], by step: Int) {
        var list = shown
        guard let i = list.firstIndex(where: { $0.id == section.id }), list.indices.contains(i + step) else { return }
        list.swapAt(i, i + step)
        let at = i + step
        let above = at > 0 ? list[at - 1].position : list[at + 1].position - 2
        let below = at + 1 < list.count ? list[at + 1].position : above + 2
        arrange { try await $0.moveSection(section.id, position: (above + below) / 2) }
    }

    /// Ce qui se tire par son en-tête : une section, ou un projet quand on range par dossier.
    func movable(_ block: Block) -> Bool { block.id.hasPrefix("section:") || (arrangement.group == .folder && block.id.hasPrefix("group:")) }

    /// Une ligne glissée dans la liste : l'ordre devient celui posé à la main.
    func drag(_ lines: [Line], from: IndexSet, to: Int) {
        guard let from = from.first, let move = Listing.move(lines, blocks: blocks, from: from, to: to) else { return }
        drops += 1
        switch move {
        case .section(let id, let after, let before):
            shift(id, after: after, before: before)
        case .mixed(let order, let moved):
            let ids = { (list: [String]) in list.filter { $0.hasPrefix("section:") }.map { String($0.dropFirst(8)) } }
            let new = ids(order)
            if new != ids(blocks.map(\.id)), let i = new.firstIndex(of: String(moved.dropFirst(8))) {
                shift(new[i], after: i > 0 ? new[i - 1] : nil, before: i + 1 < new.count ? new[i + 1] : nil)
            }
            if arrangement.group == .folder { arrangement.place(order, sections: sections) }
        case .folders(let order):
            arrangement.folders = Arrangement.keeping(arrangement.folders, order)
        case .session(let id, let order, let section):
            arrangement.order = Arrangement.keeping(arrangement.order, order)
            arrangement.sort = .manual
            if let section { patch(id, "sectionId", section.isEmpty ? .none : .text(section)) }
        }
    }

    /// Une section prend sa place entre ses voisines.
    private func shift(_ id: String, after: String?, before: String?) {
        let place = { (other: String?) in other.flatMap { o in self.sections.first { $0.id == o }?.position } }
        let low = place(after) ?? (place(before) ?? 1) - 2
        let position = (low + (place(before) ?? low + 2)) / 2
        guard let i = sections.firstIndex(where: { $0.id == id }) else { return }
        sections[i].position = position // tout de suite : la ligne ne revient pas en attendant le service
        arrange { try await $0.moveSection(id, position: position) }
    }

    private func arrange(_ work: @escaping (HudClient) async throws -> Void) {
        Task {
            if await attempt(work), let fresh = try? await client?.listSections() { sections = fresh }
        }
    }

    private func attempt(_ work: (HudClient) async throws -> Void) async -> Bool {
        guard let client else { return false }
        do {
            try await work(client)
            return true
        } catch {
            notice = error.localizedDescription
            return false
        }
    }

    // ── les alertes ──
    private func askForAlerts() {
        #if DEBUG
        if ProcessInfo.processInfo.environment["HUD_NO_ALERTS"] != nil { return }
        #endif
        Task {
            if (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge])) == true {
                UIApplication.shared.registerForRemoteNotifications()
            }
        }
    }

    func register(deviceToken data: Data) {
        let token = data.map { String(format: "%02x", $0) }.joined()
        deviceToken = token
        let key = Vault.alertKey.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
        let sandbox = Bundle.main.object(forInfoDictionaryKey: "HUDApsEnvironment") as? String != "production"
        struct Device: Encodable { var token: String; var key: String; var sandbox: Bool }
        struct Reply: Decodable { var ready: Bool }
        Task {
            do {
                guard let client else { return }
                let data = try await client.send("api/push/apns", json: Device(token: token, key: key, sandbox: sandbox))
                alertState = (try? JSONDecoder().decode(Reply.self, from: data))?.ready == false ? "Pas encore réglées sur le Mac" : "Actives"
            } catch let e as HudError where e.status == 404 {
                // Le service tourne sur sa version d'avant : il prendra les alertes à sa prochaine relance.
                alertState = "En attente d'une relance de HUD"
            } catch { alertState = error.localizedDescription }
        }
    }
}

/** Une réponse attendue une seule fois, de la liaison ou du délai. */
@MainActor private final class Once {
    private var waiting: CheckedContinuation<Bool, Never>?
    init(_ waiting: CheckedContinuation<Bool, Never>) { self.waiting = waiting }
    @discardableResult func settle(_ ok: Bool) -> Bool {
        guard let waiting else { return false }
        self.waiting = nil
        waiting.resume(returning: ok)
        return true
    }
}
