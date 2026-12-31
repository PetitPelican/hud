// Les réglages par défaut des agents. L'état se lit tel quel, et un changement ne porte que la case touchée.
import Foundation

extension HudClient {
    public func defaults() async throws -> JSONValue { try await get("api/reglages/moteurs") }

    /// Change une case ; rend l'état à jour.
    public func changeDefaults(_ patch: Data) async throws -> JSONValue {
        try JSONDecoder().decode(JSONValue.self, from: await data(request("api/reglages/moteurs", method: "PUT", body: patch)))
    }

    /// Le même changement sur plusieurs agents ; rend l'état, ce qui a été écarté et de quoi annuler.
    public func changeSeveral(_ body: Data) async throws -> JSONValue {
        try JSONDecoder().decode(JSONValue.self, from: await data(request("api/reglages/lot", method: "POST", body: body)))
    }

    /// Les conversations qui gardent leur propre modèle ou effort reprennent les réglages.
    public func followDefaults() async throws { try await send("api/reglages/suivre", json: [String: String]()) }
}
