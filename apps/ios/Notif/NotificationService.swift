// Ouvre l'alerte scellée avant qu'elle ne s'affiche : Apple n'en a vu que « un agent ».
import HudKit
@preconcurrency import UserNotifications

final class NotificationService: UNNotificationServiceExtension {
    override func didReceive(_ request: UNNotificationRequest, withContentHandler handler: @escaping (UNNotificationContent) -> Void) {
        let content = request.content.mutableCopy() as! UNMutableNotificationContent
        guard let sealed = content.userInfo["hud"] as? String, let alert = try? SealedAlert.open(sealed, key: Vault.alertKey) else { return handler(content) }
        content.title = alert.title
        content.body = alert.body
        guard let id = alert.requestId, let choices = alert.choices, !choices.isEmpty else { return handler(content) }
        // Les réponses proposées deviennent les boutons : une catégorie pour cette question-là.
        let category = "HUD_Q_" + id
        let buttons: [UNNotificationAction] = choices.enumerated().map { UNNotificationAction(identifier: "HUD_CHOICE_\($0.offset)", title: $0.element, options: [.authenticationRequired]) }
        let actions = buttons + [UNTextInputNotificationAction(identifier: "HUD_REPLY", title: "Autre réponse…", options: [.authenticationRequired], textInputButtonTitle: "Envoyer", textInputPlaceholder: "Ta réponse")]
        content.categoryIdentifier = category
        let done = Handover(content: content, handler: handler)
        let center = UNUserNotificationCenter.current()
        center.getNotificationCategories { known in
            // Les anciennes questions ne s'accumulent pas.
            let kept = known.filter { !$0.identifier.hasPrefix("HUD_Q_") || $0.identifier == category }
            center.setNotificationCategories(kept.union([UNNotificationCategory(identifier: category, actions: actions, intentIdentifiers: [])]))
            done.deliver()
        }
    }
}

private struct Handover: @unchecked Sendable {
    let content: UNNotificationContent
    let handler: (UNNotificationContent) -> Void
    func deliver() { handler(content) }
}
