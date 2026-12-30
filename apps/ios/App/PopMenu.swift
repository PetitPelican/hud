// Les menus des maquettes : une ligne par entrée, la valeur au bout, un sous-menu à la place du menu.
import SwiftUI

/// Le dessin d'une entrée de menu, choisi par son mot : le même sur tous les menus.
enum MenuIcon {
    static let of = [
        "Suivi": "list.bullet.clipboard",
        "Fichiers": "folder",
        "Fichiers modifiés": "plus.forwardslash.minus",
        "Terminal": "terminal",
        "Contexte": "chart.pie",
        "Renommer": "pencil",
        "Archiver": "archivebox",
        "Session": "slider.horizontal.3",
        "Plus": "ellipsis.circle",
        "Réglages de la session": "gearshape",
        "Accès à distance (Claude)": "antenna.radiowaves.left.and.right",
        "Reprendre la file": "play",
        "Mettre la file en pause": "pause",
        "Reprendre la file d'attente": "play",
        "Mettre la file d'attente en pause": "pause",
        "Exporter la conversation": "square.and.arrow.up",
        "Fermer la session": "xmark.circle",
        "Épingler": "pin",
        "Désépingler": "pin.slash",
        "Supprimer": "trash",
        "Monter": "arrow.up",
        "Descendre": "arrow.down",
       
        "Nouvelle section": "folder.badge.plus",
        "Afficher": "eye",
        "Copie isolée": "square.on.square",
        "Importer des sessions": "square.and.arrow.down",
        "Copier la commande": "doc.on.doc",
    ]
}

struct PopItem: Identifiable {
    var title: String
    var value: String?
    /** Au bout de la ligne, en couleur : la taille des modifications. */
    var badge: Text?
    var role: ButtonRole?
    var disabled = false
    var chevron = false
    var children: [PopItem] = []
    var action: () -> Void = {}
    var id: String { title }
}

struct PopMenu<Label: View>: View {
    /** Des groupes, séparés par des sections natives. */
    let items: () -> [[PopItem]]
    var onOpen: () -> Void = {}
    @ViewBuilder let label: Label

    var body: some View {
        Menu {
            let groups = items().filter { !$0.isEmpty }
            ForEach(Array(groups.enumerated()), id: \.offset) { _, group in
                Section {
                    ForEach(group) { item in
                        entry(item)
                    }
                }
            }
        } label: {
            label
        }
        .menuOrder(.fixed)
    }

    @ViewBuilder private func entry(_ item: PopItem) -> some View {
        if !item.children.isEmpty {
            Menu {
                ForEach(item.children) { child in
                    button(child)
                }
            } label: {
                rowLabel(item)
            }
        } else {
            button(item)
        }
    }

    private func button(_ item: PopItem) -> some View {
        Button(role: item.role, action: item.action) {
            rowLabel(item)
        }
        .disabled(item.disabled)
    }

    @ViewBuilder private func rowLabel(_ item: PopItem) -> some View {
        Text(item.title)
        if let value = item.value, !value.isEmpty {
            Text(value)
        } else if let badge = item.badge {
            badge
        }
        if let icon = MenuIcon.of[item.title] {
            Image(systemName: icon)
        }
    }
}
