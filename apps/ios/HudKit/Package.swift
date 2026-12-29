// swift-tools-version: 6.2
// Le cœur de l'app iPhone, sans écran : protocole, fil de conversation, client. S'essaie sur le Mac.
import PackageDescription

let package = Package(
    name: "HudKit",
    platforms: [.iOS(.v26), .macOS(.v26)],
    products: [.library(name: "HudKit", targets: ["HudKit"])],
    targets: [
        .target(name: "HudKit"),
        .testTarget(name: "HudKitTests", dependencies: ["HudKit"]),
    ]
)
