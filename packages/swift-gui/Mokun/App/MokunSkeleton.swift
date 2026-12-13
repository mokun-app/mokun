import SwiftUI

// Shared skeleton loading — per-element shimmer (masked to each bar), staggered
// phases. Inspired by markiv/SwiftUI-Shimmer + common iOS 17+ skeleton patterns:
// animate each placeholder shape, never one blob over the whole group.
// The highlight is a repeating animation on a value (Core Animation side), not a clock.

// MARK: - Primitives

/// A highlight band that sweeps across its parent's bounds. A fixed-width gradient band is
/// moved with `.offset` (a transform) by one repeating animation on `progress`, so the body
/// is not re-evaluated per frame and nothing is laid out while it runs. The parent's width
/// is read by `onGeometryChange`, which only fires when the size changes.
struct MokunShimmerSweep: View {
    var stops: [Gradient.Stop]
    var cycleDuration: TimeInterval
    /// Start offset, so neighbouring placeholders peak one after another.
    var delay: TimeInterval = 0
    /// Band width as a fraction of the parent's width.
    var bandFraction: CGFloat = 0.55
    var reversed = false

    @State private var progress: CGFloat = 0
    @State private var width: CGFloat = 0

    var body: some View {
        let band = Self.bandWidth(width: width, bandFraction: bandFraction)
        Color.clear
            .overlay(alignment: .leading) {
                LinearGradient(stops: stops, startPoint: .leading, endPoint: .trailing)
                    .frame(width: band)
                    .offset(x: Self.bandOffset(progress: progress, width: width, band: band, reversed: reversed))
                    .animation(
                        .linear(duration: cycleDuration).repeatForever(autoreverses: false).delay(delay),
                        value: progress
                    )
            }
            .clipped()
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
            .onAppear { progress = 1 }
            .allowsHitTesting(false)
    }

    static func bandWidth(width: CGFloat, bandFraction: CGFloat) -> CGFloat {
        max(0, width) * bandFraction
    }

    /// Leading edge of the band for a sweep position in 0…1: fully before the leading edge
    /// at 0, fully past the trailing edge at 1 (mirrored when reversed).
    static func bandOffset(progress: CGFloat, width: CGFloat, band: CGFloat, reversed: Bool) -> CGFloat {
        let position = reversed ? 1 - progress : progress
        return position * (width + band) - band
    }
}

/// Soft opacity breathing so idle moments between sweeps still feel alive.
private struct MokunSkeletonBreathing: ViewModifier {
    var delay: TimeInterval
    @State private var dimmed = false

    func body(content: Content) -> some View {
        content
            .opacity(dimmed ? MokunOpacity.nearSolid : 1)
            .animation(MokunMotion.breathe?.delay(delay), value: dimmed)
            .onAppear { dimmed = true }
    }
}

struct MokunSkeletonBar: View {
    var width: CGFloat? = nil
    var height: CGFloat = 12
    var cornerRadius: CGFloat = 6
    var opacity: Double = 0.72
    /// Row index for staggered highlight — each bar peaks slightly after the previous.
    var staggerIndex: Int = 0
    /// False paints the resting shape without the repeating shimmer animation.
    var animated = true

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.colorScheme) private var colorScheme

    /// Full sweep cycle length (seconds).
    private let cycleDuration: TimeInterval = 1.45

    /// Whether the bar runs the repeating shimmer rather than resting.
    static func isShimmering(animated: Bool, reduceMotion: Bool, sceneActive: Bool) -> Bool {
        animated && !reduceMotion && sceneActive
    }

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
        // Ink, not a fixed light tone: the bar stays a step darker than whatever lies beneath it, the
        // paper of a card or the translucent window ground.
        let fill = MokunTheme.ink.opacity(MokunOpacity.hoverFill * opacity)
        Group {
            if !Self.isShimmering(animated: animated, reduceMotion: reduceMotion, sceneActive: scenePhase == .active) {
                shape
                    .fill(fill)
            } else {
                shape
                    .fill(fill)
                    .overlay {
                        MokunShimmerSweep(
                            stops: highlightStops,
                            cycleDuration: cycleDuration,
                            delay: Self.staggerDelay(index: staggerIndex, step: 0.09)
                        )
                        .clipShape(shape)
                    }
                    .modifier(MokunSkeletonBreathing(delay: Self.staggerDelay(index: staggerIndex, step: 0.11)))
            }
        }
        .frame(width: width, height: height)
        .frame(maxWidth: width == nil ? .infinity : nil, alignment: .leading)
        .accessibilityHidden(true)
    }

    private var highlightStops: [Gradient.Stop] {
        // Light mode: bright wash. Dark mode: softer lift so bars don't flash white.
        let peak = colorScheme == .dark ? Color.white.opacity(0.14) : Color.white.opacity(0.55)
        let mid = colorScheme == .dark ? Color.white.opacity(0.06) : Color.white.opacity(0.22)
        return [
            .init(color: .clear, location: 0),
            .init(color: mid, location: 0.35),
            .init(color: peak, location: 0.5),
            .init(color: mid, location: 0.65),
            .init(color: .clear, location: 1)
        ]
    }

    /// Animation delay of the bar at `index`, each starting `step` seconds after the previous.
    static func staggerDelay(index: Int, step: TimeInterval) -> TimeInterval {
        Double(max(0, index)) * step
    }
}

