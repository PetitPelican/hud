// Les gestes d'une ligne de la liste. Maintenir la tire pour la déplacer ; ses actions se balaient.
// Un menu au doigt maintenu ne cohabite pas : le doigt qui tirait la ligne tombait sur « Supprimer ».
import HudKit
import SwiftUI

/// Balayer ou maintenir une session : épingler, renommer, ranger, archiver ou supprimer (comme dans l'app Claude).
struct SessionActions: ViewModifier {
    let session: Session
    let rename: () -> Void
    let delete: () -> Void
    @Environment(Store.self) private var store
    @State private var filing = false

    func body(content: Content) -> some View {
        let pinned = session.pinned == true
        content
            .contextMenu {
                Button(pinned ? "Désépingler" : "Épingler", systemImage: pinned ? "pin.slash" : "pin") { store.patch(session.id, "pinned", .flag(!pinned)) }
                Button("Renommer", systemImage: "pencil", action: rename)
                if !store.sections.isEmpty { Button("Section", systemImage: "folder") { filing = true } }
                Divider()
                Button("Archiver", systemImage: "archivebox") { store.patch(session.id, "archived", .flag(true)) }
                Button("Supprimer", systemImage: "trash", role: .destructive, action: delete)
            }
            .swipeActions(edge: .leading) {
                Button(pinned ? "Désépingler" : "Épingler", systemImage: pinned ? "pin.slash" : "pin") { store.patch(session.id, "pinned", .flag(!pinned)) }
                    .tint(Color.amber)
                Button("Renommer", systemImage: "pencil", action: rename).tint(Color.muted)
                if !store.sections.isEmpty { Button("Section", systemImage: "folder") { filing = true }.tint(Color.live) }
            }
            // Rien ne part d'un balayage trop long : on touche le bouton.
            .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                Button("Supprimer", systemImage: "trash", action: delete).tint(Color.bad)
                Button("Archiver", systemImage: "archivebox") { store.patch(session.id, "archived", .flag(true)) }.tint(Color.muted)
            }
            .confirmationDialog("Ranger dans une section", isPresented: $filing, titleVisibility: .visible) {
                Button("Aucune section") { store.patch(session.id, "sectionId", .none) }
                ForEach(store.sections) { section in
                    Button(section.name) { store.patch(session.id, "sectionId", .text(section.id)) }
                }
                Button("Annuler", role: .cancel) {}
            }
    }
}

/// Les actions d'une section faite à la main : au doigt maintenu dans le tiroir, au balayage dans la liste
/// (où l'en-tête se tire pour changer de place).
struct SectionActions: ViewModifier {
    let section: ListSection?
    let held: Bool
    let rename: () -> Void
    let remove: () -> Void
    @Environment(Store.self) private var store

    func body(content: Content) -> some View {
        if let section, held {
            content.contextMenu {
                let shown = store.blocks.compactMap { b in store.sections.first { "section:" + $0.id == b.id } }
                let i = shown.firstIndex { $0.id == section.id } ?? 0
                Button("Renommer", systemImage: "pencil", action: rename)
                Button("Monter", systemImage: "arrow.up") { store.moveSection(section, among: shown, by: -1) }.disabled(i == 0)
                Button("Descendre", systemImage: "arrow.down") { store.moveSection(section, among: shown, by: 1) }.disabled(i >= shown.count - 1)
                Button("Supprimer", systemImage: "trash", role: .destructive, action: remove)
            }
        } else if section != nil {
            content.swipeActions(edge: .trailing, allowsFullSwipe: false) {
                Button("Supprimer", systemImage: "trash", action: remove).tint(Color.bad)
                Button("Renommer", systemImage: "pencil", action: rename).tint(Color.muted)
            }
        } else {
            content
        }
    }
}

/// Un bouton rond posé sur le verre. La taille est dans le bouton : posée autour, seul le tracé de l'icône répondait.
struct RoundButton: View {
    let title: String
    let symbol: String
    var size: CGFloat = 44
    var font: Font?
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: symbol).font(font).fontWeight(.light).frame(width: size, height: size).contentShape(.circle)
        }
        .buttonStyle(.plain)
        .glassEffect(.regular.interactive(), in: .circle)
        .accessibilityLabel(title)
    }
}

extension View {
    /// Sans ce menu vide porté par la liste, iOS ne soulève pas la ligne qu'on maintient (constaté à l'essai).
    func draggableRows() -> some View { contextMenu(forSelectionType: String.self) { _ in } }
}

/// Le renommage et la suppression d'une section, avec leur question.
struct SectionDialogs: ViewModifier {
    let section: ListSection?
    @Binding var renaming: Bool
    @Binding var name: String
    @Binding var removing: Bool
    @Environment(Store.self) private var store

    func body(content: Content) -> some View {
        content
            .alert("Renommer la section", isPresented: $renaming) {
                TextField("Nom", text: $name)
                Button("Enregistrer") {
                    let clean = name.trimmingCharacters(in: .whitespacesAndNewlines)
                    if let section, !clean.isEmpty { store.renameSection(section.id, clean) }
                }
                Button("Annuler", role: .cancel) {}
            }
            .confirmationDialog("Supprimer cette section ?", isPresented: $removing, titleVisibility: .visible) {
                Button("Supprimer", role: .destructive) { if let section { store.removeSection(section.id) } }
                Button("Annuler", role: .cancel) {}
            } message: {
                Text("Ses sessions reviennent dans la liste ; aucune n'est supprimée.")
            }
    }
}
