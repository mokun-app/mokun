// swift-tools-version: 6.2
import PackageDescription

/// The Companion's on-device voice: sherpa-onnx with ONNX Runtime, iOS builds only.
///
/// The upstream packages also declare macOS archives. SwiftPM unpacks every declared archive, and theirs hold
/// links that lead nowhere, which Xcode 27 refuses — so the two archives the iPhone needs are named here.
/// Both versions move together: sherpa-onnx names the ONNX Runtime it was built against in its `Package.swift`.
let package = Package(
    name: "SpeechLibrary",
    platforms: [.iOS(.v26)],
    products: [
        .library(name: "SpeechLibrary", targets: ["SpeechLibrary"])
    ],
    targets: [
        .binaryTarget(
            name: "SherpaOnnxC",
            url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/xcframework/sherpa-onnx-v2.0.4-ios-static.xcframework.zip",
            checksum: "4a4e58ea56acfb240003cb2fcf15c88117b3afbc75e779ab7fa12c7a005c8979"
        ),
        .binaryTarget(
            name: "onnxruntime",
            url: "https://github.com/csukuangfj/onnxruntime-libs/releases/download/v1.28.2/onnxruntime-ios-static-xcframework-1.28.2.xcframework.zip",
            checksum: "2c2299acbb461d26d4bac4bc85985d40e7c7177ed6072703ae0846d88b0b4599"
        ),
        .target(
            name: "SpeechLibrary",
            dependencies: ["SherpaOnnxC", "onnxruntime"],
            linkerSettings: [.linkedLibrary("c++")]
        )
    ]
)
