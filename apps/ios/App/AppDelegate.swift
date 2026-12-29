// Les alertes : leurs boutons, et les réponses données depuis l'écran verrouillé.
import HudKit
import UIKit
@preconcurrency import UserNotifications

@MainActor
final class AppDelegate: NSObject, UIApplicationDelegate, @preconcurrency UNUserNotificationCenterDelegate {
    let store = Store()

    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        let center = UNUserNotificationCenter.current()
        center.delegate = self
        // Autoriser une commande d'agent demande toujours de déverrouiller l'iPhone.
        let allow = UNNotificationAction(identifier: "HUD_ALLOW", title: "Autoriser", options: [.authenticationRequired])
        let reject = UNNotificationAction(identifier: "HUD_REJECT", title: "Refuser", options: [.authenticationRequired, .destructive])
        let reply = UNTextInputNotificationAction(identifier: "HUD_REPLY", title: "Répondre", options: [.authenticationRequired], textInputButtonTitle: "Envoyer", textInputPlaceholder: "Ta réponse")
        let fixed: Set<UNNotificationCategory> = [
            UNNotificationCategory(identifier: "HUD_PERMISSION", actions: [allow, reject], intentIdentifiers: []),
            UNNotificationCategory(identifier: "HUD_QUESTION", actions: [reply], intentIdentifiers: []),
            UNNotificationCategory(identifier: "HUD_DONE", actions: [reply], intentIdentifiers: []),
        ]
        // Les catégories des questions, posées par l'extension, restent : sinon leurs boutons disparaissent à l'ouverture de l'app.
        Task {
            let questions = await center.notificationCategories().filter { $0.identifier.hasPrefix("HUD_Q_") }
            center.setNotificationCategories(fixed.union(questions))
        }
        #if DEBUG
        // Essais au simulateur : se brancher sur le service de démonstration sans rien saisir.
        let env = ProcessInfo.processInfo.environment
        if env["HUD_FORGET"] != nil { store.disconnect() }
        // Un essai qui se branche repart d'une liste, pas du fil où le précédent s'est arrêté.
        if env["HUD_URL"] != nil { store.forget() }
        // Une clé connue, pour sceller de fausses alertes depuis la machine.
        if let key = env["HUD_ALERT_KEY"].flatMap({ Data(base64Encoded: $0) }) { Vault.write("alertKey", key) }
        if let address = env["HUD_URL"], let token = env["HUD_TOKEN"] {
            Task {
                _ = await store.connect(address: address, token: token)
                if let title = env["HUD_OPEN"] {
                    for _ in 0..<50 where !store.sessions.contains(where: { $0.title == title }) { try? await Task.sleep(for: .milliseconds(100)) }
                    if let s = store.sessions.first(where: { $0.title == title }) { store.open(s.id) }
                }
            }
        }
        #endif
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) {
        store.register(deviceToken: token)
    }

    // Sur le fil principal : UIKit exige que la réponse lui soit rendue là, sinon l'app plante.
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        // Rien à annoncer pour la conversation qu'on a sous les yeux.
        store.openId == notification.request.content.threadIdentifier ? [] : [.banner, .sound]
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        let content = response.notification.request.content
        await handle(action: response.actionIdentifier, text: (response as? UNTextInputNotificationResponse)?.userText,
                     category: content.categoryIdentifier, sealed: content.userInfo["hud"] as? String)
    }

    private func handle(action: String, text: String?, category: String, sealed: String?) async {
        guard let sealed, let alert = try? SealedAlert.open(sealed, key: Vault.alertKey) else {
            // Alerte illisible : le simple toucher ouvre l'app, un geste de réponse doit se dire perdu.
            if action != UNNotificationDefaultActionIdentifier { await lost(title: "HUD", thread: "", why: "alerte illisible, ouvre HUD.") }
            return
        }
        if action == UNNotificationDefaultActionIdentifier {
            store.open(alert.sessionId)
            return
        }
        guard let client = Vault.client else { return await lost(title: alert.title, thread: alert.sessionId, why: "HUD n'est plus connecté.") }
        do {
            switch action {
            case "HUD_ALLOW", "HUD_REJECT":
                if let request = alert.requestId, let option = action == "HUD_ALLOW" ? alert.allow : alert.reject {
                    try await client.permission(alert.sessionId, requestId: request, optionId: option)
                }
            case "HUD_REPLY":
                guard let text, !text.isEmpty else { return }
                if category == "HUD_QUESTION" || category.hasPrefix("HUD_Q_"), let request = alert.requestId {
                    try await client.answer(alert.sessionId, requestId: request, answers: [.init(selected: [], other: text)])
                } else {
                    try await client.prompt(alert.sessionId, text: text)
                }
            default:
                // Un choix touché sur l'alerte d'une question : « HUD_CHOIX_1 ».
                if action.hasPrefix("HUD_CHOICE_"), let i = Int(action.dropFirst("HUD_CHOICE_".count)), let request = alert.requestId, let choices = alert.choices, choices.indices.contains(i) {
                    try await client.answer(alert.sessionId, requestId: request, answers: [.init(selected: [choices[i]])])
                }
            }
        } catch {
            await lost(title: alert.title, thread: alert.sessionId, why: error.localizedDescription)
        }
    }

    /// Un geste perdu doit se voir : sinon on croit l'agent reparti.
    private func lost(title: String, thread: String, why: String) async {
        let failed = UNMutableNotificationContent()
        failed.title = title
        failed.body = "Ta réponse n'est pas partie : \(why)"
        failed.threadIdentifier = thread
        try? await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: UUID().uuidString, content: failed, trigger: nil))
    }
}
