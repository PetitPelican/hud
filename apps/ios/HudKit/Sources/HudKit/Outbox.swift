import Foundation

/// Les messages écrits et pas encore reçus par HUD. Gardés sur disque, ils partent dans l'ordre au retour du réseau ;
/// chacun porte l'identifiant que le service reconnaît, un second envoi ne fait donc pas deux messages.
public struct Outbox: Codable, Sendable, Equatable {
    /// Un geste sur la conversation : arrêter, ranger la file, répondre. Ses champs portent les noms du protocole.
    public struct Act: Codable, Sendable, Equatable {
        public var type: String
        public var queueId: String?
        public var requestId: String?
        public var text: String?
        public var toIndex: Int?
        public var paused: Bool?
        public var optionId: String?
        public var answers: [HudClient.Answer]?
        public var model: String?
        public var mode: String?
        public var option: String?
        public var value: String?
        /** « Vider » : les messages vus à ce moment-là, pas ceux ajoutés depuis d'un autre appareil. */
        public var ids: [String]?
        /** « Arrêter » : le début du tour visé. Un autre tour ne s'arrête pas. */
        public var turn: Double?
        /** Corriger un message en file : les images qu'on lui ajoute, et celles qu'on en retire. */
        public var images: [Picture]?
        public var drop: [String]?

        public init(_ type: String, queueId: String? = nil, requestId: String? = nil, text: String? = nil, toIndex: Int? = nil, paused: Bool? = nil, optionId: String? = nil,
                    answers: [HudClient.Answer]? = nil, model: String? = nil, mode: String? = nil, option: String? = nil, value: String? = nil, ids: [String]? = nil, turn: Double? = nil, images: [Picture]? = nil, drop: [String]? = nil) {
            (self.type, self.queueId, self.requestId, self.text, self.toIndex, self.paused, self.optionId) = (type, queueId, requestId, text, toIndex, paused, optionId)
            (self.answers, self.model, self.mode, self.option, self.value, self.ids, self.turn) = (answers, model, mode, option, value, ids, turn)
            (self.images, self.drop) = (images, drop)
        }

        /// Ce qu'il remplace : de deux choix pareils, seul le dernier compte. Rien : chacun compte.
        var replaces: String? {
            switch type {
            case "answer", "dismiss", "permission": "demande " + (requestId ?? "")
            case "cancel", "queue_pause", "queue_clear", "set_model", "set_mode": type
            case "set_option": type + (option ?? "")
            case "unqueue", "queue_send_now": type + (queueId ?? "")
            // Une correction qui touche aux images compte à chaque fois : la remplacer les perdrait.
            case "queue_edit": images == nil && drop == nil ? type + (queueId ?? "") : nil
            default: nil
            }
        }

        /// Les trames à envoyer au service.
        public func frames(_ sessionId: String) -> [[String: Any]] {
            if type == "queue_clear", let ids { return ids.map { ["type": "unqueue", "sessionId": sessionId, "queueId": $0] } }
            var bare = self
            (bare.turn, bare.ids) = (nil, nil)
            guard let data = try? JSONEncoder().encode(bare), var frame = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return [] }
            frame["sessionId"] = sessionId
            return [frame]
        }
    }

    public struct Item: Codable, Sendable, Identifiable {
        public var id: String
        public var sessionId: String
        /// Le poste distant où il doit aller ; rien : ce Mac.
        public var host: String?
        public var text: String
        public var images: [Picture]
        /// Un geste plutôt qu'un message : `text` le dit alors en clair.
        public var act: Act?
        /** L'éclair : part devant la file, en interrompant le tour. */
        public var now: Bool?
        /// Ce que le service a répondu en le refusant : il reste là, sans repartir tout seul.
        public var refused: String?
        var rank = 0

        public init(id: String, sessionId: String, host: String? = nil, text: String, images: [Picture] = [], act: Act? = nil, now: Bool? = nil) {
            (self.id, self.sessionId, self.host, self.text, self.images, self.act) = (id, sessionId, host, text, images, act)
            self.now = now
        }
    }

    public private(set) var items: [Item] = []
    private var count = 0

    public init() {}

    public static func == (a: Outbox, b: Outbox) -> Bool { a.items.map { [$0.id, $0.refused ?? ""] } == b.items.map { [$0.id, $0.refused ?? ""] } }

    public mutating func add(_ item: Item) {
        var item = item
        if let same = item.act?.replaces { items.removeAll { $0.sessionId == item.sessionId && $0.host == item.host && $0.act?.replaces == same } }
        count += 1
        item.rank = count
        items.append(item)
    }

    /// Le prochain à partir vers ce poste.
    public func next(host: String?) -> Item? { items.first { $0.host == host && $0.refused == nil } }

    public func list(_ sessionId: String, host: String?) -> [Item] { items.filter { $0.sessionId == sessionId && $0.host == host } }

    @discardableResult
    public mutating func remove(_ id: String) -> Item? {
        guard let i = items.firstIndex(where: { $0.id == id }) else { return nil }
        return items.remove(at: i)
    }

    /// Remis à sa place s'il avait déjà été accusé : le refus peut arriver après.
    public mutating func refuse(_ item: Item, _ why: String) {
        var item = remove(item.id) ?? item
        item.refused = why
        items.insert(item, at: items.firstIndex { $0.rank > item.rank } ?? items.endIndex)
    }

    public mutating func retry(_ id: String) {
        if let i = items.firstIndex(where: { $0.id == id }) { items[i].refused = nil }
    }
}

/// La file d'attente telle que les gestes pas encore partis la laisseront : ce qu'on vient de faire se voit.
public func queueAfter(_ acts: [Outbox.Act], _ queued: [Queued], paused: Bool) -> (queued: [Queued], paused: Bool) {
    var list = queued
    var paused = paused
    for act in acts {
        let at = list.firstIndex { $0.id == act.queueId }
        switch act.type {
        case "unqueue": list.removeAll { $0.id == act.queueId }
        case "queue_clear": list.removeAll { act.ids?.contains($0.id) == true }
        case "queue_edit":
            guard let at else { continue }
            list[at].text = act.text ?? list[at].text
            list[at].images.removeAll { act.drop?.contains($0) == true }
            list[at].added += act.images ?? []
        case "queue_move", "queue_send_now":
            guard let at else { continue }
            let item = list.remove(at: at)
            list.insert(item, at: max(0, min(act.toIndex ?? 0, list.count)))
        case "queue_pause": paused = act.paused ?? paused
        default: break
        }
    }
    return (list, paused)
}
