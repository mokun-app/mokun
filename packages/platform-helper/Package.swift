// swift-tools-version: 6.0
// mokun-platform — the one macOS platform services helper (Chat-Cowork-Folder-Parity D6).
// Built by scripts/bundle-native-tools.sh into Resources/tools/bin; the runtime
// calls it only through tools/document/platform-services.ts.
import PackageDescription

let package = Package(
  name: "mokun-platform",
  platforms: [.macOS("26.0")],
  targets: [
    .executableTarget(
      name: "mokun-platform",
      path: "Sources/mokun-platform",
      swiftSettings: [.swiftLanguageMode(.v6)]
    ),
    .testTarget(
      name: "mokun-platformTests",
      dependencies: ["mokun-platform"],
      path: "Tests/mokun-platformTests",
      swiftSettings: [.swiftLanguageMode(.v6)]
    )
  ]
)
