import SwiftUI
import UIKit

/// iOS mirror of the Mac app's `MokunTheme` (packages/swift-gui App/MokunFonts.swift)
/// — the same warm-sepia palette (one contract, `contracts/palette.json`), orange accent, and
/// Palatino prose face, so the companion reads as the same product.
enum CompanionTheme {
    /// A role of `contracts/palette.json`: a generated colorset in the `Palette` folder of
    /// `Assets.xcassets` (light, dark, Increase Contrast), picked by the system.
    private static func palette(_ role: String) -> Color {
        Color("Palette/\(role)", bundle: Bundle(for: BundleToken.self))
    }

    private final class BundleToken {}

    // Surfaces
    static let windowBackground = palette("windowBackground")
    static let panelBackground = palette("panelBackground")
    static let panelMuted = palette("panelMuted")
    static let chromeFill = palette("chromeFill")
    static let chromeRaised = palette("chromeRaised")
    static let sidebarBackground = palette("sidebarBackground")

    // Lines
    static let border = palette("border")
    static let borderSoft = palette("borderSoft")

    // Accent + status
    static let accent = palette("accent")
    static let accentFill = palette("accentFill")
    static let accentFillTop = palette("accentFillTop")
    static let accentFillBottom = palette("accentFillBottom")
    /// The accent at the Mac's tint opacity: the backing of an accent glyph, chip or highlight
    /// (`MokunOpacity.tint`), never a separate solid colour.
    static let accentWash = Color(uiColor: UIColor { traits in
        UIColor(accent).resolvedColor(with: traits).withAlphaComponent(CompanionOpacity.tint)
    })
    /// The selected row (the open chat in the drawer): the strong neutral fill of the ground, never an accent tint.
    static let rowSelectedFill = palette("rowSelectedFill")
    static let onAccent = palette("onAccent")
    static let success = palette("success")
    static let danger = palette("danger")
    static let warning = palette("warning")

    // Ink
    static let ink = palette("ink")
    static let inkSecondary = palette("inkSecondary")
    static let inkMuted = palette("inkMuted")
    /// The quiet tier for tool rails and thinking (`contracts/palette.json`).
    static let railInk = palette("railInk")

    /// The categorical tints (`contracts/palette.json` `tints`) a generated mark picks from, e.g. a site's letter tile.
    static let markTints: [Color] = ["Blue", "Indigo", "Purple", "Pink", "Orange", "Green"].map { palette("tint\($0)") }

    // Inline code pill
    static let inlineCodeFill = palette("inlineCodeFill")

    // Shadows
    static let shadowInk = palette("shadowInk")

    /// A palette colour in its light variant whatever the app's appearance: the streamed page keeps
    /// its own colours, so what is drawn over it (the agent cursor) must not follow the theme.
    static func onPage(_ role: Color) -> Color {
        Color(uiColor: UIColor(role).resolvedColor(with: UITraitCollection(userInterfaceStyle: .light)))
    }

    // MARK: - Fonts

    /// The four faces as `CompanionFont` specs; `companionFont(_:)` turns one into a `Font` at the
    /// size the view is rendered with.
    static func prose(_ size: CGFloat, weight: Font.Weight = .regular) -> CompanionFont {
        CompanionFont(face: .prose, size: size, weight: weight)
    }

    static func proseItalic(_ size: CGFloat) -> CompanionFont {
        CompanionFont(face: .proseItalic, size: size, weight: .regular)
    }

    /// System sans set as body text (a Code answer, its user bubble): the chrome face, scaled like `prose`
    /// so it keeps its step to the serif at every Dynamic Type size.
    static func proseSans(_ size: CGFloat, weight: Font.Weight = .regular) -> CompanionFont {
        CompanionFont(face: .proseSans, size: size, weight: weight)
    }

    /// System sans for chrome (labels, buttons, chips).
    static func chrome(_ size: CGFloat, weight: Font.Weight = .regular) -> CompanionFont {
        CompanionFont(face: .chrome, size: size, weight: weight)
    }

    /// Monospaced face for code and tool output; scales like `chrome`.
    static func mono(_ size: CGFloat, weight: Font.Weight = .regular) -> CompanionFont {
        CompanionFont(face: .mono, size: size, weight: weight)
    }
}

/// A face, base size and weight; becomes a `Font` only in `companionFont(_:)` / `font(at:)`, which
/// read the Dynamic Type size the view is rendered with. A baked `Font` would keep the size it
/// was built at when the text size changes while the app is open.
struct CompanionFont: Equatable {
    enum Face: Equatable { case prose, proseItalic, proseSans, chrome, mono }

    let face: Face
    let size: CGFloat
    let weight: Font.Weight
    /// Grows and shrinks with the chat text size the person picked (`chatTextScale`), as the
    /// transcript's rails do; every other role follows Dynamic Type only.
    var followsChatText = false

    /// This role, scaled with the chat text size.
    func followingChatText() -> CompanionFont {
        CompanionFont(face: face, size: size, weight: weight, followsChatText: true)
    }

