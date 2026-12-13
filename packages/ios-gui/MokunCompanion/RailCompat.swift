import Combine
import SwiftUI
import UIKit

// Compatibility shim so the Cursor-style turn-rail code — ported near-verbatim
// from the Mac app (packages/swift-gui) — compiles against the companion's own
// theme/type system. Maps `MokunTheme`/`MokunType` onto
// `CompanionTheme`, and provides the small chrome primitives the rail needs.

// MARK: - Theme bridge

enum MokunTheme {
    static var ink: Color { CompanionTheme.ink }
    static var inkSecondary: Color { CompanionTheme.inkSecondary }
    static var inkMuted: Color { CompanionTheme.inkMuted }
    static var railInk: Color { CompanionTheme.railInk }
    static var inlineCodeFill: Color { CompanionTheme.inlineCodeFill }
    static var danger: Color { CompanionTheme.danger }
    static var warning: Color { CompanionTheme.warning }
    static var success: Color { CompanionTheme.success }
    static var accent: Color { CompanionTheme.accent }
    static var borderSoft: Color { CompanionTheme.borderSoft }
    static var panelBackground: Color { CompanionTheme.panelBackground }
    static var panelMuted: Color { CompanionTheme.panelMuted }

    static func proseFont(_ size: Double, weight: Font.Weight = .regular) -> CompanionFont {
        CompanionTheme.prose(CGFloat(size), weight: weight)
    }
    static func chromeFont(_ size: CGFloat, weight: Font.Weight = .regular) -> CompanionFont {
        CompanionTheme.chrome(size, weight: weight)
    }
}

// MARK: - Type scale bridge

enum MokunType {
    /// The rail's two text roles in pt at the default chat text (17 pt body): a title or verb on the
    /// subheadline curve, a detail or caption on the footnote curve — the step under the answer that
    /// phone chat apps give their tool and thinking rows. They scale with Dynamic Type and keep this
    /// ratio to the chat text size the person picked (`followsChatText`). @provenance design
    static let railTitleSize: CGFloat = 15
    static let railDetailSize: CGFloat = 13
    /// The rail's glyphs (status, tool, disclosure) share one size and weight. @provenance design
    static let railGlyphSize: CGFloat = 15
    /// The disclosure chevron, a notch under the glyphs so it stays a quiet edge mark. @provenance design
    static let railChevronSize: CGFloat = 12

    static let railTitle = chrome(railTitleSize).followingChatText()
    static let railDetail = chrome(railDetailSize).followingChatText()
    static let railMono = mono(railDetailSize).followingChatText()
    /// A short turn's section title on the activity sheet.
    static let railSection = chrome(railDetailSize, weight: .medium).followingChatText()
    static let railGlyph = chrome(railGlyphSize, weight: .medium).followingChatText()
    static let railChevron = chrome(railChevronSize, weight: .semibold).followingChatText()

    /// Gap between any two answer blocks, in ems. @provenance design — chosen from rendered mockups.
    static let proseBlockGapEm: CGFloat = 0.75
    /// Gap between list items, in ems. @provenance design — chosen from rendered mockups.
    static let proseListItemGapEm: CGFloat = 0.3
    /// Extra leading between the lines of a paragraph, a bullet or a quote, in ems of the prose size. @provenance design
    static let proseLineSpacingEm: CGFloat = 0.3
    /// Inline-code mono size relative to the prose size. @provenance design — chosen from rendered mockups.
    static let inlineCodeScale: CGFloat = 0.86

    static func proseBlockGap(proseSize: CGFloat) -> CGFloat { proseBlockGapEm * proseSize }
    static func proseListItemGap(proseSize: CGFloat) -> CGFloat { proseListItemGapEm * proseSize }
    static func proseLineSpacing(proseSize: CGFloat) -> CGFloat { proseLineSpacingEm * proseSize }
    static func inlineCodeSize(proseSize: CGFloat) -> CGFloat { inlineCodeScale * proseSize }

    /// SF Mono’s taller x-height reads ~1pt larger than Palatino (same direction as sans).
    static func proseMatchedMonoSize(_ base: Double) -> CGFloat { max(11, CGFloat(base) - 1) }

