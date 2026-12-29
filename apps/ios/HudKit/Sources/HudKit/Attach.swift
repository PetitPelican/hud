// Ce qu'on joint à un message : des images (réduites), et des fichiers texte recopiés dedans.
// Le service ne prend que des images ; un fichier de secrets n'est jamais recopié.
import Foundation
#if canImport(UIKit)
import UIKit
#endif

public enum Attach {
    public static func isSecret(_ name: String) -> Bool {
        let n = name.lowercased()
        if n == ".env.example" { return false }
        return n == ".env" || n.hasPrefix(".env.") || n.hasPrefix("id_rsa") || n.hasPrefix("id_ed25519") || n.hasPrefix("id_ecdsa")
            || n == "credentials.json" || n.hasPrefix("secret.") || n.hasPrefix("secrets.")
            || [".pem", ".key", ".p8", ".p12", ".pfx", ".jks"].contains { n.hasSuffix($0) }
    }

    public static func text(name: String, data: Data) throws -> String {
        if isSecret(name) { throw HudError("« \(name) » ressemble à un fichier de secrets et n'a pas été joint.") }
        if data.count > 200_000 { throw HudError("« \(name) » dépasse 200 Ko.") }
        guard !data.contains(0), let s = String(data: data, encoding: .utf8) else { throw HudError("« \(name) » : seuls les images et les fichiers texte se joignent.") }
        return "Fichier joint « \(name) » :\n```\n\(s)\n```"
    }

    #if canImport(UIKit)
    public static func picture(_ data: Data) throws -> Picture {
        guard let image = UIImage(data: data) else { throw HudError("Image illisible.") }
        let scale = min(1, 2000 / max(image.size.width, image.size.height))
        let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let jpeg = UIGraphicsImageRenderer(size: size, format: format).jpegData(withCompressionQuality: 0.8) { _ in image.draw(in: CGRect(origin: .zero, size: size)) }
        return Picture(mimeType: "image/jpeg", data: jpeg.base64EncodedString())
    }
    #endif
}
