import SwiftUI

struct ActivityShimmeringText: View {
    let text: String
    let font: Font
    var active: Bool
    var baseColor: Color = MokunTheme.railInk
    /// When true, fill available width and truncate — for long collapse headers.
    /// Otherwise the text is as wide as its glyphs (so the shimmer band tracks them) but never wider than offered.
    var truncates: Bool = false
    @Environment(\.layoutDirection) private var layoutDirection
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var shouldAnimate: Bool { active && scenePhase == .active && !reduceMotion }

    var body: some View {
        Group {
            if shouldAnimate {
                shimmeringText
            } else {
                baseText(color: baseColor)
            }
        }
        .accessibilityLabel(text)
    }

    private func baseText(color: Color) -> some View {
        Text(text)
            .font(font)
            .foregroundStyle(color)
            .lineLimit(1)
            .truncationMode(.tail)
            .modifier(ActivityShimmerWidth(truncates: truncates))
    }

    /// Cursor-style: glyphs stay put; a lighter band sweeps across letterforms.
    /// Never mask the narrow band itself — that scales the word into the band and
    /// looks like a second colored copy sliding from the left.
    private var shimmeringText: some View {
        // Soft white wash over the base gray → reads as a lighter tint of the
        // same text (not darker ink, not blown-out paper white).
        baseText(color: baseColor)
            .overlay {
                ActivityShimmerBand(reversed: layoutDirection == .rightToLeft)
                    .mask {
                    Text(text)
                        .font(font)
                        .lineLimit(1)
                        .truncationMode(.tail)
                        .modifier(ActivityShimmerWidth(truncates: truncates))
                }
            }
            .allowsHitTesting(false)
    }
}

/// The lighter band both shimmering lines sweep over their letterforms.
struct ActivityShimmerBand: View {
    var reversed: Bool

    var body: some View {
        MokunShimmerSweep(
            stops: [
                .init(color: .clear, location: 0),
                .init(color: Color.white.opacity(MokunOpacity.tint), location: 0.38),
                .init(color: Color.white.opacity(MokunOpacity.faint), location: 0.5),
                .init(color: Color.white.opacity(MokunOpacity.tint), location: 0.62),
                .init(color: .clear, location: 1)
            ],
            cycleDuration: 1.7,
            reversed: reversed
        )
    }
}

private struct ActivityShimmerWidth: ViewModifier {
    let truncates: Bool

    func body(content: Content) -> some View {
        if truncates {
            content.frame(maxWidth: .infinity, alignment: .leading)
        } else {
            content.layoutPriority(1)
        }
    }
}
