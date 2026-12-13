import Foundation

/// A client's design tokens for one appearance, as `#rrggbb` strings. Each client
/// fills this from its own palette; `MermaidTheme` owns which token plays which
/// diagram role.
public struct MermaidThemeTokens: Equatable, Hashable, Sendable {
    public var isDark: Bool
    /// The block behind the drawing.
    public var background: String
    /// A raised surface that contrasts lightly with `background` (node fill).
    public var nodeFill: String
    /// The strong border, not the soft one.
    public var border: String
    public var borderSoft: String
    public var ink: String
    public var inkMuted: String
    public var panel: String
    public var panelMuted: String
    public var accent: String
    public var fontFamily: String

    public init(
        isDark: Bool,
        background: String,
        nodeFill: String,
        border: String,
        borderSoft: String,
        ink: String,
        inkMuted: String,
        panel: String,
        panelMuted: String,
        accent: String,
        fontFamily: String = MermaidThemeTokens.systemFontFamily
    ) {
        self.isDark = isDark
        self.background = background
        self.nodeFill = nodeFill
        self.border = border
        self.borderSoft = borderSoft
        self.ink = ink
        self.inkMuted = inkMuted
        self.panel = panel
        self.panelMuted = panelMuted
        self.accent = accent
        self.fontFamily = fontFamily
    }

    public static let systemFontFamily = "-apple-system, BlinkMacSystemFont, 'SF Pro Text', system-ui, sans-serif"
}

/// The Mermaid `base` theme with `themeVariables` filled from tokens — one role
/// mapping for Mac, Companion and (as the written spec) Tauri. Accent appears only
/// in notes; edges are muted ink.
public struct MermaidTheme: Equatable, Hashable, Sendable {
    /// Mermaid `themeVariables`, by name.
    public let variables: [String: String]
    public let background: String
    public let isDark: Bool

    /// Share of the accent mixed into a note's fill. @provenance design — a tint, not a highlight block.
    static let noteAccentShare: Double = 0.12
    /// Share of ink-muted mixed into a cluster's fill. @provenance design — grouped nodes read as
    /// one region without competing with the node fill.
    static let clusterTintShare: Double = 0.06

    public init(tokens: MermaidThemeTokens) {
        background = tokens.background
        isDark = tokens.isDark
        variables = [
            "fontFamily": tokens.fontFamily,
            "fontSize": "\(Int(MermaidLayout.diagramFontSize))px",
            "background": tokens.background,
            "primaryColor": tokens.nodeFill,
            "primaryBorderColor": tokens.border,
            "primaryTextColor": tokens.ink,
            "textColor": tokens.ink,
            "nodeTextColor": tokens.ink,
            "lineColor": tokens.inkMuted,
            "secondaryColor": tokens.panel,
            "tertiaryColor": tokens.panelMuted,
            "clusterBkg": MermaidColor.mix(tokens.background, over: tokens.inkMuted, share: Self.clusterTintShare),
            "clusterBorder": tokens.borderSoft,
            "edgeLabelBackground": tokens.background,
            "noteBkgColor": MermaidColor.mix(tokens.background, over: tokens.accent, share: Self.noteAccentShare),
            "noteBorderColor": tokens.accent,
            "noteTextColor": tokens.ink,
            "actorBkg": tokens.nodeFill,
            "actorBorder": tokens.border,
            "actorTextColor": tokens.ink,
            "signalColor": tokens.inkMuted,
            "signalTextColor": tokens.ink
        ]
    }

    /// `themeVariables` as a JSON object with sorted keys: handed to
    /// `mermaid.initialize` and, being deterministic, the theme half of a cache key.
    public var json: String {
        let data = (try? JSONSerialization.data(withJSONObject: variables, options: [.sortedKeys])) ?? Data("{}".utf8)
        return String(decoding: data, as: UTF8.self)
    }
}

/// `#rrggbb` arithmetic for theme roles that are a token tinted by another.
enum MermaidColor {
    /// `base` with `share` (0...1) of `over` mixed in, opaque. A string that is not
    /// a hex color falls back to `base`.
    static func mix(_ base: String, over: String, share: Double) -> String {
        guard let lhs = rgb(base), let rhs = rgb(over) else { return base }
        let t = min(max(share, 0), 1)
        let channels = zip(lhs, rhs).map { hex2(Int((($0 * (1 - t)) + ($1 * t)).rounded())) }
        return "#" + channels.joined()
    }

    private static func hex2(_ value: Int) -> String {
        let digits = String(min(max(value, 0), 255), radix: 16)
        return digits.count == 1 ? "0" + digits : digits
    }

    static func rgb(_ hex: String) -> [Double]? {
        var digits = hex.trimmingCharacters(in: .whitespaces)
        if digits.hasPrefix("#") { digits.removeFirst() }
        if digits.count == 3 { digits = digits.map { "\($0)\($0)" }.joined() }
        guard digits.count == 6, let value = Int(digits, radix: 16) else { return nil }
        return [Double((value >> 16) & 0xFF), Double((value >> 8) & 0xFF), Double(value & 0xFF)]
    }
}
