// GENERATED from contracts/palette.json by scripts/design/generate-palette.mjs — do not edit; run `npm run palette:generate`.

import CoreGraphics

/// The shared alpha scale (Mac `MokunOpacity`).
enum CompanionOpacity {
    static let nearSolid: Double = 0.9
    static let strong: Double = 0.75
    static let dimmed: Double = 0.55
    static let faint: Double = 0.4
    static let tint: Double = 0.12
    static let tintStrong: Double = 0.2
    static let hoverFill: Double = 0.08
    static let subtleFill: Double = 0.05
    static let hitTarget: Double = 0.001
}

/// Drop-shadow levels (`.companionElevation(_:)`); the colour is always `CompanionTheme.shadowInk`.
enum CompanionElevation: CaseIterable {
    case raised
    case float
    case overlay
    case popover
    case modal

    /// One shadow layer; `radius` is the CSS blur (both are a Gaussian of sigma radius / 2).
    struct Layer: Equatable {
        let y: CGFloat
        let radius: CGFloat
        let lightAlpha: Double
        let darkAlpha: Double
    }

    /// The large soft layer.
    var ambient: Layer {
        switch self {
        case .raised: Layer(y: 2, radius: 6, lightAlpha: 0.04, darkAlpha: 0.2)
        case .float: Layer(y: 6, radius: 18, lightAlpha: 0.09, darkAlpha: 0.34)
        case .overlay: Layer(y: 8, radius: 18, lightAlpha: 0.14, darkAlpha: 0.4)
        case .popover: Layer(y: 14, radius: 36, lightAlpha: 0.16, darkAlpha: 0.46)
        case .modal: Layer(y: 20, radius: 48, lightAlpha: 0.22, darkAlpha: 0.4)
        }
    }

    /// The tight layer under the edge, when the level has one.
    var contact: Layer? {
        switch self {
        case .float: Layer(y: 1, radius: 2, lightAlpha: 0.05, darkAlpha: 0.28)
        case .popover: Layer(y: 1, radius: 3, lightAlpha: 0.08, darkAlpha: 0.3)
        case .modal: Layer(y: 2, radius: 6, lightAlpha: 0.08, darkAlpha: 0.3)
        default: nil
        }
    }
}
