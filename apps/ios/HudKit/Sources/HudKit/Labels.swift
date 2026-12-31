// Les réglages d'une session en français : le pendant de apps/web/src/lib/reglages.ts.
import Foundation

public enum Labels {
    /// « 1 section », « 3 sections » : le nombre et son mot accordé (zéro reste au singulier), comme `pluriel` de l'écran.
    public static func pluriel(_ n: Int, _ un: String, _ plusieurs: String? = nil) -> String {
        "\(n) \(n > 1 ? plusieurs ?? un + "s" : un)"
    }

    static let modes: [String: (name: String, hint: String)] = [
        "default": ("Manual", "Asks before every edit and most commands"),
        "acceptEdits": ("Accept edits", "Edits project files without asking"),
        "accept-edits": ("Accept edits", "Edits project files without asking"),
        "plan": ("Plan", "Explores and proposes a plan before changing anything"),
        "auto": ("Auto", "Handles low-risk actions, blocks the rest, rarely asks"),
        "dontAsk": ("Don't ask", "Denies anything not allowed in advance"),
        "dont-ask": ("Don't ask", "Denies anything not allowed in advance"),
        "bypassPermissions": ("Bypass permissions", "Runs everything without asking, even dangerous actions"),
        "bypass-permissions": ("Bypass permissions", "Runs everything without asking, even dangerous actions"),
    ]

    public static func mode(_ m: Named) -> (name: String, hint: String?) {
        if let k = modes[m.id] { return (k.name, k.hint) }
        return (m.name, m.description)
    }

    public static func dangerous(_ mode: String) -> Bool { mode.hasPrefix("bypass") }

    static let efforts = ["default": "Par défaut", "none": "Aucun", "minimal": "Minimal", "low": "Faible", "medium": "Moyen", "high": "Élevé", "xhigh": "Extra", "max": "Max"]

    public static func isEffort(_ s: Setting) -> Bool {
        let id = s.id.lowercased(), name = s.name.lowercased()
        return id.contains("effort") || id.contains("thought") || name.contains("effort") || name.contains("thinking")
    }

    public static func choice(_ c: Named) -> String { efforts[c.id.lowercased()] ?? c.name }

    /** Les modèles sans la ligne « par défaut », et celui qui est coché. */
    public static func models(_ all: [Named], current: String?) -> (list: [Named], checked: String?) {
        let def = all.first { $0.id == "default" }
        let list = all.filter { $0.id != "default" }
        guard current == "default" else { return (list, current) }
        return (list, list.first { $0.name == def?.description }?.id)
    }

    public static func model(_ all: [Named], current: String?) -> String {
        let m = models(all, current: current)
        return m.list.first { $0.id == m.checked }?.name ?? (current == "default" || current == nil ? "Par défaut" : current!)
    }

    /** Une ligne courte en français sous les modèles connus. */
    public static func hint(_ m: Named) -> String? {
        let n = m.name.lowercased()
        if n.contains("fable") { return "Pour les problèmes les plus durs" }
        if n.contains("opus") { return "Pour les travaux complexes" }
        if n.contains("sonnet") { return "Pour le travail courant" }
        if n.contains("haiku") { return "Pour les réponses rapides" }
        return m.description
    }

    /** Les agents décrivent leurs commandes en anglais : les plus courantes sont dites en français. */
    static let commands = [
        "goal": "Avancer jusqu'à ce que le but soit atteint",
        "compact": "Résumer la conversation pour faire de la place",
        "clear": "Repartir d'une conversation vide",
        "init": "Écrire les consignes du projet",
        "review": "Relire une demande de fusion",
        "code-review": "Relire les changements en cours",
        "security-review": "Chercher les failles des changements",
        "simplify": "Simplifier le code changé",
        "context": "Voir ce qui remplit le contexte",
        "cost": "Voir ce que la session a coûté",
        "usage": "Voir la consommation",
        "loop": "Répéter une demande à intervalle",
        "schedule": "Programmer un agent",
    ]

    public static func commandName(_ c: Command) -> String { "/" + c.name.drop { $0 == "/" } }

    public static func command(_ c: Command) -> String? { commands[String(c.name.drop { $0 == "/" })] ?? c.description }
}