    /// Largest point size a face grows to, as a multiple of its base size, so accessibility sizes
    /// enlarge transcript text and code without shattering the dense chat layout; chrome has no cap
    /// and reaches the accessibility sizes. @provenance design
    static func growthCap(_ face: Face) -> CGFloat? {
        switch face {
        case .prose, .proseItalic, .proseSans: return 1.55
        case .mono: return 1.7
        case .chrome: return nil
        }
    }

    /// The text style whose Dynamic Type curve scales a role: chrome follows the style whose default
    /// size it is (13 is footnote, 12 caption), so small roles grow by their own, steeper steps; prose
    /// in either face, mono and any size off the ramp follow body.
    static func textStyle(base: CGFloat, face: Face) -> UIFont.TextStyle {
        guard face == .chrome else { return .body }
        switch base {
        case 34: return .largeTitle
        case 22: return .title2
        case 20: return .title3
        case 16: return .callout
        case 15: return .subheadline
        case 13: return .footnote
        case 12: return .caption1
        case 11: return .caption2
        default: return .body
        }
    }

    /// The point size at `typeSize`: the role's own Dynamic Type curve applied to `size`, capped.
    static func points(base: CGFloat, face: Face, at typeSize: DynamicTypeSize) -> CGFloat {
        let traits = UITraitCollection(preferredContentSizeCategory: typeSize.uiCategory)
        let scaled = UIFontMetrics(forTextStyle: textStyle(base: base, face: face))
            .scaledValue(for: base, compatibleWith: traits)
        return growthCap(face).map { scaled.clamped(max: base * $0) } ?? scaled
    }

    func font(at typeSize: DynamicTypeSize, chatTextScale: CGFloat = 1) -> Font {
        Font(uiFont(at: typeSize, chatTextScale: chatTextScale) as CTFont)
    }

    /// One text line at `typeSize`, for insets that centre a single line in a fixed-height control.
    func lineHeight(at typeSize: DynamicTypeSize) -> CGFloat {
        uiFont(at: typeSize).lineHeight
    }

    func uiFont(at typeSize: DynamicTypeSize, chatTextScale: CGFloat = 1) -> UIFont {
        let points = Self.points(base: size, face: face, at: typeSize) * (followsChatText ? chatTextScale : 1)
        let uiWeight = weight.uiWeight
        switch face {
        case .prose:
            return UIFont(name: weight.rank >= Font.Weight.semibold.rank ? "Palatino-Bold" : "Palatino", size: points)
                ?? .systemFont(ofSize: points, weight: uiWeight)
        case .proseItalic:
            return UIFont(name: "Palatino-Italic", size: points) ?? .italicSystemFont(ofSize: points)
        case .chrome, .proseSans:
            return .systemFont(ofSize: points, weight: uiWeight)
        case .mono:
            return .monospacedSystemFont(ofSize: points, weight: uiWeight)
        }
    }
}

private extension DynamicTypeSize {
    var uiCategory: UIContentSizeCategory {
        switch self {
        case .xSmall: return .extraSmall
        case .small: return .small
        case .medium: return .medium
        case .large: return .large
        case .xLarge: return .extraLarge
        case .xxLarge: return .extraExtraLarge
        case .xxxLarge: return .extraExtraExtraLarge
        case .accessibility1: return .accessibilityMedium
        case .accessibility2: return .accessibilityLarge
        case .accessibility3: return .accessibilityExtraLarge
        case .accessibility4: return .accessibilityExtraExtraLarge
        case .accessibility5: return .accessibilityExtraExtraExtraLarge
        @unknown default: return .large
        }
    }
}

private extension CGFloat {
    func clamped(max hi: CGFloat) -> CGFloat { Swift.min(self, hi) }
}

private extension Font.Weight {
    var uiWeight: UIFont.Weight {
        switch self {
        case .ultraLight: return .ultraLight
        case .thin: return .thin
        case .light: return .light
        case .medium: return .medium
        case .semibold: return .semibold
        case .bold: return .bold
        case .heavy: return .heavy
        case .black: return .black
        default: return .regular
        }
    }

    var rank: Int {
        switch self {
        case .ultraLight: return 0
        case .thin: return 1
        case .light: return 2
        case .medium: return 4
        case .semibold: return 5
        case .bold: return 6
        case .heavy: return 7
        case .black: return 8
        default: return 3
        }
    }
}

private struct CompanionFontModifier: ViewModifier {
    let spec: CompanionFont
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.chatTextScale) private var chatTextScale

    func body(content: Content) -> some View {
        content.font(spec.font(at: typeSize, chatTextScale: chatTextScale))
    }
}

extension EnvironmentValues {
    /// The chat text size the person picked against the default body size (1 at 17 pt). The
    /// transcript sets it; roles marked `followsChatText` scale by it.
    @Entry var chatTextScale: CGFloat = 1
}

extension View {
    /// The companion's text styling: re-resolved whenever the Dynamic Type size changes.
    func companionFont(_ spec: CompanionFont) -> some View { modifier(CompanionFontModifier(spec: spec)) }
}