    static func chrome(_ size: CGFloat, weight: Font.Weight = .regular) -> CompanionFont {
        CompanionTheme.chrome(size, weight: weight)
    }
    static func mono(_ size: CGFloat, weight: Font.Weight = .regular) -> CompanionFont {
        CompanionTheme.mono(size, weight: weight)
    }
}

/// Companion is chat-only, but the ported code is parameterised by surface mode.
enum MokunSurfaceMode { case chat, code }

// MARK: - Rail metrics (mirrors ChatGutter.swift)

enum ChatGutter {
    static let rowHorizontal: CGFloat = 4
    static let iconColumn: CGFloat = 12
}

enum TurnActivityMetrics {
    static let iconSize: CGFloat = 18
    static let columnWidth: CGFloat = 24
    static let iconTextGap: CGFloat = 10
    static let rowSpacing: CGFloat = 11
    static let groupSpacing: CGFloat = 14
    static let rowMinHeight: CGFloat = 26
    /// The step an open group's rows sit right of its header: they start where the header's glyph column ends.
    static let railIndent: CGFloat = columnWidth
    /// The group's hairline runs under the header glyph's centre.
    static let hairlineInset: CGFloat = columnWidth / 2

    /// A rail length at the rendered text size: it grows with the rail title's Dynamic Type curve and
    /// with the chat text size, so glyph columns, indents and rows keep their proportion to the text.
    static func scaled(_ base: CGFloat, typeSize: DynamicTypeSize, chatTextScale: CGFloat) -> CGFloat {
        let title = MokunType.railTitleSize
        return base * CompanionFont.points(base: title, face: .chrome, at: typeSize) / title * chatTextScale
    }
}

/// Reads the two inputs of `TurnActivityMetrics.scaled` from the environment.
struct RailMetrics: DynamicProperty {
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.chatTextScale) private var chatTextScale

    func callAsFunction(_ base: CGFloat) -> CGFloat {
        TurnActivityMetrics.scaled(base, typeSize: typeSize, chatTextScale: chatTextScale)
    }
}

// MARK: - Markdown bridge

/// Thin wrapper so ported rail views can call `MarkdownText(...)` — routes to the
/// companion's block markdown renderer.
struct MarkdownText: View {
    let value: String
    var proseSize: CGFloat = 14

    init(_ value: String, stripXml: Bool = true) { self.value = value }

    var body: some View {
        MarkdownView(text: value, proseSize: proseSize)
    }
}

// MARK: - Reasoning / thinking text helpers

