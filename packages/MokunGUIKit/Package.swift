// swift-tools-version: 6.2
import PackageDescription

/// Shared native client core for Mac (`swift-gui`) and Companion (`ios-gui`): wire types, pure
/// presentation helpers, and a small named set of transport, state and file pieces (design preview
/// loading, artifact link reports, e-mail draft state, shared-file handover, UI language choice and
/// header, slide timing), listed in `packages/runtime/src/swift-kit-purity.inventory.test.ts`.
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
