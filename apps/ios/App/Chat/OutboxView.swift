import HudKit
import SwiftUI

/// Ce qui est écrit et pas encore reçu par HUD : posé sur la saisie, avec la file, jusqu'au retour du réseau.
struct OutboxView: View {
    let items: [Outbox.Item]
    @Environment(Store.self) private var store

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Label(items.contains { $0.act != nil } ? "\(items.count) en attente du réseau" : items.count == 1 ? "1 message en attente du réseau" : "\(items.count) messages en attente du réseau", systemImage: "clock")
                .font(.footnote.weight(.semibold)).foregroundStyle(Color.muted)
                .padding(.horizontal, 14).padding(.vertical, 10)
            ForEach(items) { item in
                Color.line.frame(height: 1)
                HStack(spacing: 10) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(item.text.isEmpty ? "\(item.images.count) image\(item.images.count > 1 ? "s" : "")" : item.text).font(.subheadline).lineLimit(2)
                        if let why = item.refused { Text("Refusé : \(why)").font(.footnote).foregroundStyle(Color.accentText) }
                        else if !item.text.isEmpty, !item.images.isEmpty { Text("\(item.images.count) image\(item.images.count > 1 ? "s" : "")").font(.footnote).foregroundStyle(Color.muted) }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    if item.refused != nil { Button("Renvoyer") { store.retry(item.id) }.font(.footnote.weight(.semibold)) }
                    Button("Retirer", systemImage: "xmark") { store.drop(item.id) }
                        .labelStyle(.iconOnly).foregroundStyle(Color.muted).frame(width: 32, height: 32)
                }
                .padding(.leading, 14).padding(.trailing, 6).padding(.vertical, 6)
            }
        }
        .background(Color.raised, in: .rect(cornerRadius: 16))
        .overlay(RoundedRectangle(cornerRadius: 16).strokeBorder(Color.line))
        .accessibilityElement(children: .contain)
    }
}
