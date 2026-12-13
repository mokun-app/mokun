// swift-tools-version: 6.2
import PackageDescription

/// Shared pure presentation and wire helpers for Mac (`swift-gui`) and Companion (`ios-gui`).
/// Runtime `agent/presentation/` remains the authority for live collapse labels;
/// this kit must mirror that plane — never invent glyph-primary tool labels.
let package = Package(
    name: "MokunGUIKit",
    defaultLocalization: "en",
    platforms: [
        .macOS(.v26),
        .iOS(.v26)
    ],
    products: [
        .library(name: "MokunGUIKit", targets: ["MokunGUIKit"])
    ],
    targets: [
        .target(
            name: "MokunGUIKit",
            resources: [.process("Localizable.xcstrings")]
        ),
        .testTarget(
            name: "MokunGUIKitTests",
            dependencies: ["MokunGUIKit"]
        )
    ]
)
