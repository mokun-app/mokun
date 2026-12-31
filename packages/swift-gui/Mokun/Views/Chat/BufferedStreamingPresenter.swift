import SwiftUI
import AppKit
import Observation
import MokunGUIKit

/// Paces streamed LLM text into a smooth ~60fps typewriter reveal. Answer and
/// reasoning are two channels over the same mechanism, so neither costs more
/// than O(active tail) per frame, however long the stream gets:
///
///  - **Incremental preparation** (`StreamTextPreparer`): each network update
///    re-runs markup stripping / trailing-structure hiding only on the text
///    after the last final paragraph.
///  - **Frozen prefix** (`StreamFreezeBuffer`): completed markdown blocks become
///    immutable segments that parse and lay out once; only the tail re-renders.
///    Reasoning additionally keeps a bounded window of frozen segments.
///  - **Frame loop hygiene**: the loop stops when caught up (restarted by the
///    next network update), sleeps with tight tolerance for even pacing, and
///    snaps instantly when the app is not visible.
///  - **Continuous catch-up curve**: reveal speed scales smoothly with the
///    backlog (no tier jumps); huge backlogs snap instead of crawling.
@MainActor
@Observable
final class BufferedStreamingPresenter {
    private(set) var frozenSegments: [FrozenStreamSegment] = []
    private(set) var tailText = ""
    private(set) var reasoningSegments: [FrozenStreamSegment] = []
    private(set) var reasoningTail = ""
    /// Live reasoning window dropped its oldest segments.
    private(set) var reasoningOmitsEarlier = false
    /// Collapsed-row preview, derived from the head of the thought only.
    private(set) var reasoningPreview = ""
    private(set) var isBufferingTable = false
    private(set) var isRevealComplete = false
    /// Monotonic reveal progress — cheap `onChange` hooks for follow-scroll.
    private(set) var revealedCharCount = 0
    private(set) var revealedReasoningCount = 0

    var hasVisibleText: Bool { !frozenSegments.isEmpty || !tailText.isEmpty }
    var hasVisibleReasoning: Bool { !reasoningSegments.isEmpty || !reasoningTail.isEmpty }

    /// Full visible answer text (copy/notify paths, not per frame).
    var visibleText: String { answer.visibleText }

    @ObservationIgnored private var answer = StreamFreezeBuffer()
    @ObservationIgnored private var thought = StreamFreezeBuffer(
        retainedFrozenCharacters: maximumLiveReasoningRenderCharacters
    )
    @ObservationIgnored private var answerPreparer = StreamTextPreparer(channel: .answer)
    @ObservationIgnored private var reasoningPreparer = StreamTextPreparer(channel: .reasoning)
    @ObservationIgnored private var reasoningPreviewSourceCount = -1
    @ObservationIgnored private var lastReasoningTargetChangeAt: Date?
    @ObservationIgnored private var hasStartedReveal = false
    @ObservationIgnored private var lastFrameAt = Date()

    /// The collapsed preview shows ~92 chars of the thought's head; past this
    /// many revealed characters it no longer changes.
    private static let reasoningPreviewHeadChars = 1_500

    /// Task handles live outside Observation so `deinit` can cancel without
    /// MainActor / ObservationTracked conflicts (Swift 6).
    private final class StreamTaskBox: @unchecked Sendable {
        var delay: Task<Void, Never>?
        var reveal: Task<Void, Never>?

        func cancelAll() {
            delay?.cancel()
            reveal?.cancel()
            delay = nil
            reveal = nil
        }
    }

    private let streamTasks = StreamTaskBox()

    /// Whether anyone can see the reveal; when not, frames snap instead of
    /// animating. Injected so tests pin it: an XCTest host window is often
    /// occluded, which silently turned pacing tests into snap tests.
    private let isAppVisible: @MainActor () -> Bool

    init(isAppVisible: @escaping @MainActor () -> Bool = BufferedStreamingPresenter.applicationIsVisible) {
        self.isAppVisible = isAppVisible
    }

    static func applicationIsVisible() -> Bool {
        NSApp?.occlusionState.contains(.visible) ?? true
    }

    deinit {
        streamTasks.cancelAll()
    }

    /// `reasoning` is the raw cumulative thought; container tags, channel
    /// markup and tool envelopes are stripped here, incrementally.
    func update(text: String, reasoning: String?, hideActiveTrailingTables: Bool = true, instantReveal: Bool = false) {
        let preparedAnswer = answerPreparer.prepare(text, hideActiveTrailingTables: hideActiveTrailingTables)
        if isBufferingTable != preparedAnswer.bufferingTable {
            isBufferingTable = preparedAnswer.bufferingTable
        }
        let nextReasoning = reasoningPreparer.prepare(reasoning ?? "").visible

        if preparedAnswer.visible.isEmpty, nextReasoning.isEmpty, (!answer.isEmpty || !thought.isEmpty) {
            reset()
        }

        answer.retarget(preparedAnswer.visible)
        let reasoningCountBefore = thought.chars.count
        thought.retarget(nextReasoning)
        if thought.chars.count != reasoningCountBefore {
            lastReasoningTargetChangeAt = nextReasoning.isEmpty ? nil : Date()
        }

        if instantReveal {
            streamTasks.cancelAll()
            hasStartedReveal = true
            answer.revealAll()
            thought.revealAll()
            publish()
            return
        }

        publish()

        if !answer.isEmpty || !thought.isEmpty {
            scheduleInitialRevealIfNeeded()
            if hasStartedReveal { ensureRevealLoop() }
        }
    }

