import HudKit
import SwiftUI

struct ChatsView: View {
    @Environment(Store.self) private var store
    var body: some View {
        @Bindable var store = store
        NavigationStack(path: $store.chatPath) {
            let chats = Listing.conversations(store.sessions)
            List { Group {
                ForEach(chats) { s in
                    ChatLine(session: s).bare()
                }
                }.unruled()
            }
            .listStyle(.plain)
            .overlay {
                if chats.isEmpty {
                    EmptyScreen(phrase: "De quoi veux-tu parler ?")
                }
            }
            .ground()
            .navigationTitle("Conversations")
            .homeBar("chat")
            .drawerButton()
            .navigationDestination(for: String.self) { ThreadView(id: $0) }
        }
    }
}

struct ChatLine: View {
    let session: Session
    @Environment(Store.self) private var store
    @Environment(PadState.self) private var pad: PadState?
    @State private var renaming = false
    @State private var title = ""
    @State private var deleting = false

    var body: some View {
        Button { store.chatPath = [session.id] } label: {
            HStack(spacing: 14) {
                AgentLogo(provider: session.provider, size: 15).frame(width: 22).accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 3) {
                    Text(session.title).fontWeight(pad == nil ? .medium : .regular).lineLimit(1)
                    if pad == nil, let said = Listing.said(session) {
                        Text(said).font(.footnote).foregroundStyle(Color.muted).lineLimit(1)
                    }
                }
                Spacer(minLength: 0)
                if session.waits { Text("Question").font(.subheadline).foregroundStyle(Color.accentText) }
                else if session.working { Spinner() }
                else { Text(Date.short(session.updatedAt)).font(.subheadline).foregroundStyle(Color.muted) }
            }
            .frame(minHeight: pad == nil ? 48 : nil)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .contextMenu {
            Button("Renommer", systemImage: "pencil") {
                title = session.title
                renaming = true
            }
            Button("Archiver", systemImage: "archivebox") { store.patch(session.id, "archived", .flag(true)) }
            Button("Supprimer", systemImage: "trash", role: .destructive) { deleting = true }
        }
        .modifier(SessionDialogs(id: session.id, renaming: $renaming, title: $title, deleting: $deleting))
    }
}