// MARK: - Screen layouts

/// Full-window skeleton while the runtime launches; the window ground shows behind it.
struct MokunLaunchSkeleton: View {
    var title: LocalizedStringResource
    var subtitle: LocalizedStringResource? = nil

    private let contentBars: [CGFloat] = [0.92, 0.68, 0.84, 0.54, 0.76, 0.62]

    var body: some View {
        ZStack(alignment: .top) {
            VStack(spacing: 24) {
                VStack(spacing: 6) {
                    Text(title)
                        .mokunText(.modalTitle)
                        .foregroundStyle(MokunTheme.ink)
                    if let subtitle {
                        Text(subtitle)
                            .font(MokunTheme.chromeFont(MokunType.body))
                            .foregroundStyle(MokunTheme.inkSecondary)
                            .multilineTextAlignment(.center)
                    }
                }

                GeometryReader { proxy in
                    let maxBar = min(proxy.size.width, 420)
                    VStack(alignment: .leading, spacing: 12) {
                        MokunSkeletonBar(width: maxBar * 0.38, height: 10, opacity: 0.55, staggerIndex: 0)
                        ForEach(Array(contentBars.enumerated()), id: \.offset) { index, fraction in
                            MokunSkeletonBar(
                                width: maxBar * fraction,
                                height: 13,
                                staggerIndex: index + 1
                            )
                        }
                        HStack(spacing: 10) {
                            MokunSkeletonBar(width: 88, height: 28, cornerRadius: MokunRadius.row, opacity: 0.55, staggerIndex: 7)
                            MokunSkeletonBar(width: 72, height: 28, cornerRadius: MokunRadius.row, opacity: 0.55, staggerIndex: 8)
                            MokunSkeletonBar(width: 96, height: 28, cornerRadius: MokunRadius.row, opacity: 0.45, staggerIndex: 9)
                        }
                        .padding(.top, 6)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .frame(height: 168)
                .frame(maxWidth: 420)
            }
            .padding(.horizontal, 32)
            .frame(maxWidth: 620)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel(title)
    }
}

/// Overlay skeleton while the runtime changes under the window chrome: a switch of surface (Chat ↔ Code ↔ Design)
/// or a project being opened on the surface already shown.
struct MokunModeTransitionSkeleton: View {
    enum Transition: Equatable {
        case surface(MokunSurfaceMode)
        case project(String)

        var title: String {
            switch self {
            case .surface(let mode): String(localized: "Switching to \(mode.label)…")
            case .project(let name): String(localized: "Opening \(name)…")
            }
        }
    }

    let transition: Transition

    private let barWidths: [CGFloat] = [280, 200, 246, 162, 228, 188]

    var body: some View {
        // Hides the surface it replaces, so it paints the window ground.
        Color.clear
            .shellWindowBackground()
            .overlay {
                VStack(spacing: 24) {
                    Text(transition.title)
                        .font(MokunTheme.chromeFont(MokunType.body, weight: .medium))
                        .foregroundStyle(MokunTheme.inkSecondary)

                    VStack(alignment: .leading, spacing: 12) {
                        ForEach(Array(barWidths.enumerated()), id: \.offset) { index, w in
                            MokunSkeletonBar(width: w, height: 12, staggerIndex: index)
                        }
                    }
                }
            }
            .accessibilityLabel(transition.title)
    }
}

/// Settings / providers form placeholder.
struct MokunSettingsSkeleton: View {
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                sectionBlock(titleWidth: 120, rows: 4, baseIndex: 0)
                sectionBlock(titleWidth: 96, rows: 3, baseIndex: 10)
                sectionBlock(titleWidth: 140, rows: 5, baseIndex: 18)
            }
            .padding(.horizontal, 24)
            .padding(.top, 28)
            .padding(.bottom, 40)
            .frame(maxWidth: 720, alignment: .leading)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .accessibilityLabel("Loading settings")
    }

    private func sectionBlock(titleWidth: CGFloat, rows: Int, baseIndex: Int) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            MokunSkeletonBar(width: titleWidth, height: 14, opacity: 0.55, staggerIndex: baseIndex)
            VStack(spacing: 10) {
                ForEach(0..<rows, id: \.self) { index in
                    HStack(spacing: 12) {
                        MokunSkeletonBar(
                            width: 110 + CGFloat((index % 3) * 18),
                            height: 11,
                            opacity: 0.5,
                            staggerIndex: baseIndex + 1 + index * 2
                        )
                        Spacer(minLength: 8)
                        MokunSkeletonBar(
                            width: 160 + CGFloat((index % 2) * 40),
                            height: 28,
                            cornerRadius: MokunRadius.toolbarButton,
                            staggerIndex: baseIndex + 2 + index * 2
                        )
                    }
                }
            }
            .padding(14)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.cluster, style: .continuous)
                    .fill(MokunTheme.panelBackground.opacity(MokunOpacity.dimmed))
                    .overlay(
                        RoundedRectangle(cornerRadius: MokunRadius.cluster, style: .continuous)
                            .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.dimmed), lineWidth: 1)
                    )
            )
        }
    }
}