    func reset() {
        streamTasks.cancelAll()
        hasStartedReveal = false
        answer.reset()
        thought.reset()
        answerPreparer.reset()
        reasoningPreparer.reset()
        reasoningPreviewSourceCount = -1
        lastReasoningTargetChangeAt = nil
        frozenSegments = []
        tailText = ""
        reasoningSegments = []
        reasoningTail = ""
        reasoningOmitsEarlier = false
        reasoningPreview = ""
        isBufferingTable = false
        isRevealComplete = false
        revealedCharCount = 0
        revealedReasoningCount = 0
    }

    // MARK: - Publishing (observed scalars only change when they differ)

    private func publish() {
        if frozenSegments.count != answer.segments.count || frozenSegments.last?.id != answer.segments.last?.id {
            frozenSegments = answer.segments
        }
        let tail = StreamingMarkdownReveal.withUnfinishedLinkAsLabel(answer.tail)
        if tailText != tail { tailText = tail }
        if revealedCharCount != answer.revealedCount { revealedCharCount = answer.revealedCount }

        if reasoningSegments.count != thought.segments.count
            || reasoningSegments.first?.id != thought.segments.first?.id
            || reasoningSegments.last?.id != thought.segments.last?.id {
            reasoningSegments = thought.segments
        }
        if reasoningTail != thought.tail { reasoningTail = thought.tail }
        if reasoningOmitsEarlier != thought.omitsEarlier { reasoningOmitsEarlier = thought.omitsEarlier }
        if revealedReasoningCount != thought.revealedCount { revealedReasoningCount = thought.revealedCount }
        refreshReasoningPreview()

        let complete = answer.isCaughtUp && thought.isCaughtUp
        if isRevealComplete != complete { isRevealComplete = complete }
    }

    private func refreshReasoningPreview() {
        let source = min(thought.revealedCount, Self.reasoningPreviewHeadChars)
        guard source != reasoningPreviewSourceCount else { return }
        reasoningPreviewSourceCount = source
        let preview = source == 0 ? "" : thinkingPreviewText(String(thought.chars[0..<source]))
        if reasoningPreview != preview { reasoningPreview = preview }
    }

    // MARK: - Frame loop

    private func scheduleInitialRevealIfNeeded() {
        guard streamTasks.delay == nil, !hasStartedReveal else { return }
        streamTasks.delay = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(140))
            guard let self, !Task.isCancelled else { return }
            self.streamTasks.delay = nil
            self.hasStartedReveal = true
            self.lastFrameAt = Date()
            self.ensureRevealLoop()
        }
    }

    private func ensureRevealLoop() {
        guard streamTasks.reveal == nil else { return }
        lastFrameAt = Date()
        streamTasks.reveal = Task { [weak self] in
            var idleFrames = 0
            while !Task.isCancelled {
                guard let self else { return }
                let didAdvance = self.advanceOneFrame()
                idleFrames = didAdvance ? 0 : idleFrames + 1
                // Caught up — stop burning wakeups. update() restarts the loop.
                // Only when there is truly nothing pending: during the brief
                // reasoning→answer settling gate frames don't advance but work
                // remains, and stopping there would stall until the next
                // network update.
                if idleFrames >= 3, self.answer.isCaughtUp, self.thought.isCaughtUp {
                    self.streamTasks.reveal = nil
                    return
                }
                // Tight tolerance keeps the cadence even; the default tolerance
                // lets the scheduler coalesce timers into visible stutter,
                // especially in Low Power Mode.
                try? await Task.sleep(
                    for: .milliseconds(didAdvance ? 16 : 40),
                    tolerance: .milliseconds(2)
                )
            }
        }
    }

    private func advanceOneFrame() -> Bool {
        let now = Date()
        let elapsed = max(1.0 / 120.0, min(0.25, now.timeIntervalSince(lastFrameAt)))
        lastFrameAt = now
        defer { publish() }

        // Nobody is watching — animating is pure battery drain.
        if !isAppVisible() {
            let advanced = !answer.isCaughtUp || !thought.isCaughtUp
            answer.revealAll()
            thought.revealAll()
            return advanced
        }

        if isReadyToRevealAnswerText, !answer.isCaughtUp {
            advanceAnswerText(elapsed: elapsed)
            return true
        }

        if !thought.isCaughtUp {
            thought.reveal(upTo: thought.revealedCount + Self.revealStep(remaining: thought.remaining, elapsed: elapsed))
            return true
        }

        return false
    }

    private func advanceAnswerText(elapsed: TimeInterval) {
        if answer.remaining <= StreamingMarkdownReveal.snapRevealThreshold,
           let jumpEnd = StreamingMarkdownReveal.atomicBlockEnd(in: answer.chars, from: answer.revealedCount) {
            // Tables / mermaid / html / $$ blocks reveal atomically — partially
            // streamed structures flicker through broken layouts otherwise.
            answer.reveal(upTo: jumpEnd)
            return
        }
        answer.reveal(upTo: answer.revealedCount + Self.revealStep(remaining: answer.remaining, elapsed: elapsed))
    }

    /// Huge backlog snaps (see `snapRevealThreshold`); otherwise the smooth curve.
    private static func revealStep(remaining: Int, elapsed: TimeInterval) -> Int {
        guard remaining <= StreamingMarkdownReveal.snapRevealThreshold else { return remaining }
        return StreamingMarkdownReveal.smoothRevealStep(forRemainingCharacters: remaining, elapsed: elapsed)
    }

    private var isReadyToRevealAnswerText: Bool {
        guard !answer.isEmpty else { return false }
        guard !thought.isEmpty, let lastReasoningTargetChangeAt else { return true }
        return thought.isCaughtUp || Date().timeIntervalSince(lastReasoningTargetChangeAt) > 0.12
    }
}
