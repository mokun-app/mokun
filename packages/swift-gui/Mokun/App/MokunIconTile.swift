import AppKit
import SwiftUI

/// Heading tile: accent glyph on a 12 % accent rounded square (inspector
/// single-tab heading, canvas header, empty chat).
struct MokunIconTile: View {
    private let mark: Mark
    var size: CGFloat = 30
    var tint: Color = MokunTheme.accent
    @Environment(\.colorScheme) private var colorScheme

    private enum Mark { case symbol(String), letter(String), image(NSImage) }

    /// A site's icon is drawn for a light page: on a dark surface it gets a light ground, or a dark
    /// icon (GitHub's) would vanish.
    private var fill: Color {
        if case .image = mark, colorScheme == .dark { return MokunTheme.ink.opacity(MokunOpacity.nearSolid) }
        return tint.opacity(MokunOpacity.tint)
    }

    init(systemImage: String, size: CGFloat = 30, tint: Color = MokunTheme.accent) {
        mark = .symbol(systemImage)
        self.size = size
        self.tint = tint
    }

    /// A letter in place of the glyph (a source's domain).
    init(letter: String, size: CGFloat = 30, tint: Color = MokunTheme.accent) {
        mark = .letter(letter)
        self.size = size
        self.tint = tint
    }

    /// A picture in place of the glyph (a source's favicon), drawn at the toolbar icon size.
    init(image: NSImage, size: CGFloat = 30, tint: Color = MokunTheme.accent) {
        mark = .image(image)
        self.size = size
        self.tint = tint
    }

    var body: some View {
        Group {
            switch mark {
            case .symbol(let name):
                MokunSymbolImage(name: name, pointSize: MokunIconSize.control, weight: .semibold)
            case .letter(let letter):
                Text(verbatim: letter).font(MokunType.chrome(MokunType.caption, weight: .semibold))
            case .image(let image):
                Image(nsImage: image)
                    .resizable()
                    .interpolation(.high)
                    .aspectRatio(contentMode: .fit)
                    .frame(width: MokunIconSize.toolbar, height: MokunIconSize.toolbar)
                    .accessibilityHidden(true)
            }
        }
        .foregroundStyle(tint)
        .frame(width: size, height: size)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous)
                .fill(fill)
        )
    }
}
