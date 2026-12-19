import SwiftUI
import MokunGUIKit

// MARK: - Turn rail pieces (the runtime forms the groups: `TurnGroup`, laid out by `TurnRailLayout`)

/// In-flight thought. Completed thoughts stay in history; the runtime starts a
/// new running episode if reasoning resumes after a content/tool boundary.
func liveThinkingStep(in steps: [TurnStepSnapshot]) -> TurnStepSnapshot? {
    steps.last(where: isLiveThinkingStep)
}

func isLiveThinkingStep(_ step: TurnStepSnapshot) -> Bool { step.isInFlightThinking }

extension TurnStepSnapshot {
    var isInFlight: Bool { phase == .running || phase == .pending }
    /// A stamped `completedAt` keeps a thought past-tense even if its phase flapped.
    var isInFlightThinking: Bool { kind == .thinking && isInFlight && completedAt == nil }
    var isInFlightTool: Bool { kind == .tool && isInFlight }
}

extension View {
    /// The trail pulse (waiting / idle microcopy) comes and goes in one frame. It appears as the
    /// thought ends and leaves with the first answer token, so an eased height would glide the
    /// answer's rows for `standard` while its own text grows every frame; one synchronous layout
    /// step is what the transcript's anchor follows without drawing off its clip.
    func closesPulseWithoutAnimation(_ hasPulse: Bool) -> some View {
        transaction(value: hasPulse) { transaction in
            transaction.animation = nil
            transaction.disablesAnimations = true
        }
    }
}

func liveRunningSteps(in steps: [TurnStepSnapshot]) -> [TurnStepSnapshot] {
    // Tools only — a running thought streams in its beat (`liveThinkingStep`).
    BrowserStepFold.hidingFolded(steps).filter(\.isInFlightTool)
}

/// Chrome trail pulse — the status line for states no step shows.
///
/// A running thought is its beat's text and a running tool is a running chip of its beat, so neither
/// gets a pulse. While a tool runs, only the states its chip cannot say (approval, input, compaction,
/// provider wait) survive as the pulse.
func resolveTurnChromeLiveStatus(
    isLive: Bool,
    steps: [TurnStepSnapshot],
    fallback: ChatGenerationStatusKind?
) -> ChatGenerationStatusKind? {
    guard isLive else { return nil }
    if TurnThinkingDuration.hasRunning(steps) { return nil }

    if !liveRunningSteps(in: steps).isEmpty {
        switch fallback {
        case .activeTool, .whimsicalIdle, .composing: return nil
        default: return fallback
        }
    }
    return fallback
}

/// Steps the collapse header summarises: finished thoughts and tools. The thought in flight (its
/// clock ticks in the header) and tools in flight stay out until they settle.
func collapsedHistorySteps(in steps: [TurnStepSnapshot]) -> [TurnStepSnapshot] {
    steps.filter { step in
        if isLiveThinkingStep(step) { return false }
        return !step.isInFlightTool
    }
}

/// A thought body in a window of bounded height: text fills it from the top, then scrolls with the
/// newest line at the bottom behind a faded top edge. Without `capped` the window is as tall as its
/// limit from the first token, so a thought thousands of characters long, a window start that snaps
/// to a paragraph, or a token that reflows the text never moves the rows around it or the scroll
/// anchor below it; TextKit text that outgrows its frame is clipped instead of painting over them.
/// With `capped` the window is as tall as its text up to that limit (a beat's thought, which the
/// chips below follow).
enum LiveThoughtViewport {
    static let visibleLines: CGFloat = 12
    /// Characters kept in the window: the visible lines at the widest column (12 × ~130 = ~1,560), times 3
    /// so a window start that snaps back to a paragraph still leaves the lines filled.
    static let windowCharacters = 4_800
    /// Share of the window the top edge fades over: the first line.
    static var fadeFraction: CGFloat { fadeFraction(lines: visibleLines) }
    private static let verticalPadding: CGFloat = 6

    static func fadeFraction(lines: CGFloat) -> CGFloat { 1 / lines }