func displayableReasoningText(_ text: String?) -> String {
    let trimmed = (text ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty else { return "" }
    // Structured tool envelopes are never shown as thinking prose.
    if trimmed.hasPrefix("{") || trimmed.hasPrefix("[") { return "" }
    return trimmed
}

func thinkingPreviewText(_ text: String, limit: Int = 92) -> String {
    let stripped = displayableReasoningText(text)
        .replacingOccurrences(of: "\n", with: " ")
        .replacingOccurrences(of: #"```[\s\S]*?```"#, with: " ", options: .regularExpression)
        .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
        .trimmingCharacters(in: .whitespacesAndNewlines)
    guard !stripped.isEmpty else { return "" }
    if stripped.count <= limit { return stripped }
    return String(stripped.prefix(limit)).trimmingCharacters(in: .whitespacesAndNewlines) + "…"
}

// MARK: - Diff stat chips (mirrors DiffStatBadges)

struct DiffStatBadges: View {
    let additions: Int
    let deletions: Int

    var body: some View {
        if additions > 0 || deletions > 0 {
            HStack(spacing: CompanionSpace.s4) {
                if additions > 0 {
                    Text("+\(additions)")
                        .companionFont(MokunType.railTitle)
                        .foregroundStyle(CompanionTheme.success.opacity(0.92))
                }
                if deletions > 0 {
                    Text("−\(deletions)")
                        .companionFont(MokunType.railTitle)
                        .foregroundStyle(CompanionTheme.danger.opacity(CompanionOpacity.nearSolid))
                }
            }
            .monospacedDigit()
            .contentTransition(.numericText())
            .animation(CompanionMotion.quick, value: additions)
            .animation(CompanionMotion.quick, value: deletions)
        }
    }
}

// MARK: - Motion

/// Motion by role (V4, T6), mirroring the Mac's `MokunMotion`: views animate only through these, and
/// Reduce Motion turns every one off (state still changes, instantly).
enum CompanionMotion {
    private static var reduced: Bool { UIAccessibility.isReduceMotionEnabled }
    /// Disclosure chevrons, a row fading in or out, glyph and outcome cross-fades, digits (120 ms).
    static var quick: Animation? { reduced ? nil : .easeOut(duration: 0.12) }
    /// A group opening or folding, the header's clock swap (180 ms).
    static var standard: Animation? { reduced ? nil : .easeInOut(duration: 0.18) }
}

/// Reveals its one child by height (the layout reports `progress` of it, the child keeps its full
/// size and is clipped), so a group's body grows and shrinks under a header that stays put.
private struct RailRevealLayout: Layout {
    var progress: CGFloat
    var animatableData: CGFloat {
        get { progress }
        set { progress = newValue }
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let size = subviews.first?.sizeThatFits(proposal) ?? .zero
        return CGSize(width: size.width, height: size.height * progress)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(
            at: bounds.origin, anchor: .topLeading,
            proposal: ProposedViewSize(width: bounds.width, height: nil))
    }
}

/// Height plus opacity, in whatever animation the insertion or removal runs under.
struct RailHeightReveal: Transition {
    func body(content: Content, phase: TransitionPhase) -> some View {
        RailRevealLayout(progress: phase.isIdentity ? 1 : 0) {
            content.opacity(phase.isIdentity ? 1 : 0)
        }
        .clipped()
    }
}

private struct RailFadeIn: ViewModifier {
    @State private var shown = false

    func body(content: Content) -> some View {
        content
            .opacity(shown ? 1 : 0)
            .animation(CompanionMotion.quick, value: shown)
            .onAppear { shown = true }
    }
}

extension View {
    /// Content that appears with a `quick` fade and no change to the layout around it (M7).
    func railFadeIn() -> some View { modifier(RailFadeIn()) }
}

// MARK: - Spinner + shimmering microcopy

/// The mark of a running rail row or header: the accent dot, breathing, in the glyph frame.
struct TurnRunningDot: View {
    /// The dot's diameter against the glyph frame. @provenance design
    static let diameterRatio: CGFloat = 0.6
    private let metrics = RailMetrics()
    private var size: CGFloat { metrics(TurnActivityMetrics.iconSize) }

    var body: some View {
        CompanionWorkingDot(
            tint: CompanionTheme.accent, diameter: size * Self.diameterRatio,
            cycle: CompanionWorkingDot.railBreathCycle, label: String(localized: "In progress")
        )
        .frame(width: size, height: size)
    }
}

/// The rail's glyph frame, indent and row height at the rendered text size (`RailMetrics`).
private struct RailGlyphFrame: ViewModifier {
    var height: CGFloat?
    private let metrics = RailMetrics()
    private var size: CGFloat { metrics(TurnActivityMetrics.iconSize) }

    func body(content: Content) -> some View { content.frame(width: size, height: height ?? size) }
}

private struct RailGlyphIndent: ViewModifier {
    var gap: CGFloat?
    private let metrics = RailMetrics()
    private var size: CGFloat { metrics(TurnActivityMetrics.iconSize) }

    func body(content: Content) -> some View { content.padding(.leading, gap.map { size + $0 } ?? 0) }
}

private struct RailRowMinHeight: ViewModifier {
    private let metrics = RailMetrics()
    private var height: CGFloat { metrics(TurnActivityMetrics.rowMinHeight) }

    func body(content: Content) -> some View { content.frame(minHeight: height, alignment: .leading) }
}

extension View {
    func railGlyphFrame() -> some View { modifier(RailGlyphFrame()) }
    /// An empty glyph column, one point tall: indents content under a row's text column.
    func railGlyphSpacer() -> some View { modifier(RailGlyphFrame(height: 1)) }
    func railGlyphIndent(_ gap: CGFloat?) -> some View { modifier(RailGlyphIndent(gap: gap)) }
    func railRowMinHeight() -> some View { modifier(RailRowMinHeight()) }
}

struct ActivityShimmeringText: View {
    let text: String
    let font: CompanionFont
    var active: Bool
    var baseColor: Color = CompanionTheme.inkSecondary
    @Environment(\.layoutDirection) private var layoutDirection
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var lowPower = ProcessInfo.processInfo.isLowPowerModeEnabled

    private let cycleDuration: TimeInterval = 1.7
    /// Low Power Mode shows the static state: a 30 fps timeline per running row costs battery it is asked to save.
    private var shouldAnimate: Bool { active && scenePhase == .active && !reduceMotion && !lowPower }

    var body: some View {
        Group {
            if shouldAnimate {
                TimelineView(.animation(minimumInterval: 1.0 / 30, paused: false)) { context in
                    shimmeringText(phase: phase(for: context.date))
                }
            } else {
                baseText(color: baseColor)
            }
        }
        .accessibilityLabel(text)
        .onReceive(
            NotificationCenter.default.publisher(for: .NSProcessInfoPowerStateDidChange).receive(on: DispatchQueue.main)
        ) { _ in
            lowPower = ProcessInfo.processInfo.isLowPowerModeEnabled
        }
    }

    private func phase(for date: Date) -> CGFloat {
        let raw = max(0, date.timeIntervalSinceReferenceDate)
            .truncatingRemainder(dividingBy: cycleDuration) / cycleDuration
        return layoutDirection == .rightToLeft ? CGFloat(1 - raw) : CGFloat(raw)
    }

    /// Truncates like any rail title: a fixed-size label wider than the screen widens its whole group, and
    /// every sibling row is laid out past the edge.
    private func baseText(color: Color) -> some View {
        Text(text)
            .companionFont(font)
            .foregroundStyle(color)
            .lineLimit(1)
            .truncationMode(.tail)
            .layoutPriority(1)
    }

    private func shimmeringText(phase: CGFloat) -> some View {
        baseText(color: baseColor)
            .overlay {
                GeometryReader { proxy in
                    let width = max(proxy.size.width, 1)
                    let height = proxy.size.height
                    let band = max(24, width * 0.55)
                    let x = (width + band) * phase - band
                    LinearGradient(
                        stops: [
                            .init(color: .clear, location: 0),
                            .init(color: Color.white.opacity(0.14), location: 0.38),
                            .init(color: Color.white.opacity(0.36), location: 0.5),
                            .init(color: Color.white.opacity(0.14), location: 0.62),
                            .init(color: .clear, location: 1)
                        ],
                        startPoint: .leading, endPoint: .trailing
                    )
                    .frame(width: band, height: height)
                    .offset(x: x)
                    .frame(width: width, height: height, alignment: .leading)
                }
                .mask {
                    // Offered the base text's own size, so it truncates exactly as the base does.
                    Text(text)
                        .companionFont(font)
                        .lineLimit(1)
                        .truncationMode(.tail)
                }
            }
            .allowsHitTesting(false)
    }
}

// MARK: - Live status kind + idle phrases

enum ChatGenerationStatusKind: Equatable {
    case compacting
    case waitingProvider
    case awaitingPermission
    case awaitingInput
    case whimsicalIdle
    case composing(tokensPerSecond: Double?)
}

let generationIdlePhraseCycleDuration: TimeInterval = 5

private let companionIdlePhrases: [String] = [
    String(localized: "Thinking it through…"),
    String(localized: "Working on it…"),
    String(localized: "Piecing it together…"),
    String(localized: "Getting into it…"),
    String(localized: "On it…"),
    String(localized: "Reasoning about this…"),
    String(localized: "Lining things up…"),
    String(localized: "Almost there…")
]

func generationIdlePhrase(
    at date: Date,
    mode: MokunSurfaceMode = .chat
) -> String {
    let bucket = Int(date.timeIntervalSinceReferenceDate / generationIdlePhraseCycleDuration)
    let mixed = (bucket &* 1_103_515_245) &+ 12_345
    let idx = (mixed & 0x7fffffff) % companionIdlePhrases.count
    return companionIdlePhrases[idx]
}
