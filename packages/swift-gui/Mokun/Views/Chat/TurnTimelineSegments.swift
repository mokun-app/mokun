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

/// Stream the latest thought body while the trailing turn is live. A running
/// tool is the next block — Cursor-close the previous thought.
func shouldStreamLiveThinking(isLiveTrailingGroup: Bool, steps: [TurnStepSnapshot]) -> Bool {
    guard isLiveTrailingGroup else { return false }
    guard liveThinkingStep(in: steps) != nil else { return false }
    return liveRunningSteps(in: steps).isEmpty
}

/// The thought whose window is open right now; nil once none streams. The only fact the
/// handoff below needs: the window closing is the one layout change a transcript following
/// its tail must not animate.
func streamingThoughtId(isLiveTrailingGroup: Bool, steps: [TurnStepSnapshot]) -> String? {
    shouldStreamLiveThinking(isLiveTrailingGroup: isLiveTrailingGroup, steps: steps)
        ? liveThinkingStep(in: steps)?.id : nil
}

extension View {
    /// The live thought window closes (the thought finished, or a tool took over) in one frame.
    /// The transcript clip is corrected onto its anchor synchronously, so a height that eases
    /// over `standard` would draw the content a window-height off its clip and glide it back.
    /// Placed on the container's content, before its `.animation` modifiers, so it has the
    /// last word. A thought starting, or the next one following at once, animates as before.
    func closesLiveThoughtWindowWithoutAnimation(_ streamingThoughtId: String?) -> some View {
        transaction(value: streamingThoughtId) { transaction in
            guard streamingThoughtId == nil else { return }
            transaction.animation = nil
            transaction.disablesAnimations = true
        }
    }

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
    // Tools only — a running thought streams inline (`liveThinkingStep`).
    BrowserStepFold.hidingFolded(steps).filter(\.isInFlightTool)
}

/// Chrome trail pulse — the status line for states no step row shows.
///
/// A running thought is its own inline row and a running tool is its own row below
/// the streaming answer (`ConversationTurnChrome`), so neither gets a pulse. Painting
/// tools under the tool group left "Creating…" stuck above new LLM text whenever
/// stream + tool overlapped. While a tool row runs, only the states it cannot say
/// (approval, input, compaction, provider wait) survive as the pulse.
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

/// Steps the collapse header summarises and reveals on expand.
///
/// In-flight thinking is a sibling stream (`liveThinkingStep`), not a header
/// row — otherwise the next thought cannot close the previous one. Running
/// TOOLS stay out too (their rows sit below the answer, in the chrome).
func collapsedHistorySteps(in steps: [TurnStepSnapshot]) -> [TurnStepSnapshot] {
    steps.filter { step in
        if isLiveThinkingStep(step) { return false }
        return !step.isInFlightTool
    }
}

/// What the rail projects. A live group keeps its tools in flight so `RailDisplay` can settle them
/// into pulses and bind the thought before one to it; a finished group never shows them.
func railProjectionSteps(in steps: [TurnStepSnapshot], live: Bool) -> [TurnStepSnapshot] {
    BrowserStepFold.hidingFolded(live ? steps.filter { !isLiveThinkingStep($0) } : collapsedHistorySteps(in: steps))
}

/// The live thought streams into a window of fixed height from its first token: text fills it
/// from the top, then scrolls with the newest line at the bottom. The body's own height is never
/// part of the transcript layout: a thought thousands of characters long, a window start that
/// snaps to a paragraph, or a token that reflows the text cannot move the rows around it or the
/// scroll anchor below it, and TextKit text that outgrows its frame is clipped instead of
/// painting over them.
enum LiveThoughtViewport {
    static let visibleLines: CGFloat = 12
    /// Characters kept in the window: the visible lines at the widest column (12 × ~130 = ~1,560), times 3
    /// so a window start that snaps back to a paragraph still leaves the lines filled.
    static let windowCharacters = 4_800
    /// Share of the window the top edge fades over: the first line.
    static var fadeFraction: CGFloat { 1 / visibleLines }
    private static let verticalPadding: CGFloat = 6

    /// `lineHeight` defaults to the caption line the live window is set in.
    static func maxHeight(fontSize: Double, lineHeight: CGFloat? = nil) -> CGFloat {
        visibleLines * (lineHeight ?? CGFloat(fontSize) * 1.15) + verticalPadding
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
    /// Set while the text is taller than the window, for a control that shows the rest.
    var overflowing: Binding<Bool>?
    @Environment(\.chatFontSize) private var fontSize
    @State private var contentHeight: CGFloat = 0
    /// How far the text still sits below its resting place after a line was added; eased back to 0.
    @State private var lineShift: CGFloat = 0

    func body(content: Content) -> some View {
        let limit = LiveThoughtViewport.maxHeight(fontSize: fontSize, lineHeight: lineHeight)
        let overflows = contentHeight > limit
        content
            .onGeometryChange(for: CGFloat.self, of: { $0.size.height }) { newHeight in
                let growth = newHeight - contentHeight
                contentHeight = newHeight
                if growth > 0, newHeight > limit { scrollOneLine(by: min(growth, newHeight - limit)) }
            }
            .onChange(of: overflows) { _, now in overflowing?.wrappedValue = now }
            .offset(y: lineShift)
            .frame(height: limit, alignment: overflows ? .bottom : .top)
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
                    .frame(height: limit * LiveThoughtViewport.fadeFraction)
                    .opacity(overflows ? 1 : 0)
                    .blendMode(.destinationOut)
            }
            .compositingGroup()
            .animation(MokunMotion.standard, value: overflows)
    }
}

extension View {
    /// Bounds a streaming thought body (see `LiveThoughtViewport`).
    func liveThoughtViewport(lineHeight: CGFloat? = nil, overflowing: Binding<Bool>? = nil) -> some View {
        modifier(LiveThoughtViewportModifier(lineHeight: lineHeight, overflowing: overflowing))
    }
}