    /// `lineHeight` defaults to the caption line the live window is set in.
    static func maxHeight(fontSize: Double, lineHeight: CGFloat? = nil, lines: CGFloat = visibleLines) -> CGFloat {
        lines * (lineHeight ?? CGFloat(fontSize) * 1.15) + verticalPadding
    }

    static func window(of reasoning: String?) -> String? {
        guard let reasoning else { return nil }
        let tail = boundedLiveReasoningTail(reasoning, limit: windowCharacters)
        return tail.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : tail
    }

    /// The streamed reasoning as plain lines: heading marks and emphasis / code markers dropped, so the
    /// small window shows no bold headings or accent-colored list marks. A finished thought keeps its markdown.
    static func plainText(_ reasoning: String) -> String {
        reasoning
            .replacingOccurrences(of: #"(?m)^[ \t]{0,3}#{1,6}[ \t]+"#, with: "", options: .regularExpression)
            .replacingOccurrences(of: #"\*\*|__|`"#, with: "", options: .regularExpression)
    }
}

private struct LiveThoughtViewportModifier: ViewModifier {
    var lineHeight: CGFloat?
    var lines: CGFloat
    var capped: Bool
    /// Set while the text is taller than the window, for a control that shows the rest.
    var overflowing: Binding<Bool>?
    @Environment(\.chatFontSize) private var fontSize
    @State private var contentHeight: CGFloat = 0
    /// How far the text still sits below its resting place after a line was added; eased back to 0.
    @State private var lineShift: CGFloat = 0

    func body(content: Content) -> some View {
        let limit = LiveThoughtViewport.maxHeight(fontSize: fontSize, lineHeight: lineHeight, lines: lines)
        let overflows = contentHeight > limit
        content
            .onGeometryChange(for: CGFloat.self, of: { $0.size.height }) { newHeight in
                let growth = newHeight - contentHeight
                contentHeight = newHeight
                if growth > 0, newHeight > limit { scrollOneLine(by: min(growth, newHeight - limit)) }
            }
            .onChange(of: overflows) { _, now in overflowing?.wrappedValue = now }
            .offset(y: lineShift)
            .frame(height: capped ? (contentHeight > 0 ? min(contentHeight, limit) : nil) : limit, alignment: overflows ? .bottom : .top)
            .clipped()
            // Once the thought outgrows the window its newest text sits at the bottom and its top edge fades in.
            .mask(fadeMask(limit: limit, overflows: overflows))
    }

    /// The text of the new line is already laid out at the bottom; start it one line low and ease it up.
    private func scrollOneLine(by growth: CGFloat) {
        guard MokunMotion.isEnabled else { return }
        lineShift = growth
        Task { @MainActor in
            withAnimation(MokunMotion.quick) { lineShift = 0 }
        }
    }

    /// Opaque everywhere; the top `fadeFraction` is erased by a gradient whose opacity follows `overflows`.
    private func fadeMask(limit: CGFloat, overflows: Bool) -> some View {
        Rectangle()
            .fill(MokunTheme.ink)
            .overlay(alignment: .top) {
                LinearGradient(colors: [MokunTheme.ink, .clear], startPoint: .top, endPoint: .bottom)
                    .frame(height: limit * LiveThoughtViewport.fadeFraction(lines: lines))
                    .opacity(overflows ? 1 : 0)
                    .blendMode(.destinationOut)
            }
            .compositingGroup()
            .animation(MokunMotion.standard, value: overflows)
    }
}

extension View {
    /// Bounds a streaming thought body (see `LiveThoughtViewport`).
    func liveThoughtViewport(
        lines: CGFloat = LiveThoughtViewport.visibleLines, lineHeight: CGFloat? = nil, capped: Bool = false,
        overflowing: Binding<Bool>? = nil
    ) -> some View {
        modifier(LiveThoughtViewportModifier(lineHeight: lineHeight, lines: lines, capped: capped, overflowing: overflowing))
    }
}
