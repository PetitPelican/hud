// De bout en bout, contre le service de démonstration (essai.sh le lance et le garnit).
// Chaque écran des maquettes traversé est photographié, pour le comparer.
import UIKit
import XCTest

@MainActor
final class HudUITests: XCTestCase {
    private let app = XCUIApplication()
    /// L'agent du dossier « web » : essai.sh lui donne ce titre, c'est lui qui se lit à l'écran.
    private let web = "Corrige le total du panier"

    override func setUp() async throws { continueAfterFailure = false }

    private func launch(connect: Bool, port: Int = 4477) {
        app.launchEnvironment = ["HUD_NO_ALERTS": "1"]
        if connect {
            app.launchEnvironment["HUD_URL"] = "http://127.0.0.1:\(port)"
            app.launchEnvironment["HUD_TOKEN"] = "demo-jeton-local-0123456789"
        }
        app.launch()
    }

    private func wait(_ element: XCUIElement, _ what: String, _ seconds: TimeInterval = 10, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(element.waitForExistence(timeout: seconds), "absent : \(what)", file: file, line: line)
    }

    private func text(_ label: String) -> XCUIElement { app.staticTexts[label].firstMatch }
    private func button(_ label: String) -> XCUIElement { app.buttons[label].firstMatch }
    private func starting(_ prefix: String) -> XCUIElement { app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", prefix)).firstMatch }

    private func tap(_ label: String, file: StaticString = #filePath, line: UInt = #line) {
        wait(button(label), label, file: file, line: line)
        button(label).tap()
    }

    /// Ouvre un agent par le nom de sa ligne.
    private func open(_ label: String) {
        let row = starting(label)
        // La liste ne pose que les lignes proches de l'écran : une ligne plus bas se cherche en remontant.
        for _ in 0..<4 where !row.waitForExistence(timeout: 3) { app.swipeUp() }
        wait(row, "agent \(label)")
        // Une ligne passée sous la saisie du bas se fait remonter, comme au doigt.
        let foot = bubble("Démarrer une session")
        for _ in 0..<4 where foot.exists && row.frame.maxY > foot.frame.minY { app.swipeUp() }
        row.tap()
    }

    /// Le clavier de l'iPad couvre le bas de la colonne : on le range par sa touche.
    private func ranger() {
        let touche = app.keyboards.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'hide' OR label CONTAINS[c] 'masquer' OR identifier CONTAINS[c] 'dismiss'")).firstMatch
        if touche.exists { touche.tap() }
    }

    private func back() { app.navigationBars.buttons.firstMatch.tap() }

    /// La saisie posée en bas des listes : un champ à plusieurs lignes, champ ou zone de texte selon iOS.
    private func bubble(_ placeholder: String) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "placeholderValue == %@ OR (identifier == 'saisie' AND label == %@)", placeholder, placeholder)).firstMatch
    }

    /// Les réglages passent par le tiroir.
    private func settings() {
        tap("Menu")
        tap("Réglages")
    }

    private var field: XCUIElement {
        app.textViews["saisie"].firstMatch
    }

    /// Au fond : pousser encore ne déplace rien. L'écran avant et après est le même.
    private func auFond(_ nom: String) {
        let vu = app.staticTexts.allElementsBoundByIndex.filter { $0.exists && $0.isHittable }.last
        guard let vu else { return XCTFail("rien à l'écran (\(nom))") }
        let libelle = vu.label, avant = vu.frame.minY
        shot(nom)
        app.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.6)).press(forDuration: 0.02, thenDragTo: app.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.25)))
        sleep(2)
        // Le dernier de ce texte : deux tours peuvent finir sur le même paragraphe.
        let apres = app.staticTexts.matching(NSPredicate(format: "label == %@", libelle)).allElementsBoundByIndex.last?.frame.minY ?? .nan
        XCTAssertEqual(apres, avant, accuracy: 3, "le fil n'était pas tout en bas (\(nom))")
    }

    private func shot(_ name: String) {
        Thread.sleep(forTimeInterval: 0.8) // la fin des animations
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        a.name = name
        a.lifetime = .keepAlways
        add(a)
    }

    /// Ferme un menu ou une feuille en touchant à côté.
    private func away() {
        app.coordinate(withNormalizedOffset: .init(dx: 0.08, dy: 0.5)).tap()
        Thread.sleep(forTimeInterval: 0.6)
    }

    func test1Connexion() {
        app.launchEnvironment = ["HUD_NO_ALERTS": "1", "HUD_FORGET": "1"]
        app.launch()
        wait(button("Se connecter"), "écran de connexion")
        shot("01-connexion")
    }

    func test2Parcours() {
        launch(connect: true)
        wait(text("À suivre"), "les agents qui attendent")
        shot("02-agents")
        XCTAssertTrue(button("Accès à distance").exists, "le bouton Accès à distance ne se voit pas")

        // Le tiroir : tous les agents, puis les réglages ; toucher un agent l'ouvre.
        tap("Menu")
        wait(button("Réglages"), "le pied du tiroir")
        shot("02b-tiroir")
        button("photos").tap()
        wait(field, "le fil ouvert depuis le tiroir")
        XCTAssertFalse(button("Réglages").exists, "le tiroir reste ouvert")
        back()

        settings()
        shot("31-reglages-sujets")
        tap("Apparence")
        wait(app.buttons["logo-inline"], "le choix du logo")
        shot("31-reglages")
        // Choisir l'autre dessin, puis revenir : iOS annonce chaque changement d'icône.
        // Le choix se garde d'un essai à l'autre : on commence par celui qui n'est pas coché.
        let first = app.buttons["logo-inline"].isSelected ? "contour" : "inline"
        for choice in [first, first == "inline" ? "contour" : "inline", "contour"] where !app.buttons["logo-" + choice].isSelected {
            app.buttons["logo-" + choice].tap()
            let ok = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons["OK"]
            let notice = ok.waitForExistence(timeout: 5) ? ok : button("OK")
            wait(notice, "l'annonce du changement d'icône")
            if choice == "inline" { shot("31-reglages-annonce") }
            notice.tap()
            sleep(2) // l'annonce se retire : un toucher trop tôt serait avalé
            XCTAssertTrue(app.buttons["logo-" + choice].isSelected, "le choix \(choice) n'est pas coché")
        }
        back()
        tap("Fermer")

        tap("Rangement")
        shot("03-rangement")
        away()

        onScreen(web).swipeLeft(velocity: .slow)
        wait(button("Archiver"), "les actions de la ligne balayée")
        shot("04-balayage")
        app.swipeDown() // défiler referme la ligne balayée

        tap("Rechercher")
        wait(app.textFields["Rechercher"], "le champ de recherche")
        app.textFields["Rechercher"].typeText("panier")
        Thread.sleep(forTimeInterval: 1)
        shot("06-recherche")
        tap("Fermer")

        // Le fil d'un agent qui travaille, ses menus et ses feuilles.
        open(web)
        wait(button("Arrêter"), "le bouton d'arrêt")
        shot("09-fil")
        tap("Plus d'actions")
        shot("10-fil-menu")
        away()
        tap("Ajouter")
        wait(button("Photos"), "le menu plus")
        shot("11-menu-plus")
        if starting("Modèle").exists {
            starting("Modèle").tap()
            wait(button("Fermer"), "la feuille du modèle")
            shot("13-modele")
            XCTAssertTrue(button("Claude").exists && button("Antigravity").exists, "le choix Claude ou Antigravity manque à la feuille du modèle")
            tap("Fermer")
            tap("Ajouter")
        }
        if starting("Autorisation").exists {
            starting("Autorisation").tap()
            wait(button("Fermer"), "la feuille des autorisations")
            shot("14-mode")
            tap("Fermer")
        } else { away() }
        tap("Consommation")
        wait(button("Fermer"), "la feuille de consommation")
        shot("16-consommation")
        tap("Fermer")
        back()

        // Autoriser d'un toucher.
        open("api")
        wait(button("Autoriser"), "la carte d'autorisation")
        shot("17-autorisation")
        button("Autoriser").tap()
        XCTAssertTrue(button("Autoriser").waitForNonExistence(timeout: 10), "la carte d'autorisation reste")
        back()

        // Une garde : jamais de « toujours ».
        open("depot")
        wait(button("Refuser"), "la carte de la garde")
        XCTAssertFalse(button("Toujours pour cette session").exists, "« toujours » offert sous une garde")
        shot("18-garde")
        button("Refuser").tap()
        XCTAssertTrue(button("Refuser").waitForNonExistence(timeout: 10))
        back()

        // La question se pose sur le bas de l'écran : on la replie, on y revient, on choisit puis on valide.
        open("vitrine")
        wait(button("Vert"), "les choix de la question")
        shot("19-question")
        tap("Replier la question")
        wait(button("Voir"), "la question repliée")
        shot("19b-question-repliee")
        tap("Voir")
        tap("Vert")
        tap("Répondre")
        XCTAssertTrue(button("Vert").waitForNonExistence(timeout: 10), "la question reste")
        back()

        // Le plan se présente de lui-même.
        open("rapports")
        wait(button("Approuver et lancer"), "le plan")
        shot("20-plan")
        button("Approuver et lancer").tap()
        XCTAssertTrue(button("Approuver et lancer").waitForNonExistence(timeout: 10), "le plan reste")
        back()

        // Écrire et lire la réponse.
        open("tests")
        wait(field, "la saisie")
        // Les réglages sous le texte, comme dans l'app Claude.
        XCTAssertTrue(starting("Modèle : ").exists, "le modèle n'est pas sous la saisie")
        XCTAssertTrue(starting("Autorisation : ").exists, "l'autorisation n'est pas sous la saisie")
        // Une image copiée se colle depuis la saisie : c'est ce qui fait proposer la capture au clavier.
        UIPasteboard.general.image = UIGraphicsImageRenderer(size: .init(width: 40, height: 40)).image { c in
            UIColor.orange.setFill()
            c.fill(CGRect(x: 0, y: 0, width: 40, height: 40))
        }
        field.tap()
        sleep(1)
        field.press(forDuration: 1.2)
        let coller = app.menuItems.matching(NSPredicate(format: "label IN {'Paste', 'Coller'}")).firstMatch
        wait(coller, "« Coller » sur une image copiée")
        coller.tap()
        let allow = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons.matching(NSPredicate(format: "label IN {'Allow Paste', 'Autoriser le collage'}")).firstMatch
        if allow.waitForExistence(timeout: 3) { allow.tap() }
        let jointe = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Image jointe'")).firstMatch
        wait(jointe, "l'image collée, jointe")
        shot("03b-saisie")
        jointe.tap()
        // La vignette s'ouvre en grand : on la referme avant d'écrire.
        wait(button("Fermer"), "l'image en grand")
        tap("Fermer")
        field.tap()
        field.typeText("essai depuis le telephone")
        tap("Envoyer")
        // L'image part avec le message : l'agent d'essai répond qu'il l'a reçue, avec le texte.
        wait(app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "image(s) reçue(s)")).firstMatch, "la réponse à l'image")
        wait(app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "essai depuis le telephone")).firstMatch, "la réponse")
        field.typeText("/")
        shot("12-commandes")
        back()

        // Nouvelle session : on écrit en bas de la liste, elle s'ouvre sur son fil.
        XCTAssertFalse(button("Envoyer").exists, "envoi offert sur une saisie vide")
        bubble("Démarrer une session").tap()
        wait(button("Manual"), "les choix de la session, au-dessus de la saisie")
        app.typeText("bonjour toi")
        shot("07-nouvelle-session")
        tap("Envoyer")
        wait(app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "Bonjour, reçu : bonjour toi")).firstMatch, "la réponse à la nouvelle session")
        back()
        XCTAssertFalse(app.keyboards.firstMatch.waitForExistence(timeout: 2), "le clavier rouvert au retour")

        tap("Conversations")
        wait(bubble("Parler à Claude"), "la saisie des conversations")
        shot("25-conversations-vide")
        bubble("Parler à Claude").tap()
        app.typeText("parlons du menu")
        tap("Envoyer")
        wait(app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "Bonjour, reçu : parlons du menu")).firstMatch, "la réponse de la conversation")
        shot("22-conversation")
        back()
        shot("21-conversations")

        tap("Pages")
        // Rangées par agent : un dossier, puis ses pages.
        let folder = app.buttons.containing(NSPredicate(format: "label CONTAINS %@", "1 page")).firstMatch
        wait(folder, "le dossier de l'agent")
        Thread.sleep(forTimeInterval: 1.5)
        shot("23-dossiers")
        folder.tap()
        let card = app.buttons.containing(NSPredicate(format: "label CONTAINS %@", "Compteur")).firstMatch
        wait(card, "la page écrite par l'agent")
        Thread.sleep(forTimeInterval: 1.5)
        shot("23-pages")
        card.tap()
        wait(button("Voir la session"), "la page en plein écran")
        Thread.sleep(forTimeInterval: 1.5)
        shot("24-page")
        tap("Retour")

        // Rouvrir : la connexion est gardée, rien à ressaisir.
        app.terminate()
        launch(connect: false)
        wait(bubble("Démarrer une session"), "connexion perdue à la réouverture")
        XCTAssertFalse(button("Se connecter").exists)
    }

    /// essai.sh coupe puis relance le service pendant que ce test regarde.
    func testLiaisonCoupee() {
        launch(connect: true)
        wait(bubble("Démarrer une session"), "la liste")
        open("photos")
        wait(field, "le fil")
        wait(text("Le Mac ne répond plus"), "la coupure ne se voit pas", 90)
        // Écrit sans réseau : gardé, dit en attente, app fermée comprise.
        bubble("Répondre").tap()
        bubble("Répondre").typeText("écrit sans réseau")
        tap("Envoyer")
        let waiting = text("1 message en attente du réseau")
        wait(waiting, "le message ne se voit pas en attente")
        shot("08-injoignable")
        app.terminate()
        launch(connect: false)
        if !bubble("Répondre").waitForExistence(timeout: 3) {
            wait(bubble("Démarrer une session"), "la liste gardée")
            XCTAssertFalse(bubble("Démarrer une session").isEnabled, "on peut ouvrir une session, Mac injoignable")
            // Deux sessions portent ce nom, et la liste gardée ne les range pas forcément pareil.
            let rows = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "photos"))
            for _ in 0..<4 where !rows.firstMatch.waitForExistence(timeout: 1) { app.swipeUp() }
            for i in 0..<rows.count {
                rows.element(boundBy: i).tap()
                if waiting.waitForExistence(timeout: 5) { break }
                back()
            }
        }
        wait(waiting, "le message n'a pas survécu à la fermeture de l'app")
        // Au retour, il part tout seul.
        XCTAssertTrue(waiting.waitForNonExistence(timeout: 90), "le message n'est pas parti")
        wait(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "écrit sans réseau")).firstMatch, "le message n'est pas arrivé au fil", 20)
        shot("09-parti")
    }

    /// Sans réseau, les gestes sur la conversation se font quand même : dits en attente, puis passés au retour.
    func testSansReseau() throws {
        try XCTSkipUnless(ProcessInfo.processInfo.environment["HUD_BUNDLE"] != nil, "service garni par essai.sh")
        func reseau(_ geste: String) {
            let fait = expectation(description: geste)
            URLSession.shared.dataTask(with: URL(string: "http://127.0.0.1:4479/\(geste)")!) { _, _, _ in fait.fulfill() }.resume()
            wait(for: [fait], timeout: 10)
        }
        func dit(_ s: String) -> XCUIElement { app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", s)).firstMatch }
        reseau("remet")
        launch(connect: true, port: 4478)
        // Les deux fils sont lus avant la coupure : l'app ne garde pas sur disque ce qu'elle n'a jamais ouvert.
        open("vitrine")
        wait(starting("Bleu"), "la question")
        back()
        open("flux")
        wait(button("Arrêter"), "le tour en cours")
        wait(dit("second en file"), "la file")
        reseau("coupe")
        wait(text("Le Mac ne répond plus"), "la coupure ne se voit pas", 60)
        tap("Pause")
        wait(button("Reprendre"), "la pause ne se voit pas")
        app.buttons.matching(identifier: "Retirer ce message").element(boundBy: 1).tap()
        XCTAssertTrue(app.buttons.matching(identifier: "Retirer ce message").element(boundBy: 1).waitForNonExistence(timeout: 5), "le message retiré reste dans la file")
        tap("Arrêter")
        wait(dit("3 en attente du réseau"), "les gestes ne se voient pas en attente")
        shot("g1-attente")
        back()
        open("vitrine")
        starting("Bleu").tap()
        tap("Répondre")
        wait(dit("Ta réponse : Bleu"), "la réponse ne se voit pas en attente")
        shot("g2-reponse")
        reseau("remet")
        XCTAssertTrue(dit("Ta réponse : Bleu").waitForNonExistence(timeout: 60), "la réponse n'est pas partie")
        XCTAssertFalse(starting("Bleu").waitForExistence(timeout: 5), "la question attend toujours")
        shot("g3-repondu")
        back()
        open("flux")
        XCTAssertTrue(button("Arrêter").waitForNonExistence(timeout: 60), "le tour n'a pas été arrêté")
        wait(button("Reprendre"), "la file n'est pas en pause")
        wait(dit("premier en file"), "le message gardé en file")
        XCTAssertFalse(dit("second en file").exists, "le message retiré est revenu")
        XCTAssertFalse(dit("3 en attente du réseau").exists)
        sleep(3)
        shot("g4-arrete")
        // Le fil finit au-dessus de la file : rien de sa fin ne reste caché dessous.
        let mots = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'mot'"))
        let fin = mots.element(boundBy: mots.count - 1)
        XCTAssertLessThanOrEqual(fin.frame.maxY, button("Reprendre").frame.minY, "la fin du fil est cachée sous la file")
    }

    /// Une image et un texte posés sans être envoyés restent là : en quittant le fil, puis en quittant l'app, qui
    /// rouvre sur la conversation.
    func testBrouillon() {
        launch(connect: true)
        wait(text("À suivre"), "les agents")
        tap("Menu")
        button("photos").tap()
        wait(field, "le fil")

        UIPasteboard.general.image = UIGraphicsImageRenderer(size: .init(width: 40, height: 40)).image { c in
            UIColor.systemTeal.setFill()
            c.fill(.init(x: 0, y: 0, width: 40, height: 40))
        }
        tap("Ajouter")
        tap("Coller l'image")
        let board = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        for label in ["Autoriser le collage", "Allow Paste"] where board.buttons[label].waitForExistence(timeout: 2) { board.buttons[label].tap() }
        let chip = app.images["Image jointe, toucher pour la retirer"].firstMatch
        wait(chip, "l'image jointe")
        field.tap()
        field.typeText("à garder")

        back()
        tap("Menu")
        button("photos").tap()
        wait(field, "le fil rouvert")
        wait(chip, "l'image, au retour dans le fil")
        XCTAssertEqual(field.value as? String, "à garder")

        XCUIDevice.shared.press(.home)
        Thread.sleep(forTimeInterval: 2)
        app.terminate()
        launch(connect: false)
        wait(field, "la conversation, à la réouverture de l'app", 15)
        wait(chip, "l'image, à la réouverture")
        XCTAssertEqual(field.value as? String, "à garder")
        shot("brouillon")
        // Rendre le fil vide aux essais suivants.
        chip.tap()
        field.tap()
        field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 8))
        back()
    }

    /// Une ligne remontée au-dessus de la barre du bas : dessous, c'est la barre qui reçoit le doigt.
    private func onScreen(_ row: String) -> XCUIElement {
        let line = starting(row)
        for _ in 0..<6 where line.frame.maxY > app.frame.height - 220 { app.swipeUp(velocity: .slow) }
        return line
    }

    /// Les gestes de la liste : épingler, archiver puis reprendre, changer de rangement.
    /// Clavier ouvert, un petit glissement vers le bas suffit : sur la conversation comme sur la saisie.
    func testClavier() {
        launch(connect: true)
        wait(bubble("Démarrer une session"), "la liste")
        open("tests")
        let keyboard = app.keyboards.firstMatch
        for (place, from) in [("la conversation", app.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.25))), ("la saisie", nil as XCUICoordinate?)] {
            wait(field, "le fil")
            bubble("Répondre").tap()
            wait(keyboard, "le clavier, avant de glisser sur \(place)")
            let start = from ?? bubble("Répondre").coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.5))
            start.press(forDuration: 0.05, thenDragTo: start.withOffset(.init(dx: 0, dy: 80)))
            XCTAssertTrue(keyboard.waitForNonExistence(timeout: 5), "le clavier reste après un glissement sur \(place)")
        }
        shot("10-clavier-ferme")
    }

    /// Une longue saisie, file d'attente au-dessus : les boutons restent visibles, et glisser sur le texte
    /// ne ferme pas le clavier (HUD_UN=testSaisieLongue).
    func testSaisieLongue() throws {
        try XCTSkipUnless(ProcessInfo.processInfo.environment["HUD_BUNDLE"] != nil, "service garni par essai.sh")
        launch(connect: true)
        open("tests")
        func ecrire(_ t: String) {
            bubble("Répondre").tap()
            bubble("Répondre").typeText(t)
            tap("Envoyer")
        }
        ecrire("flot long")
        for n in 1...3 { ecrire("en attente \(n)") }
        bubble("Répondre").tap()
        let saisie = bubble("Répondre")
        saisie.typeText(String(repeating: "une phrase assez longue pour passer à la ligne ", count: 12))
        let keyboard = app.keyboards.firstMatch
        wait(keyboard, "le clavier")
        shot("s1-longue")
        XCTAssertTrue(button("Envoyer").isHittable, "le bouton d'envoi est caché")
        XCTAssertLessThanOrEqual(button("Envoyer").frame.maxY, keyboard.frame.minY + 1, "les boutons passent sous le clavier")
        let haut = app.textViews["saisie"].firstMatch.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.4))
        haut.press(forDuration: 0.05, thenDragTo: haut.withOffset(.init(dx: 0, dy: 90)))
        sleep(2)
        XCTAssertTrue(keyboard.exists, "glisser sur le texte ferme le clavier")
        app.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.2)).press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.32)))
        XCTAssertTrue(keyboard.waitForNonExistence(timeout: 5), "le clavier reste après un glissement sur la conversation")
        shot("s2-fermee")
    }

    /// Les pages : en liste, un dossier à soi, une page qu'on y range en la choisissant.
    func testPages() {
        launch(connect: true)
        wait(bubble("Démarrer une session"), "la liste")
        bubble("Démarrer une session").tap()
        app.typeText("fais une page")
        tap("Envoyer")
        wait(app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "La page est écrite")).firstMatch, "la page écrite")
        back()
        tap("Pages")
        tap("Affichage et tri")
        shot("24-menu")
        tap("Liste")
        sleep(2)
        shot("25-liste")
        tap("Affichage et tri")
        tap("Nouveau dossier")
        app.typeText("A montrer")
        tap("Créer")
        wait(starting("A montrer"), "le dossier neuf", 5)
        tap("Affichage et tri")
        tap("Sélectionner")
        let card = app.buttons.containing(NSPredicate(format: "label CONTAINS %@", "Compteur")).firstMatch
        wait(card, "la page à choisir")
        card.tap()
        shot("26-selection")
        tap("Ranger")
        tap("A montrer")
        let filled = app.buttons.matching(NSPredicate(format: "label CONTAINS %@ AND label CONTAINS %@", "A montrer", "1 page")).firstMatch
        wait(filled, "la page rangée dans le dossier", 5)
        shot("27-range")
        tap("Affichage et tri")
        tap("Grille")
        sleep(2)
        shot("28-grille")
    }

    func testVersion() {
        launch(connect: true)
        wait(bubble("Démarrer une session"), "la liste")
        tap("Menu")
        tap("Réglages")
        wait(text("Comptes"), "les réglages")
        for _ in 0..<3 where !app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "Cette app")).firstMatch.exists { app.swipeUp() }
        wait(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@ AND label CONTAINS %@", "Cette app", "0.")).firstMatch, "la version de l'app")
        wait(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@ AND label CONTAINS %@", "Service du Mac", "0.")).firstMatch, "la version du service")
        shot("12-version")
    }

    /// Le rond de l'accueil ouvre les quotas de chaque compte.
    func testQuotas() {
        launch(connect: true)
        wait(button("Quotas"), "le rond des quotas, en haut à gauche")
        sleep(2)
        shot("11-accueil")
        tap("Quotas")
        wait(button("Fermer"), "la feuille des quotas")
        sleep(4)
        shot("11-quotas")
        tap("Fermer")
    }

    func testGestes() {
        launch(connect: true)
        wait(button("Boutique"), "les groupes par dossier")
        func act(_ row: String, then action: String) {
            wait(starting(row), "agent \(row)")
            let line = onScreen(row)
            if action == "Archiver" { line.swipeLeft(velocity: .slow) } else { line.swipeRight(velocity: .slow) }
            tap(action)
        }
        // Une section se replie et se rouvre.
        button("Boutique").tap()
        XCTAssertTrue(starting("tests").waitForNonExistence(timeout: 5), "la section ne se replie pas")
        button("Boutique").tap()
        act("tests", then: "Épingler")
        wait(text("Épinglés"), "le groupe des épinglés")
        act("tests", then: "Désépingler")
        XCTAssertTrue(text("Épinglés").waitForNonExistence(timeout: 10), "toujours épinglé")

        act("tests", then: "Archiver")
        XCTAssertTrue(starting("tests").waitForNonExistence(timeout: 10), "toujours dans la liste")
        // Au-dessus de la barre du bas : dessous, le doigt change d'onglet.
        onScreen("Archives").tap()
        tap("Reprendre")
        back()
        for _ in 0..<5 where !starting("tests").isHittable { app.swipeDown() }
        wait(starting("tests"), "l'agent repris")

        tap("Rangement")
        starting("Grouper").tap()
        tap("Aucun")
        // « Portfolio » n'est le nom d'aucune session : seul l'en-tête le porte.
        XCTAssertTrue(button("Portfolio").waitForNonExistence(timeout: 10), "toujours rangé par dossier")
        tap("Rangement")
        starting("Grouper").tap()
        tap("Dossier")
        wait(button("Portfolio"), "le rangement par dossier retrouvé")

        // « web » travaille encore : il est en tête. Arrêté et lu, il retourne sous son projet.
        for _ in 0..<4 where !starting(web).isHittable { app.swipeDown() }
        XCTAssertLessThan(starting(web).frame.minY, button("Boutique").frame.minY, "un agent au travail n'est pas en tête")
        open(web)
        tap("Arrêter")
        XCTAssertTrue(button("Arrêter").waitForNonExistence(timeout: 10), "il travaille toujours")
        back()

        // Une ligne se glisse via « Ranger la liste » (l'appui long hors ce mode ouvre le menu d'actions).
        tap("Rangement")
        tap("Ranger la liste")
        let bas = starting("tests"), haut = starting(web)
        for _ in 0..<4 where !bas.isHittable { app.swipeUp() }
        XCTAssertGreaterThan(bas.frame.minY, haut.frame.minY, "tests n'est pas sous web")
        shot("91-avant-glisser")
        let handleBas = app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: app.frame.width - 28, dy: bas.frame.midY))
        let targetHaut = app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: app.frame.width - 28, dy: haut.frame.minY))
        handleBas.press(forDuration: 0.3, thenDragTo: targetHaut, withVelocity: .slow, thenHoldForDuration: 0.3)
        sleep(2)
        shot("92-apres-glisser")
        XCTAssertLessThan(bas.frame.minY, haut.frame.minY, "la ligne glissée n'a pas changé de place")
        // Un projet se tire par sa poignée.
        let premier = button("Boutique"), second = button("Portfolio")
        for _ in 0..<4 where !premier.isHittable { app.swipeDown() }
        let handleProj = app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: app.frame.width - 28, dy: second.frame.midY))
        let targetProj = app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: app.frame.width - 28, dy: premier.frame.minY))
        handleProj.press(forDuration: 0.3, thenDragTo: targetProj, withVelocity: .slow, thenHoldForDuration: 0.3)
        sleep(2)
        shot("92b-projet-glisse")
        XCTAssertLessThan(second.frame.minY, premier.frame.minY, "le projet glissé n'a pas changé de place")
        tap("OK")

        // Un fil remonté : redescendre, et sauter à son message précédent.
        for _ in 0..<4 where !starting("tests").isHittable { app.swipeDown() }
        open("tests")
        sleep(2)
        let enBas = app.buttons["Aller en bas"]
        XCTAssertFalse(enBas.exists, "le bouton « en bas » alors qu'on y est")
        // Trois messages de plus : remonter d'un écran ne ramène pas au tout premier.
        for n in 1...3 {
            bubble("Répondre").tap()
            bubble("Répondre").typeText("encore \(n)\n- un\n- deux\n- trois\n- quatre")
            tap("Envoyer")
            sleep(3)
        }
        // Remonter un peu : assez pour s'éloigner du bas, sans revenir au premier message.
        let haut0 = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.15))
        haut0.press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.55)))
        sleep(2)
        shot("93a-apres-glisse")
        wait(enBas, "de quoi redescendre")
        shot("93-remonte")
        // Tout a été lu sous les yeux : rien à proposer (25/12).
        let avant = app.buttons["Message précédent"]
        XCTAssertFalse(avant.exists, "« Message précédent » alors que tout est lu")
        enBas.tap()
        XCTAssertTrue(enBas.waitForNonExistence(timeout: 10), "le fil n'est pas redescendu")
        // Une réponse arrivée pendant qu'on est ailleurs : là, on propose d'y remonter.
        bubble("Répondre").tap()
        bubble("Répondre").typeText("tirade")
        tap("Envoyer")
        back()
        sleep(12)
        open("tests")
        sleep(3)
        shot("93b-non-lue")
        // Le bouton ne vient qu'en s'éloignant du bas : la demande, soixante lignes plus haut, reste hors champ.
        haut0.press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.55)))
        sleep(2)
        wait(avant, "de quoi remonter à la demande dont la réponse n'est pas lue")
        avant.tap()
        sleep(2)
        shot("94-message-precedent")
        XCTAssertTrue(avant.waitForNonExistence(timeout: 10), "le bouton reste après la lecture")
        enBas.tap()
        XCTAssertTrue(enBas.waitForNonExistence(timeout: 10), "le fil n'est pas redescendu")
    }

    /// Un long fil : un seul toucher ramène tout en bas, et l'y garde pendant que l'agent écrit.
    /// Un agent passe sur Antigravity depuis sa conversation, puis revient depuis l'Atelier.
    /// La question attend : écrire en bas envoie un message, qui passe devant.
    func testEcrireDevantQuestion() {
        launch(connect: true)
        open("vitrine")
        wait(starting("Bleu"), "la question")
        // La carte prend la place de la saisie : on la replie pour écrire.
        tap("Replier la question")
        wait(button("Voir"), "la question repliée")
        shot("devant-question-avant")
        bubble("Répondre").tap()
        bubble("Répondre").typeText("plus urgent que la couleur")
        tap("Envoyer")
        XCTAssertTrue(starting("Bleu").waitForNonExistence(timeout: 15), "la question bloque encore")
        wait(app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", "reçu : plus urgent")).firstMatch, "le message n'est pas arrivé", 20)
        XCTAssertFalse(app.alerts.firstMatch.exists, "le message est refusé")
        shot("devant-question")
    }

    func testBascule() {
        launch(connect: true)
        open("Les brouillons")
        tap("Passer sur Antigravity")
        wait(text("La conversation reste intacte ; son contexte récent est repris au prochain message sur Antigravity."), "ce que la bascule fait")
        shot("bascule-confirmation")
        app.buttons["swap-confirm"].firstMatch.tap()
        wait(button("Passer sur Claude"), "l'agent passé sur Antigravity", 20)
        shot("bascule-faite")
        back()
        tap("Atelier")
        let card = starting("Abonnements")
        wait(card, "la case des abonnements")
        XCTAssertTrue(card.label.contains("1 sur Antigravity"), card.label)
        shot("abonnements-case")
        card.tap()
        let row = starting("Les brouillons, ")
        for _ in 0..<4 where !row.waitForExistence(timeout: 2) { app.swipeUp() }
        wait(row, "la ligne de l'agent")
        row.tap()
        shot("abonnements-coche")
        tap("Sur Claude")
        app.sheets.buttons["Passer sur Claude"].firstMatch.tap()
        wait(text("Coche les agents à basculer."), "la bascule de plusieurs finie", 30)
        XCTAssertFalse(text("Pas basculés").exists)
        back()
        XCTAssertTrue(starting("Abonnements").label.contains("0 sur Antigravity"), starting("Abonnements").label)
    }

    /// La todo de l'agent, la réponse à sa question et ses deux décisions, depuis le Suivi.
    /// Deux abonnements : le compte se lit sous le titre et dans la consommation, et se change de là.
    func testComptes() {
        launch(connect: true)
        wait(bubble("Démarrer une session"), "la liste")
        shot("c1-liste")
        open("tests")
        wait(button("Consommation"), "le fil")
        shot("c2-fil")
        tap("Consommation")
        wait(button("Changer"), "de quoi changer de compte", 15)
        shot("c3-consommation")
        tap("Changer")
        let pro = starting("Pro")
        wait(pro, "l'autre compte au choix")
        shot("c4-choix")
        pro.tap()
        wait(app.staticTexts.containing(NSPredicate(format: "label CONTAINS 'Passera sur' OR label == 'Compte Claude Pro'")).firstMatch, "le changement dit", 20)
        shot("c5-change")
    }

    /// Le travail en parallèle : la pastille, la liste, le détail, puis l'arrêt en deux temps.
    func testParallele() {
        if UIDevice.current.userInterfaceIdiom == .pad { XCUIDevice.shared.orientation = .landscapeLeft }
        launch(connect: true)
        open("Le marché")
        let pill = app.buttons["pastille-parallele"].firstMatch
        wait(pill, "la pastille au-dessus de la saisie", 20)
        shot("p1-pastille")
        pill.tap()
        let row = starting("Travaille, Étudie le marché")
        let any = app.buttons.containing(NSPredicate(format: "label CONTAINS 'Étudie le marché'")).firstMatch
        wait(row.waitForExistence(timeout: 3) ? row : any, "la liste", 15)
        shot("p2-liste")
        (row.exists ? row : any).tap()
        wait(button("Arrêter"), "le détail", 15)
        shot("p3-detail")
        tap("Arrêter")
        wait(button("Confirmer l'arrêt"), "le second temps")
        shot("p4-confirmer")
        tap("Confirmer l'arrêt")
        wait(app.staticTexts.containing(NSPredicate(format: "label BEGINSWITH 'Arrêté par toi'")).firstMatch, "l'arrêt dit", 20)
        shot("p5-arrete")
    }

    /// Un fichier coché, un commit, puis l'envoi au serveur.
    func testCommit() {
        if UIDevice.current.userInterfaceIdiom == .pad { XCUIDevice.shared.orientation = .landscapeLeft }
        launch(connect: true)
        open(web)
        tap("Plus d'actions")
        tap("Fichiers modifiés")
        let box = app.buttons["Prendre panier.js"].firstMatch
        wait(box, "le fichier à cocher", 15)
        shot("g1-modifications")
        box.tap()
        tap("Commit (1)")
        wait(text("Faire un commit"), "la feuille", 10)
        shot("g2-commit")
        tap("Commit de 1 fichier")
        let push = button("Pousser (1)")
        wait(push, "de quoi pousser", 20)
        shot("g3-a-envoyer")
        push.tap()
        wait(button("Pousser 1 commit"), "la feuille d'envoi", 10)
        shot("g4-pousser")
        tap("Pousser 1 commit")
        XCTAssertTrue(push.waitForNonExistence(timeout: 20), "l'envoi n'est pas parti")
        shot("g5-envoye")
    }

    /// Entretien : lire, lancer ; Sauvegarde : cocher un agent.
    func testEntretien() {
        if UIDevice.current.userInterfaceIdiom == .pad { XCUIDevice.shared.orientation = .landscapeLeft }
        launch(connect: true)
        tap("Atelier")
        func tile(_ name: String) {
            let row = starting(name)
            for _ in 0..<5 where !(row.waitForExistence(timeout: 3) && row.isHittable) { app.swipeUp(velocity: .slow) }
            row.tap()
        }
        tile("Entretien")
        wait(button("Tout vérifier"), "le cadran", 20)
        shot("e1-entretien")
        tap("Tout vérifier")
        wait(app.staticTexts.containing(NSPredicate(format: "label BEGINSWITH 'Dernier passage'")).firstMatch, "le passage", 30)
        shot("e2-verifie")
        app.navigationBars.buttons.element(boundBy: 0).tap()
        tile("Sauvegarde")
        let agent = starting("Boutique")
        wait(agent, "les agents", 20)
        shot("e3-sauvegarde")
        agent.tap()
        shot("e4-coche")
    }

    /// Les réglages par défaut : ouvrir un moteur, régler un rôle, voir un agent.
    func testReglages() {
        if UIDevice.current.userInterfaceIdiom == .pad { XCUIDevice.shared.orientation = .landscapeLeft }
        launch(connect: true)
        tap("Atelier")
        let row = starting("Agents et défauts")
        for _ in 0..<5 where !(row.waitForExistence(timeout: 3) && row.isHittable) { app.swipeUp(velocity: .slow) }
        row.tap()
        wait(button("Réglages par défaut"), "les deux onglets", 20)
        shot("r1-agents")
        button("Réglages par défaut").tap()
        if UIDevice.current.userInterfaceIdiom != .pad {
            let claude = starting("Claude")
            wait(claude, "le moteur", 15)
            claude.tap()
        }
        let modele = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Modèle :'")).firstMatch
        wait(modele, "les cases du moteur", 15)
        shot("r2-defauts")
        modele.tap()
        let grand = app.buttons.matching(NSPredicate(format: "label == 'Grand'")).firstMatch
        wait(grand, "les modèles", 10)
        grand.tap()
        wait(app.buttons["Modèle : Grand"].firstMatch, "le modèle retenu", 15)
        shot("r3-regle")
        button("Tes agents").tap()
        let agent = starting("vitrine")
        wait(agent.waitForExistence(timeout: 3) ? agent : app.buttons.containing(NSPredicate(format: "label CONTAINS 'Boutique'")).firstMatch, "un agent", 10)
        (agent.exists ? agent : app.buttons.containing(NSPredicate(format: "label CONTAINS 'Boutique'")).firstMatch).tap()
        wait(text("Comment il travaille"), "sa fiche", 10)
        shot("r4-agent")
        // Plusieurs d'un coup, puis « Annuler ».
        app.navigationBars.buttons.firstMatch.tap()
        wait(button("Changer plusieurs agents"), "le changement groupé", 10)
        button("Changer plusieurs agents").tap()
        button("Tous").tap()
        app.buttons["Modèle pour les agents choisis"].firstMatch.tap()
        let petit = app.buttons.matching(NSPredicate(format: "label == 'Petit'")).firstMatch
        wait(petit, "les modèles du lot", 10)
        petit.tap()
        shot("r5-lot")
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Appliquer à'")).firstMatch.tap()
        wait(button("Annuler"), "le lot appliqué, avec « Annuler »", 20)
        shot("r6-lot-fait")
        button("Annuler").tap()
        XCTAssertTrue(button("Annuler").waitForNonExistence(timeout: 20), "« Annuler » reste après l'annulation")
        // Les mêmes réglages, depuis la conversation.
        app.terminate()
        launch(connect: true)
        open("tests")
        tap("Plus d'actions")
        tap("Session")
        tap("Réglages de l'agent")
        wait(text("Comment il travaille"), "les réglages depuis la conversation", 20)
        shot("r7-depuis-le-fil")
    }

    func testAFaire() {
        launch(connect: true)
        open("vitrine")
        // Repliée : la réponse se donnera au Suivi.
        tap("Replier la question")
        tap("Plus d'actions")
        tap("Suivi")
        aFaire()
        tap("Fermer")
        // L'agent libre, il se vide et se redémarre.
        back()
        open("Les brouillons")
        for (menu, titre, image) in [("Vider la conversation", "Vider la conversation ?", "af6-vider"), ("Redémarrer l'agent", "Redémarrer l'agent ?", "af7-redemarrer")] {
            tap("Plus d'actions")
            tap("Session")
            tap(menu)
            wait(text(titre), titre)
            shot(image)
            app.buttons["decision"].firstMatch.tap()
            XCTAssertTrue(text(titre).waitForNonExistence(timeout: 20), "la décision reste ouverte : \(titre)")
            if button("OK").waitForExistence(timeout: 3) { shot(image + "-dit"); button("OK").tap() }
        }
        shot("af8-apres")
    }

    func testAFaireIpad() {
        XCUIDevice.shared.orientation = .landscapeLeft
        launch(connect: true)
        open("vitrine")
        tap("Replier la question")
        tap("Panneau")
        aFaire()
    }

    private func aFaire() {
        wait(text("L'agent attend · 1"), "la question au Suivi")
        wait(text("À faire"), "la todo au Suivi")
        wait(starting("Refaire la galerie"), "la tâche en cours")
        shot("af1-suivi")
        app.buttons.matching(NSPredicate(format: "label CONTAINS 'Quelle couleur'")).firstMatch.tap()
        wait(starting("Vert"), "les choix de la question")
        starting("Vert").tap()
        shot("af2-question")
        app.buttons.matching(NSPredicate(format: "label == 'Répondre'")).firstMatch.tap()
        XCTAssertTrue(text("L'agent attend · 1").waitForNonExistence(timeout: 15), "la question est restée")
        starting("Tout voir").tap()
        wait(starting("Quatrième tâche"), "la page en entier")
        shot("af3-page")
        // Cocher, puis annuler.
        tap("Marquer comme fait : Première tâche")
        wait(button("Annuler"), "de quoi annuler")
        shot("af4-coche")
        button("Annuler").tap()
        wait(button("Marquer comme fait : Première tâche"), "la tâche revenue", 15)
        // Déplier, puis mettre en premier.
        starting("Troisième tâche").tap()
        shot("af5-depli")
        tap("En premier")
        let trois = starting("Troisième tâche"), une = starting("Première tâche")
        let haut = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in trois.exists && une.exists && trois.frame.minY < une.frame.minY }, object: nil)
        XCTAssertEqual(XCTWaiter.wait(for: [haut], timeout: 15), .completed, "la tâche n'est pas passée en tête")
        // Tirée au doigt, elle redescend.
        trois.press(forDuration: 0.9, thenDragTo: starting("Quatrième tâche"), withVelocity: .slow, thenHoldForDuration: 0.4)
        let bas = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in trois.exists && une.exists && trois.frame.minY > une.frame.minY }, object: nil)
        XCTAssertEqual(XCTWaiter.wait(for: [bas], timeout: 15), .completed, "la tâche tirée n'est pas descendue")
        app.textFields["Ajouter une tâche"].firstMatch.tap()
        app.typeText("Cinquième tâche\n")
        wait(starting("Cinquième tâche"), "la tâche ajoutée", 15)
        shot("af5b-ajout")
        // Sur iPad, la première barre est celle de la liste : on vise celle de la page.
        app.navigationBars["À faire"].buttons.firstMatch.tap()
        wait(starting("Tout voir"), "le Suivi revenu")
    }

    func testDescendre() {
        launch(connect: true)
        open("tests")
        sleep(2)
        let enBas = app.buttons["Aller en bas"]
        func ecrire(_ t: String) {
            bubble("Répondre").tap()
            bubble("Répondre").typeText(t)
            tap("Envoyer")
        }
        func remonter(_ fois: Int) {
            for _ in 0..<fois { app.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.2)).press(forDuration: 0.02, thenDragTo: app.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.7)), withVelocity: .fast, thenHoldForDuration: 0) }
            sleep(2)
        }
        for n in 1...3 {
            ecrire("flot \(n)")
            sleep(12)
            tap("Arrêter")
            sleep(2)
        }
        remonter(8)
        wait(enBas, "de quoi redescendre")
        shot("d1-remonte")
        enBas.tap()
        sleep(2)
        XCTAssertFalse(enBas.exists, "le bouton reste après un toucher")
        auFond("d2-en-bas")
        // Clavier ouvert : la flèche ramène au bas, le fil reste écrit (il devenait vide à l'envoi, 24/12).
        bubble("Répondre").tap()
        sleep(1)
        for _ in 0..<2 { app.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.15)).press(forDuration: 0.02, thenDragTo: app.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.4)), withVelocity: .fast, thenHoldForDuration: 0) }
        sleep(2)
        wait(enBas, "de quoi redescendre, clavier ouvert")
        enBas.tap()
        sleep(2)
        shot("d2b-clavier")
        XCTAssertFalse(enBas.exists, "le bouton reste, clavier ouvert")
        let motVisible = app.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS 'mot' OR value CONTAINS 'mot'"))
            .allElementsBoundByIndex
            .contains { $0.frame.intersects(app.frame) }
        XCTAssertTrue(motVisible, "le fil est vide, clavier ouvert")
        // Pendant que l'agent écrit : un toucher, et le fil le suit.
        ecrire("flot encore")
        sleep(6)
        remonter(2)
        wait(enBas, "de quoi redescendre pendant le tour")
        enBas.tap()
        sleep(6)
        shot("d3-suit")
        XCTAssertFalse(enBas.exists, "le fil ne suit plus la réponse")
        tap("Arrêter")
    }

    /// Le lien d'une page publiée s'ouvre dans HUD, et la page est dans l'onglet Pages.
    func testPublie() {
        // À l'iPad, en portrait, la liste est rangée.
        if UIDevice.current.userInterfaceIdiom == .pad { XCUIDevice.shared.orientation = .landscapeLeft }
        launch(connect: true)
        wait(button("Nouvelle session"), "la liste", 20)
        open("tests")
        sleep(2)
        bubble("Répondre").tap()
        bubble("Répondre").typeText("publie la maquette")
        tap("Envoyer")
        let lien = app.links.matching(NSPredicate(format: "label CONTAINS 'claude.ai/artifact'")).firstMatch
        wait(lien, "le lien touchable")
        shot("p1-lien")
        lien.tap()
        wait(app.navigationBars["Maquette iPad"], "la page ouverte dans HUD", 20)
        wait(button("Ouvrir sur claude.ai"), "le lien vers claude.ai")
        sleep(2)
        shot("p2-page")
        tap("Retour")
        wait(lien, "le fil, au retour")
    }

    /// Un long fil ne montre que sa fin ; le reste revient à la demande.
    func testAnciens() {
        app.launchArguments = ["-HUDFenetre", "3"]
        launch(connect: true)
        open("tests")
        sleep(2)
        for mot in ["un", "deux", "trois"] {
            bubble("Répondre").tap()
            bubble("Répondre").typeText("bonjour \(mot)")
            tap("Envoyer")
            sleep(3)
        }
        XCTAssertFalse(text("bonjour un").exists, "tout le fil est montré")
        // Le premier geste remonte jusqu'au bouton, clavier rangé.
        app.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.2)).press(forDuration: 0.02, thenDragTo: app.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.8)))
        sleep(1)
        // Un échange fait trois lignes, sa réflexion comprise : deux touchers pour revenir au premier.
        tap("Messages précédents")
        wait(text("bonjour deux"), "l'échange d'avant")
        XCTAssertFalse(text("bonjour un").exists, "tout est revenu d'un coup")
        tap("Messages précédents")
        wait(text("bonjour un"), "le premier message revenu")
        shot("a1-anciens")
    }

    /// Ce qu'on envoie ne déplace pas le fil de côté, et reste au-dessus de la saisie (24/12, iPad).
    func testEnvoi() {
        XCUIDevice.shared.orientation = .landscapeLeft
        launch(connect: true)
        wait(button("Nouvelle session"), "la liste")
        open("photos")
        wait(button("Plus d'actions"), "le fil")
        sleep(2)
        let repere = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'La page est écrite'")).firstMatch
        wait(repere, "le dernier texte de l'agent")
        let avant = repere.frame.minX
        shot("e1-avant")
        let saisie = app.textViews["saisie"].firstMatch
        saisie.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        sleep(2)
        saisie.typeText("essai au clavier")
        for n in ["essai au clavier", "second essai"] {
            if n != "essai au clavier" { saisie.typeText(n) }
            tap("Envoyer")
            wait(text(n), "le message parti")
            sleep(4)
            shot("e2-" + n)
            XCTAssertTrue(text(n).isHittable, "le message envoyé n'est pas à l'écran (\(n))")
            let reponse = app.staticTexts.matching(NSPredicate(format: "label == %@", "Bonjour, reçu : " + n)).firstMatch
            wait(reponse, "la réponse")
            XCTAssertLessThanOrEqual(reponse.frame.maxY, saisie.frame.minY, "la réponse passe sous la saisie (\(n))")
            XCTAssertEqual(repere.frame.minX, avant, accuracy: 3, "le fil a glissé de côté (\(n))")
            XCTAssertLessThanOrEqual(text(n).frame.maxY, saisie.frame.minY, "le message envoyé passe sous la saisie (\(n))")
        }
    }

    /// La consommation s'ouvre remplie, même pendant qu'un agent écrit dans un long fil (24/12).
    func testConso() {
        XCUIDevice.shared.orientation = .landscapeLeft
        launch(connect: true)
        wait(button("Nouvelle session"), "la liste")
        open("tests")
        wait(button("Plus d'actions"), "le fil")
        let saisie = app.textViews["saisie"].firstMatch
        saisie.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        sleep(2)
        saisie.typeText("flot conso")
        tap("Envoyer")
        sleep(5)
        // Le rond dit la limite la plus remplie : la semaine (25 %) et non les 5 heures (14 %).
        XCTAssertEqual(button("Consommation").value as? String, "25 %", "le rond ne dit pas la limite la plus remplie")
        tap("Consommation")
        wait(text("Cette conversation"), "le contenu de la consommation", 2)
        shot("f1-conso")
        tap("Arrêter")
    }

    /// Un dossier monté au-dessus d'une section faite à la main y reste, même l'app relancée (24/12).
    /// essai.sh ajoute pour cet essai une session rangée dans la section « Boulot ».
    func testDossier() {
        launch(connect: true)
        wait(button("Boulot"), "la section")
        let section = button("Boulot"), dossier = button("Portfolio")
        button("Boutique").tap()
        dossier.tap()
        sleep(1)
        XCTAssertGreaterThan(dossier.frame.minY, section.frame.minY, "le dossier n'est pas sous la section au départ")
        shot("g1-avant")
        dossier.press(forDuration: 0.8, thenDragTo: section, withVelocity: .slow, thenHoldForDuration: 0.4)
        sleep(4)
        shot("g2-monte")
        XCTAssertLessThan(dossier.frame.minY, section.frame.minY, "le dossier est redescendu")
        app.terminate()
        launch(connect: true)
        wait(dossier, "le dossier après relance")
        sleep(2)
        XCTAssertLessThan(dossier.frame.minY, section.frame.minY, "la place est perdue à la relance")
        shot("g3-relance")
    }

    /// Le texte d'un agent se sélectionne comme partout sur iOS, et sa citation se copie d'un toucher (HUD_UN=testSelection).
    func testSelection() throws {
        try XCTSkipUnless(ProcessInfo.processInfo.environment["HUD_BUNDLE"] != nil, "service garni par essai.sh")
        launch(connect: true)
        open("notes")
        let reponse = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@ OR value CONTAINS %@", "Bonjour, reçu", "Bonjour, reçu")).firstMatch
        wait(reponse, "la réponse")
        reponse.press(forDuration: 1.2)
        let menu = { (noms: [String]) in self.app.descendants(matching: .any).matching(NSPredicate(format: "label IN %@", noms)).firstMatch }
        wait(menu(["Copy", "Copier"]), "le menu de sélection du système")
        shot("s1-selection")
        // Le reste du menu est derrière sa flèche.
        for _ in 1...3 where !menu(["Copier le message"]).waitForExistence(timeout: 1) { menu(["Forward", "Suivant", "Show More Items"]).tap() }
        shot("s2-menu")
        menu(["Copier le message"]).tap()
        bubble("Répondre").tap()
        bubble("Répondre").press(forDuration: 1.2)
        wait(menu(["Paste", "Coller"]), "coller")
        menu(["Paste", "Coller"]).tap()
        sleep(1)
        let tout = bubble("Répondre").value as? String ?? ""
        XCTAssertTrue(tout.contains("Bonjour, reçu") && tout.contains("Puis dis-moi"), "le message entier, pas un morceau : \(tout)")
        XCTAssertFalse(tout.contains("> «"), "sans les marques de mise en forme : \(tout)")
        shot("s3-colle")
        // La citation seule, d'un toucher.
        app.terminate()
        launch(connect: true)
        open("notes")
        tap("Copier la citation")
        wait(button("Copié"), "la citation copiée")
        shot("s4-citation")
    }

    /// La file d'attente ne prend que la hauteur de ses messages (HUD_UN=testFile).
    func testFile() throws {
        try XCTSkipUnless(ProcessInfo.processInfo.environment["HUD_BUNDLE"] != nil, "service garni par essai.sh")
        launch(connect: true)
        open(web) // il travaille sans fin : ce qu'on lui écrit attend
        wait(button("Arrêter"), "l'agent au travail")
        bubble("Répondre").tap()
        bubble("Répondre").typeText("et ensuite ?")
        tap("Envoyer")
        let file = app.descendants(matching: .any)["File d'attente des messages"].firstMatch
        wait(file, "la file")
        shot("97-file")
        XCTAssertLessThan(file.frame.height, 130, "un seul message ne prend pas la moitié de l'écran")
        // Un toucher sur le message l'ouvre en pleine page, pour le lire : sans clavier, et la file ne bouge pas.
        if !button("et ensuite ?").waitForExistence(timeout: 2) { starting("File d'attente").tap() } // clavier ouvert : repliée
        wait(button("et ensuite ?"), "le message dans la file")
        XCTAssertLessThan(file.frame.height, 130, "dépliée non plus")
        tap("et ensuite ?")
        wait(app.textViews["Message en attente"].firstMatch, "la page du message")
        sleep(1)
        XCTAssertFalse(app.keyboards.firstMatch.exists, "on lit : pas de clavier")
        shot("97b-lecture")
        tap("Fermer")
        wait(file, "retour à la file")
        // En pause, l'agent arrêté reste en tête de liste et le dit.
        tap("Pause")
        tap("Arrêter")
        back()
        marque("En pause", "98-en-pause")
        // Un tour qui plante : « Erreur », pas un travail simplement fini.
        open(web)
        tap("Tout vider")
        tap("Vider")
        bubble("Répondre").tap()
        bubble("Répondre").typeText("plante")
        tap("Envoyer")
        sleep(3)
        back()
        marque("Erreur", "99-erreur")
    }

    /// Les images d'un message en file : on en ajoute en le corrigeant, on les voit en miniature, on les retire (HUD_UN=testFileImages).
    func testFileImages() throws {
        try XCTSkipUnless(ProcessInfo.processInfo.environment["HUD_BUNDLE"] != nil, "service garni par essai.sh")
        launch(connect: true)
        open(web) // il travaille sans fin : ce qu'on lui écrit attend
        wait(button("Arrêter"), "l'agent au travail")
        bubble("Répondre").tap()
        bubble("Répondre").typeText("regarde cette capture")
        tap("Envoyer")
        let vignette = app.buttons.matching(NSPredicate(format: "label == %@", "Image jointe, toucher pour l'agrandir"))
        for n in 1...2 {
            UIPasteboard.general.image = UIGraphicsImageRenderer(size: .init(width: 40, height: 40)).image { c in
                (n == 1 ? UIColor.systemOrange : UIColor.systemTeal).setFill()
                c.fill(.init(x: 0, y: 0, width: 40, height: 40))
            }
            // Le clavier ouvert, la file est repliée sur son titre : un toucher la déplie.
            if !button("Modifier ce message").waitForExistence(timeout: 2) { starting("File d'attente").tap() }
            tap("Modifier ce message")
            tap("Ajouter une image")
            tap("Coller l'image")
            let permettre = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons.matching(NSPredicate(format: "label IN {'Allow Paste', 'Autoriser le collage', 'Autoriser'}")).firstMatch
            if permettre.waitForExistence(timeout: 2) { permettre.tap() }
            wait(button("Retirer l'image"), "l'image ajoutée à la correction")
            shot("f\(n)-correction")
            tap("Enregistrer")
            wait(vignette.element(boundBy: n - 1), "la miniature \(n) dans la file")
        }
        shot("f3-file")
        // Un message long : lu en pleine page, et la saisie reste visible quand la file est là.
        tap("Modifier ce message")
        let champ = app.textViews["Message en attente"].firstMatch
        wait(champ, "la page du message")
        XCTAssertGreaterThan(champ.frame.width, app.frame.width - 60, "le texte se lit sur toute la largeur")
        champ.typeText(String(repeating: " et encore une phrase assez longue pour remplir la page", count: 6))
        shot("f3b-page")
        tap("Enregistrer")
        wait(starting("File d'attente"), "retour à la file")
        sleep(1)
        let panneau = app.descendants(matching: .any)["File d'attente des messages"].firstMatch
        XCTAssertLessThan(panneau.frame.height, 300, "un long message ne remplit pas l'écran")
        shot("f3c-long")
        bubble("Répondre").tap()
        bubble("Répondre").typeText("je continue à écrire pendant que la file attend, sur plusieurs lignes pour voir")
        sleep(1)
        XCTAssertLessThan(panneau.frame.height, 60, "clavier ouvert, la file se réduit à son titre")
        XCTAssertLessThan(bubble("Répondre").frame.maxY, app.keyboards.firstMatch.frame.minY, "la saisie reste au-dessus du clavier")
        shot("f3d-clavier")
        starting("File d'attente").tap() // le clavier se range, la file se déplie
        wait(button("Modifier ce message"), "la file rouverte")
        XCTAssertFalse(app.keyboards.firstMatch.exists, "le clavier est rangé")
        vignette.firstMatch.tap()
        wait(text("1 / 2"), "les images en grand")
        app.terminate()
        launch(connect: true)
        open(web)
        wait(vignette.element(boundBy: 1), "les deux images, redites par le service")
        tap("Modifier ce message")
        button("Retirer l'image").tap()
        tap("Enregistrer")
        sleep(2)
        XCTAssertEqual(vignette.count, 1, "l'image retirée reste dans la file")
        shot("f4-une")
        tap("Tout vider")
        tap("Vider")
    }

    /// Deux agents de terminal (essai.sh les pose pour ce seul essai) : l'un a un programme en fond, l'autre lance
    /// une commande. Les deux sont à suivre, et la tâche se lit dans le fil.
    func testTaches() throws {
        try XCTSkipUnless(ProcessInfo.processInfo.environment["HUD_BUNDLE"] != nil, "service garni par essai.sh")
        launch(connect: true)
        let fond = starting("captures")
        wait(fond, "l'agent au programme en fond")
        XCTAssertTrue((fond.value as? String ?? "").contains("Tâche de fond"), "\(String(describing: fond.value))")
        wait(starting("essais"), "l'agent qui lance une commande")
        shot("100-a-suivre-fond")
        open("captures")
        let ligne = starting("1 tâche de fond")
        wait(ligne, "la ligne de la tâche")
        shot("101-fil-tache")
        ligne.tap()
        wait(text("Capture les écrans retouchés"), "le détail")
        shot("102-taches")
        tap("Fermer")
        back()
        open("essais")
        wait(text("Lance une commande…"), "ce qu'il fait")
        shot("103-commande")
    }

    /// La ligne de « web » dit ce mot ; lue, elle peut être repartie dans son dossier, plus bas.
    private func marque(_ mot: String, _ photo: String) {
        let ligne = starting(web)
        wait(ligne, "la ligne web")
        let dit = expectation(for: NSPredicate(format: "value CONTAINS %@", mot), evaluatedWith: ligne)
        wait(for: [dit], timeout: 10)
        // Sous la saisie du bas, la ligne « touche » encore : on la remonte franchement avant la photo.
        let pied = bubble("Démarrer une session")
        for _ in 0..<4 where ligne.frame.maxY > pied.frame.minY { app.swipeUp() }
        shot(photo)
    }

    /// Plusieurs photos d'un même message se rassemblent (HUD_UN=testImages).
    func testImages() throws {
        try XCTSkipUnless(ProcessInfo.processInfo.environment["HUD_BUNDLE"] != nil, "service garni par essai.sh")
        launch(connect: true)
        let ligne = starting("blog, Les brouillons")
        for _ in 0..<6 where !ligne.isHittable { app.swipeUp() }
        ligne.tap()
        wait(button("Image 1 sur 6"), "la mosaïque")
        shot("95-mosaique")
        XCTAssertFalse(button("Image 5 sur 6").exists, "plus de quatre vignettes")
        button("Image 4 sur 6").tap()
        wait(text("4 / 6"), "les images en grand")
        shot("96-image")
    }

    /// Un fil s'ouvre en bas, et s'y retrouve quand on revient, images comprises (HUD_UN=testOuverture).
    func testOuverture() throws {
        try XCTSkipUnless(ProcessInfo.processInfo.environment["HUD_BUNDLE"] != nil, "service garni par essai.sh")
        launch(connect: true)
        for passage in ["o1-ouvert", "o2-revenu", "o3-relance"] {
            open("blog, Les brouillons")
            sleep(4)
            auFond(passage)
            back()
            if passage == "o2-revenu" { app.terminate(); launch(connect: true) }
        }
    }

    /// Chaque réglage, chaque page de l'atelier et chaque panneau de session s'ouvre et dit ce qu'il lit.
    /// L'iPad : les trois colonnes, le panneau, les réglages en deux colonnes, puis le portrait et le clavier.
    func testIpad() {
        XCUIDevice.shared.orientation = .landscapeLeft
        launch(connect: true)
        var muets: [String] = []
        func look(_ name: String) {
            Thread.sleep(forTimeInterval: 1.5)
            shot(name)
            if button("Réessayer").exists { muets.append(name) }
        }
        wait(button("Nouvelle session"), "la liste")
        look("80-liste")
        // « web » travaille encore : arrêté et lu, il retourne sous son projet.
        open(web)
        tap("Arrêter")
        XCTAssertTrue(button("Arrêter").waitForNonExistence(timeout: 10), "il travaille toujours")
        let bas = starting("tests"), haut = starting(web)
        for _ in 0..<4 where !bas.isHittable { app.swipeUp() }
        bas.press(forDuration: 0.8, thenDragTo: haut, withVelocity: .slow, thenHoldForDuration: 0.4)
        sleep(2)
        look("80b-rangement")
        XCTAssertLessThan(bas.frame.minY, haut.frame.minY, "la ligne glissée n'a pas changé de place à l'iPad")
        open(web)
        wait(button("Plus d'actions"), "le fil")
        look("81-fil")
        tap("Consommation")
        wait(button("Compacter la session"), "le contexte dans la consommation")
        look("81b-consommation")
        // Une fenêtre accrochée au rond : un toucher à côté la referme.
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.1, dy: 0.75)).tap()
        XCTAssertTrue(button("Compacter la session").waitForNonExistence(timeout: 10), "la consommation reste ouverte")

        // La liste se pousse au doigt, puis se tire du bord gauche.
        func pull(_ from: CGFloat, _ to: CGFloat) {
            let origin = app.coordinate(withNormalizedOffset: .zero)
            origin.withOffset(CGVector(dx: from, dy: 500)).press(forDuration: 0.05, thenDragTo: origin.withOffset(CGVector(dx: to, dy: 500)))
        }
        pull(320, 40)
        XCTAssertTrue(button("Réglages").waitForNonExistence(timeout: 10), "la liste poussée reste")
        pull(3, 320)
        wait(button("Réglages"), "la liste tirée du bord")

        tap("Panneau")
        wait(button("Fermer le panneau"), "le panneau")
        tap("Agrandir le panneau")
        XCTAssertTrue(button("Réglages").waitForNonExistence(timeout: 10), "panneau agrandi, la liste reste")
        look("82b-agrandi")
        tap("Réduire le panneau")
        wait(button("Réglages"), "la liste revenue")
        // Le panneau se repousse vers la droite.
        pull(app.frame.width - 400, app.frame.width - 60)
        XCTAssertTrue(button("Fermer le panneau").waitForNonExistence(timeout: 10), "le panneau repoussé reste")
        tap("Panneau")
        wait(button("Fermer le panneau"), "le panneau rouvert")
        look("82-suivi")
        tap("Fichiers")
        let fichier = app.buttons.matching(NSPredicate(format: "label CONTAINS 'panier.js'")).firstMatch
        wait(fichier, "le fichier dans l'arbre")
        look("83-fichiers")
        fichier.tap()
        look("84-fichier-ouvert")
        app.buttons["BackButton"].firstMatch.tap()
        tap("Fichiers modifiés")
        wait(starting("panier.js"), "la différence")
        look("85-diff")
        tap("Terminal")
        look("86-terminal")
        tap("Fermer le panneau")
        open("api")
        wait(starting("Autoriser"), "la demande")
        look("87-autorisation")
        // Avec un clavier : ⌘↵ autorise, et « Entrée » envoie.
        // La toute première touche envoyée par l'essai se perd (clavier simulé pas encore branché).
        app.typeKey(XCUIKeyboardKey.escape, modifierFlags: [])
        sleep(1)
        app.typeKey("\n", modifierFlags: .command)
        XCTAssertTrue(starting("Autoriser").waitForNonExistence(timeout: 10), "⌘↵ n'a pas autorisé")
        open("photos")
        wait(button("Plus d'actions"), "le fil")
        sleep(2)
        // Toucher au point : `tap()` sur le champ ne lui donne pas le curseur dans cet essai.
        let saisie = app.textViews["saisie"].firstMatch
        saisie.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        sleep(2)
        saisie.typeText("essai au clavier")
        app.typeKey("\n", modifierFlags: [])
        wait(text("essai au clavier"), "le message parti avec Entrée")
        look("87b-clavier")
        // La saisie garde le curseur : le clavier couvre le bas de la liste, on le range avant d'y toucher.
        ranger()
        // Le fil : un tableau, un fichier cité, une page écrite, une commande, un long message replié.
        open("tests")
        wait(text("Tasse en grès"), "le tableau")
        XCTAssertTrue(button("Afficher tout").exists, "le long message n'est pas replié")
        look("87c-fil-riche")
        tap("Copier")
        starting("recap.html").tap()
        wait(app.navigationBars["recap.html"], "la page écrite, ouverte à droite")
        look("87d-page")
        let cite = app.links["prix.js"].firstMatch.exists ? app.links["prix.js"].firstMatch : app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Les prix viennent'")).firstMatch
        if cite.elementType == .link { cite.tap() } else { cite.coordinate(withNormalizedOffset: .init(dx: 0, dy: 0.5)).withOffset(.init(dx: 175, dy: 0)).tap() }
        wait(app.navigationBars["prix.js"], "le fichier cité, ouvert à droite")
        look("87e-fichier-cite")
        tap("Écrire dans le terminal")
        sleep(3)
        look("87f-terminal")
        tap("Fermer le panneau")
        // « @ » propose les fichiers du projet.
        let libre = app.textViews["saisie"].firstMatch
        libre.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        sleep(1)
        libre.typeText("regarde @")
        let propose = starting("prix.js")
        wait(propose, "le fichier proposé après « @ »")
        propose.tap()
        sleep(1)
        XCTAssertEqual(libre.value as? String, "regarde @prix.js ")
        ranger()
        XCTAssertTrue(starting("blog, Les brouillons").exists, "deux lignes du même nom ne se départagent pas")
        open("vitrine")
        look("88-question")
        tap("Écarter")
        XCTAssertTrue(button("Écarter").waitForNonExistence(timeout: 10), "la question n'est pas écartée")
        // Deux questions : le compte se lit, et rien ne part avant la dernière.
        bubble("Répondre").tap()
        bubble("Répondre").typeText("question plusieurs")
        tap("Envoyer")
        wait(text("1 sur 2"), "le compte des questions")
        look("88b-deux-questions")
        tap("SQLite")
        tap("Suivant")
        wait(text("2 sur 2"), "la deuxième question")
        tap("Notifications")
        look("88c-choix-multiple")
        tap("Répondre")
        XCTAssertTrue(button("Répondre").waitForNonExistence(timeout: 10), "les réponses ne sont pas parties")
        tap("Conversations")
        look("89-conversations")
        tap("Pages")
        look("90-pages")
        tap("Atelier")
        look("91-atelier")
        for (i, sujet) in ["Gardes et scripts", "Parc et régime", "Agents et mémoire", "Comparatif des modèles"].enumerated() {
            tap(sujet)
            look("92-atelier-\(i)")
        }
        tap("Créer un agent")
        look("93-creer")
        tap("Annuler")
        tap("Code")
        tap("Réglages")
        look("94-reglages")
        tap("Comptes")
        wait(starting("Connexion des agents"), "les comptes")
        sleep(4)
        look("94-comptes")
        let actif = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Utilisé par tes agents'")).firstMatch
        wait(actif, "le compte utilisé")
        actif.tap()
        sleep(4)
        look("94-consommation")
        for (i, sujet) in ["Apparence", "Raccourcis", "Dépôts Git", "Accès distant", "Profils et contexte"].enumerated() {
            tap(sujet)
            look("94-reglages-\(i)")
        }
        tap("Fermer")
        tap("Nouvelle session")
        look("95-nouvelle")
        tap("Fermer")
        app.typeKey("k", modifierFlags: .command)
        wait(button("Fermer"), "la recherche au clavier")
        look("96-recherche")
        tap("Fermer")
        XCUIDevice.shared.orientation = .portrait
        look("97-portrait")
        tap("Liste")
        look("98-portrait-liste")
        open("api")
        tap("Panneau")
        look("99-portrait-panneau")
        XCUIDevice.shared.orientation = .landscapeLeft
        XCTAssertEqual(muets, [], "écrans qui n'ont rien pu lire")
    }

    func testEcrans() {
        launch(connect: true)
        wait(bubble("Démarrer une session"), "la liste")
        var muets: [String] = []
        func look(_ name: String, scroll: Bool = false) {
            Thread.sleep(forTimeInterval: 1.5)
            shot(name)
            if button("Réessayer").exists { muets.append(name) }
            guard scroll else { return }
            app.swipeUp()
            shot(name + "-bas")
        }

        settings()
        look("50-reglages")
        // Les autres réglages vivent dans l'Atelier, parcouru juste après.
        let sujets = ["Comptes", "Accès distant", "Apparence", "Système et notifications"]
        for (i, sujet) in sujets.enumerated() {
            if !button(sujet).isHittable { app.swipeUp() }
            tap(sujet)
            look("\(51 + i)-reglage", scroll: true)
            back()
        }
        tap("Fermer")

        tap("Atelier")
        look("60-atelier")
        for (i, page) in ["Moteurs, modèles et effort", "Agents et mémoire", "Alléger le contexte", "Profils et contexte", "Consignes", "Gardes", "Savoir-faire et outils", "Agents et défauts", "Services branchés et extensions", "Comparatif des modèles", "Gestes répétés", "Consommation de tokens", "Dépôts Git", "Importer et ranger", "Mises à jour"].enumerated() {
            let tile = starting(page)
            wait(tile, page)
            for _ in 0..<6 where tile.frame.maxY > app.frame.maxY - 110 { app.swipeUp() }
            tile.tap()
            look("\(61 + i)-atelier", scroll: true)
            back()
        }
        tap("Créer un agent")
        look("64-creer", scroll: true)
        tap("Annuler")

        tap("Agents")
        open(web)
        wait(button("Plus d'actions"), "le fil")
        for (i, entree) in ["Suivi", "Fichiers", "Fichiers modifiés", "Terminal"].enumerated() {
            tap("Plus d'actions")
            wait(starting(entree), "entrée \(entree)")
            XCTAssertFalse(button("Contexte").exists, "le contexte est dans le rond, pas dans le menu")
            starting(entree).tap()
            wait(button("Fermer"), "le panneau \(entree)")
            look("\(70 + i)-panneau", scroll: i == 0)
            if entree == "Fichiers" {
                let fichier = app.buttons.matching(NSPredicate(format: "label CONTAINS 'panier.js'")).firstMatch
                wait(fichier, "le fichier dans l'arbre")
                fichier.tap()
                look("78-fichier-ouvert")
                back()
            }
            if entree == "Fichiers modifiés" { wait(starting("panier.js"), "la différence") }
            tap("Fermer")
        }
        for (i, entree) in ["Réglages de la session", "Exporter la conversation"].enumerated() {
            tap("Plus d'actions")
            tap("Session")
            tap(entree)
            wait(button("Fermer"), "le panneau \(entree)")
            look("\(76 + i)-panneau")
            tap("Fermer")
        }
        tap("Consommation")
        wait(button("Compacter la session"), "le contexte dans la consommation")
        look("79-consommation")
        tap("Fermer")
        tap("Ajouter")
        tap("Plus")
        tap("Fichier du projet")
        look("80-fichier-du-projet")
        XCTAssertTrue(muets.isEmpty, "écrans qui n'ont pas pu lire : \(muets)")
    }

    /// Partager un lien depuis Safari vers un agent.
    func testPartage() throws {
        launch(connect: true)
        wait(bubble("Démarrer une session"), "la liste")
        sleep(3) // la liste gardée paraît avant la connexion : on lui laisse le temps de se faire
        app.terminate()

        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        XCUIDevice.shared.system.open(try XCTUnwrap(URL(string: "http://127.0.0.1:4477/")))
        XCTAssertTrue(safari.wait(for: .runningForeground, timeout: 30), "Safari ne s'ouvre pas")
        sleep(3)
        let share = safari.buttons["Share"].firstMatch
        if !share.waitForExistence(timeout: 3) {
            let more = safari.buttons.matching(NSPredicate(format: "identifier CONTAINS[c] 'more' OR label == 'More'")).firstMatch
            wait(more, "le menu de Safari")
            // Safari neuf montre d'abord une bulle d'aide qui avale le premier toucher.
            let tip = safari.buttons["xmark.circle.fill"]
            if tip.exists { tip.tap() }
            more.tap()
        }
        wait(share, "le bouton Partager")
        share.tap()
        let hud = safari.cells.matching(NSPredicate(format: "label == 'HUD'")).firstMatch
        XCTAssertTrue(hud.waitForExistence(timeout: 15), "HUD n'est pas proposé au partage")
        hud.tap()
        // La feuille est un programme à part : ses éléments ne sont pas ceux de Safari.
        let sheet = XCUIApplication(bundleIdentifier: try XCTUnwrap(ProcessInfo.processInfo.environment["HUD_BUNDLE"]) + ".share")
        let message = sheet.descendants(matching: .any).matching(NSPredicate(format: "placeholderValue == 'Ajouter un message'")).firstMatch
        XCTAssertTrue(message.waitForExistence(timeout: 20), "la feuille d'envoi ne s'ouvre pas")
        let line = sheet.buttons["tests"].firstMatch
        XCTAssertTrue(line.waitForExistence(timeout: 20), "les agents ne se chargent pas")
        line.tap()
        message.tap()
        message.typeText("lien partage")
        shot("30-partager")
        sheet.buttons["Envoyer"].firstMatch.tap()
        XCTAssertTrue(message.waitForNonExistence(timeout: 20), "l'envoi ne se termine pas")
    }

    /// Les alertes, app fermée. essai.sh pousse l'alerte quand le test pose sa marque.
    func testAlertes() throws {
        let env = ProcessInfo.processInfo.environment
        let marks = try XCTUnwrap(env["HUD_MARKS"])
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        app.launchEnvironment = ["HUD_URL": "http://127.0.0.1:4477", "HUD_TOKEN": "demo-jeton-local-0123456789", "HUD_ALERT_KEY": try XCTUnwrap(env["HUD_ALERT_KEY"])]
        app.launch()
        let grant = springboard.buttons["Allow"]
        if grant.waitForExistence(timeout: 5) { grant.tap() }
        wait(bubble("Démarrer une session"), "la liste")

        // Sans action nommée : une alerte dont le seul geste est d'écrire ouvre directement son champ.
        func alert(_ mark: String, action: String?) {
            app.terminate()
            FileManager.default.createFile(atPath: marks + "/" + mark, contents: nil)
            let banner = springboard.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Un agent'")).firstMatch
            XCTAssertTrue(banner.waitForExistence(timeout: 30), "l'alerte n'arrive pas")
            shot(mark)
            banner.press(forDuration: 1.5)
            guard let action else { return shot(mark + "-boutons") }
            let choice = springboard.buttons[action]
            XCTAssertTrue(choice.waitForExistence(timeout: 10), "bouton absent : \(action)")
            shot(mark + "-boutons")
            choice.tap()
        }

        alert("28-alerte-autorisation", action: "Autoriser")
        sleep(3)
        // Le simulateur ne passe pas par l'extension des alertes : la question s'y répond par écrit,
        // les boutons de ses choix ne se voient que sur un iPhone.
        func write(_ message: String) {
            let reply = springboard.textViews.firstMatch.exists ? springboard.textViews.firstMatch : springboard.textFields.firstMatch
            XCTAssertTrue(reply.waitForExistence(timeout: 10), "pas de champ de réponse")
            reply.typeText(message)
            springboard.buttons["Envoyer"].tap()
        }
        alert("29-alerte-question", action: nil)
        write("bleu nuit")
        sleep(3)
        alert("fini", action: nil)
        write("reponse depuis l'alerte")
        sleep(5)
    }

    /// Vérifie les nouvelles feuilles du bas compactes (Designer, 26/12).
    func testFeuillesCompactes() {
        launch(connect: true)
        open("tests")
        wait(button("Plus d'actions"), "le fil")

        // 1. Autorisation
        starting("Autorisation").tap()
        wait(button("Fermer"), "feuille Autorisation")
        shot("compact-autorisation")
        tap("Fermer")

        // 2. Modèle
        starting("Modèle").tap()
        wait(button("Fermer"), "feuille Modèle")
        XCTAssertTrue(button("Claude").exists && button("Antigravity").exists, "sélecteur Claude/Antigravity absent")
        shot("compact-modele")
        tap("Fermer")

        // 3. Consommation
        tap("Consommation")
        wait(button("Fermer"), "feuille Consommation")
        shot("compact-consommation")
        tap("Fermer")

        // 4. Bascule
        tap("Passer sur Antigravity")
        wait(button("Fermer"), "feuille Bascule")
        shot("compact-bascule")
        tap("Fermer")

        // 5. Insérer
        tap("Ajouter")
        wait(button("Fichier du projet"), "menu +")
        tap("Fichier du projet")
        wait(button("Fermer"), "feuille Insérer")
        shot("compact-inserer")
        tap("Fermer")
    }

    /// Mesure mécanique de la fluidité (saccades / hitches) sur le défilement d'un fil.
    func testFluiditeDefilement() {
        launch(connect: true)
        open("tests")
        wait(button("Plus d'actions"), "le fil")

        let champ = bubble("Répondre")
        champ.tap()
        champ.typeText("flot 1")
        tap("Envoyer")
        sleep(6)
        if button("Arrêter").exists { tap("Arrêter") }
        sleep(1)

        let haut = app.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.25))
        let bas = app.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.75))
        let options = XCTMeasureOptions()
        options.iterationCount = 3

        measure(metrics: [XCTOSSignpostMetric.scrollingAndDecelerationMetric, XCTClockMetric()], options: options) {
            haut.press(forDuration: 0.02, thenDragTo: bas, withVelocity: .fast, thenHoldForDuration: 0)
            bas.press(forDuration: 0.02, thenDragTo: haut, withVelocity: .fast, thenHoldForDuration: 0)
        }
    }

    /// Mesure mécanique de la fluidité sur l'ouverture et le repli natif du clavier au début du défilement.
    func testFluiditeClavier() {
        launch(connect: true)
        open("tests")
        wait(button("Plus d'actions"), "le fil")

        let champ = bubble("Répondre")
        let clavier = app.keyboards.firstMatch
        let milieuHaut = app.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.22))
        let milieuBas = app.coordinate(withNormalizedOffset: .init(dx: 0.5, dy: 0.48))
        let options = XCTMeasureOptions()
        options.iterationCount = 3

        measure(metrics: [XCTOSSignpostMetric.scrollingAndDecelerationMetric, XCTClockMetric()], options: options) {
            champ.tap()
            XCTAssertTrue(clavier.waitForExistence(timeout: 5), "le clavier ne s'ouvre pas")
            milieuHaut.press(forDuration: 0.02, thenDragTo: milieuBas, withVelocity: .default, thenHoldForDuration: 0)
            let ferme = NSPredicate(format: "exists == false")
            let attente = XCTNSPredicateExpectation(predicate: ferme, object: clavier)
            XCTAssertEqual(XCTWaiter.wait(for: [attente], timeout: 2), .completed, "le clavier ne se replie pas au défilement")
        }
    }
}
