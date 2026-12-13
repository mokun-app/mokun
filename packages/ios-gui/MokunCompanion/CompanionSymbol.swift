import SwiftUI

/// Symbols SF Symbols has no counterpart for: the Phosphor glyphs the Mac draws from its bundled
/// font, shipped here as template vector assets of just those two shapes.
enum CompanionSymbol {
    static let incognito = "mokun-ghost"
    static let robot = "mokun-robot"

    static func isAsset(_ name: String) -> Bool { name.hasPrefix("mokun-") }
}

/// One symbol by name: a bundled glyph above, otherwise the SF Symbol, sized like text at `size`.
struct CompanionSymbolImage: View {
    let name: String
    let size: CGFloat
    var weight: Font.Weight = .medium
    /// Phosphor glyphs fill their em box; the Mac enlarges them to sit level with SF Symbols.
    @ScaledMetric private var assetSide: CGFloat

    init(name: String, size: CGFloat, weight: Font.Weight = .medium) {
        self.name = name
        self.size = size
        self.weight = weight
        _assetSide = ScaledMetric(wrappedValue: size * Self.assetScale, relativeTo: .body)
    }

    /// Matches the Mac's `PhosphorGlyph` optical scale.
    private static let assetScale: CGFloat = 1.2

    var body: some View {
        if CompanionSymbol.isAsset(name) {
            Image(name)
                .renderingMode(.template)
                .resizable()
                .scaledToFit()
                .frame(width: assetSide, height: assetSide)
        } else {
            Image(systemName: name)
                .companionFont(CompanionTheme.chrome(size, weight: weight))
        }
    }
}
