import SwiftUI
import MokunGUIKit

/// The header line of a folding group as it changes in place: live line to live line, live line to the
/// settled title, title to title. One shimmer lies over the whole line and fades out when it settles.
struct RailSlideLine: View {
    let text: String
    let isLive: Bool
    let font: Font
    let shimmers: Bool
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.layoutDirection) private var layoutDirection

    var body: some View {
        line(color: isLive ? MokunTheme.railInk : MokunTheme.inkSecondary)
            .overlay {
                if shimmers, scenePhase == .active {
                    // A second copy of the line is the band's mask: both receive the same change at the
                    // same moment, so the shimmer covers the letters as they slide and never restarts.
                    ActivityShimmerBand(reversed: layoutDirection == .rightToLeft)
                        .mask(alignment: .leading) { line(color: MokunTheme.railInk) }
                        .transition(.opacity)
                }
            }
            .animation(MokunMotion.standard, value: shimmers)
    }

    private func line(color: Color) -> some View {
        SlideMorphText(text, kind: isLive) { piece in
            if isLive {
                Text(piece).font(font).foregroundStyle(color)
            } else {
                Text(piece).font(font).monospacedDigit().foregroundStyle(color)
            }
        }
    }
}

/// The header glyph; a change of glyph slides, an unchanged one stays.
struct RailHeaderGlyph: View {
    enum Face: Equatable {
        case progressDot
        case symbol(String)
    }

    let face: Face

    var body: some View {
        SlideSwap(face) { face in
            switch face {
            case .progressDot:
                MokunPulseDot(tint: MokunTheme.todoProgress, size: TurnActivityMetrics.iconSize * 0.6, style: .breathing)
            case .symbol(let name):
                MokunSymbolImage(name: name, pointSize: TurnActivityMetrics.iconSize - 1, weight: .medium)
                    .foregroundStyle(MokunTheme.railInk)
            }
        }
        .frame(width: TurnActivityMetrics.iconSize, height: TurnActivityMetrics.iconSize)
    }
}

/// The header title, whatever it shows: a change inside a plain line morphs its words (`RailSlideLine`);
/// a line that turns into a title with a failed part, or a failed title that changes, slides whole, so
/// the red part keeps its colour.
struct RailHeaderTitle: View {
    enum Line: Equatable {
        case plain(text: String, isLive: Bool, shimmers: Bool)
        case failed([TurnGroup.HeaderPart])

        /// Plain lines share one key, so they change in place; each failed title is its own.
        var key: [TurnGroup.HeaderPart]? {
            if case .failed(let parts) = self { return parts }
            return nil
        }
    }

    let line: Line
    let fontSize: Double

    var body: some View {
        SlideSwap(line, key: \.key) { line in
            switch line {
            case .plain(let text, let isLive, let shimmers):
                RailSlideLine(
                    text: text, isLive: isLive, font: MokunType.chatUi(fontSize, weight: .medium), shimmers: shimmers
                )
            case .failed(let parts):
                ExploreCollapseSummaryText(parts: parts, fontSize: fontSize, style: .title)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
