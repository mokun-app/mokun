// Chat/ComposerContextBar.swift
// The context popover's bar: one segment per part of the prompt, the stretch from the
// compaction point to the window's end hatched, a tick on the point itself. Decorative —
// the list under it carries the same numbers for VoiceOver.

import SwiftUI

extension ContextBreakdownPresentation.Tint {
    var color: Color {
        switch self {
        case .indigo: MokunTheme.tintIndigo
        case .orange: MokunTheme.tintOrange
        case .teal: MokunTheme.tintTeal
        case .blue: MokunTheme.tintBlue
        case .purple: MokunTheme.tintPurple
        case .pink: MokunTheme.tintPink
        }
    }
}

struct ComposerContextBar: View {
    struct Segment: Equatable {
        let share: Double
        let color: Color
    }

    let segments: [Segment]
    /// Where compaction starts, 0…1 of the window; nil draws no hatch and no tick.
    let compactShare: Double?

    private enum Metrics {
        static let height: CGFloat = 10
        static let gap: CGFloat = 1
        static let tickWidth: CGFloat = 2
        static let stripeStep: CGFloat = 4
        static let stripeWidth: CGFloat = 2
    }

    var body: some View {
        GeometryReader { proxy in
            ZStack(alignment: .leading) {
                Capsule().fill(MokunTheme.panelMuted.opacity(MokunOpacity.strong))
                segmentRun(width: proxy.size.width)
                if let compactShare {
                    hatch(from: proxy.size.width * compactShare, size: proxy.size)
                    Rectangle()
                        .fill(MokunTheme.ink)
                        .frame(width: Metrics.tickWidth)
                        .offset(x: min(max(0, proxy.size.width * compactShare - Metrics.tickWidth / 2), proxy.size.width - Metrics.tickWidth))
                }
            }
            .clipShape(Capsule())
        }
        .frame(height: Metrics.height)
        .accessibilityHidden(true)
    }

    private func segmentRun(width: CGFloat) -> some View {
        var start: CGFloat = 0
        let placed = segments.filter { $0.share > 0 }.map { segment -> (x: CGFloat, w: CGFloat, color: Color) in
            defer { start += width * segment.share }
            return (start, max(1, width * segment.share - Metrics.gap), segment.color)
        }
        return ZStack(alignment: .leading) {
            ForEach(Array(placed.enumerated()), id: \.offset) { _, bar in
                Rectangle().fill(bar.color).frame(width: bar.w).offset(x: bar.x)
            }
        }
    }

    private func hatch(from startX: CGFloat, size: CGSize) -> some View {
        Canvas { context, canvasSize in
            var path = Path()
            var x = startX - canvasSize.height
            while x < canvasSize.width {
                path.move(to: CGPoint(x: x, y: canvasSize.height))
                path.addLine(to: CGPoint(x: x + canvasSize.height, y: 0))
                x += Metrics.stripeStep
            }
            context.clipToLayer { layer in
                layer.fill(Path(CGRect(x: startX, y: 0, width: max(0, canvasSize.width - startX), height: canvasSize.height)), with: .color(.black))
            }
            context.stroke(path, with: .color(MokunTheme.ink.opacity(MokunOpacity.tintStrong)), lineWidth: Metrics.stripeWidth)
        }
        .frame(width: size.width, height: size.height)
        .allowsHitTesting(false)
    }
}