/// Compact list rows (sessions, memories, skills).
struct MokunListSkeleton: View {
    var rows: Int = 6
    var rowHeight: CGFloat = 44

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(0..<rows, id: \.self) { index in
                HStack(spacing: 10) {
                    MokunSkeletonBar(
                        width: 18,
                        height: 18,
                        cornerRadius: MokunRadius.segment,
                        opacity: 0.55,
                        staggerIndex: index * 3
                    )
                    VStack(alignment: .leading, spacing: 6) {
                        MokunSkeletonBar(
                            width: 120 + CGFloat((index * 37) % 80),
                            height: 10,
                            staggerIndex: index * 3 + 1
                        )
                        MokunSkeletonBar(
                            width: 72 + CGFloat((index * 23) % 48),
                            height: 8,
                            opacity: 0.5,
                            staggerIndex: index * 3 + 2
                        )
                    }
                    Spacer(minLength: 0)
                }
                .padding(.horizontal, 12)
                .frame(height: rowHeight)
            }
        }
        .padding(.top, 8)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .accessibilityLabel("Loading")
    }
}

/// Page-shaped placeholder (eyebrow, heading, hero, three tiles) on a card, centered in the space
/// its parent gives it and capped at `maxWidth`, while a document or page is being prepared.
struct MokunPageSkeleton: View {
    var caption: LocalizedStringResource? = nil
    var maxWidth: CGFloat = 520

    var body: some View {
        VStack(spacing: 16) {
            VStack(alignment: .leading, spacing: 14) {
                MokunSkeletonBar(width: 120, height: 10, staggerIndex: 0)
                MokunSkeletonBar(height: 28, cornerRadius: MokunRadius.row, staggerIndex: 1)
                MokunSkeletonBar(height: 14, staggerIndex: 2)
                    .frame(maxWidth: 260, alignment: .leading)
                MokunSkeletonBar(height: 140, cornerRadius: MokunRadius.card, staggerIndex: 3)
                HStack(spacing: 12) {
                    ForEach(0..<3) { index in
                        MokunSkeletonBar(height: 80, cornerRadius: MokunRadius.card, staggerIndex: 4 + index)
                    }
                }
            }
            .padding(24)
            .frame(maxWidth: maxWidth)
            .background(MokunTheme.panelBackground, in: RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous).stroke(MokunTheme.borderSoft, lineWidth: 1))
            if let caption {
                Text(caption)
                    .font(MokunType.chrome(MokunType.caption, weight: .medium))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
        }
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(caption.map { Text($0) } ?? Text("Loading"))
    }
}

/// Inline inspector / panel loading (replaces ProgressView + caption).
struct MokunInlineSkeleton: View {
    var text: LocalizedStringResource
    var bars: Int = 3

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(text)
                .font(MokunType.chrome(MokunType.caption, weight: .medium))
                .foregroundStyle(MokunTheme.inkMuted)
            VStack(alignment: .leading, spacing: 8) {
                ForEach(0..<bars, id: \.self) { index in
                    MokunSkeletonBar(
                        width: nil,
                        height: 10,
                        opacity: index == 0 ? 0.7 : 0.55,
                        staggerIndex: index
                    )
                    .frame(maxWidth: 140 + CGFloat(index * 28))
                }
            }
        }
        .padding(20)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityLabel(text)
    }
}
