import Foundation
import Observation
import SwiftUI

struct ChatVisualTimelinePlanCacheKey: Equatable {
    let displayedSessionId: String?
    let transcriptRevision: String
    let historyEpoch: Int
    let blocksVersion: Int
    let loadedBlockCount: Int
    let isGenerating: Bool
    let activeToolName: String?
    let coveredToolCallIds: Set<String>
}

struct ChatFrozenViewportCacheKey: Equatable {
    let visualPlan: ChatVisualTimelinePlanCacheKey
    let liveTrailingItemId: String?
    let rowHeightEpoch: Int
    let containerHeight: CGFloat
    let documentTopOffset: CGFloat
    let distanceFromBottom: CGFloat
    let trailingExtent: CGFloat
    let followingLatest: Bool
}

struct ChatFrozenViewportLayout {
    let visibleItems: [ChatVisualTimelineItem]
    let slice: ChatTimelineViewportSlice
    let itemCount: Int
}

/// Owns transcript timeline rebuild, windowing, and settling-reveal state so
/// `ChatView` can stay a composition shell. Scroll chrome stays on the View.
@MainActor
@Observable
final class ChatTimelineViewModel {
    var cachedBlocks: [ChatTimelineItem] = []
    var cachedBlocksVersion: Int = 0
    var cachedBlocksSessionId: String?
    var cachedHasRealContent = false
    var cachedToolIndex: ChatToolMessageIndex = .empty
    /// Revisions of `cachedBlocks`, committed with them; read by the frozen rows' keys.
    @ObservationIgnored private(set) var cachedBlockRevisions: ChatBlockRevisionIndex = .empty
    @ObservationIgnored let turnRailMemo = TurnRailMemo()
    var settlingReveal: SettlingAssistantReveal?
    var didRevealLiveAnswerText = false
    var assistantMessageIdBeforeGeneration: String?
    var loadedBlockCount: Int = 80
    /// One older-page fetch per chat: scroll pagination, prefetch, find and the
    /// outline jump all take this guard before they touch the wire.
    private(set) var isLoadingOlderTranscript = false
    var isOlderPrefetchInFlight = false
    var olderPrefetchCompletionEpoch = 0
    private(set) var olderPrefetchConsumedForApproach = false
    /// When true, keep paging older rows (hysteresis around the top sentinel).
    var olderPaginationArmed = false
    /// In-thread find bar (Cmd+F). Match ids stay on this VM; scroll uses highlightMessageId.
    var findPresented = false
    var findQuery = ""
    var findMatchIds: [String] = []
    var findIndex = 0
    /// The one in-flight older-page search for the find bar; a new query replaces it.
    @ObservationIgnored var findPagingTask: Task<Void, Never>?
    /// The one in-flight outline jump to an anchor older than the loaded window;
    /// a new click replaces it.
    @ObservationIgnored private var anchorJumpTask: Task<Void, Never>?
    /// The anchor message the outline jump is paging in; its entry shows progress.
    private(set) var loadingAnchorMessageId: String?
    @ObservationIgnored private var olderIdleWaiters: [CheckedContinuation<Void, Never>] = []
    /// Measured row heights for the layout viewport. Not observed internally.
    let rowHeights = ChatRowHeightCache()
    /// Row under the outline's probe line (scroll-spy), reported by the rows.
    let outlineSpy = ChatOutlineScrollSpy()
    /// Measured height of the live content below the frozen rows (live turn,
    /// streaming row), at the viewport bucket. The slice reads it, so it is
    /// observed; a change inside one bucket does not re-evaluate the transcript.
    private(set) var trailingExtent: CGFloat = 0
    /// The clip as the transcript observes it. Only the transcript and its
    /// overlays read it, so a scroll never re-evaluates the chat screen
    /// around them (composer, panels).
    private(set) var viewport = ChatObservedViewport()
    /// Bumped when a newly measured height should refresh spacers only.
    var rowHeightEpoch: Int = 0
    /// Keeps the clip stationary while rows above it change height; mounted
    /// rows register through `ChatRowAnchorProbe`.
    let anchors = ChatScrollAnchorRegistry()

    @ObservationIgnored private var visualPlanCacheKey: ChatVisualTimelinePlanCacheKey?
    @ObservationIgnored private var visualPlanCache: ChatVisualTimelinePlan?
    @ObservationIgnored private var frozenViewportCacheKey: ChatFrozenViewportCacheKey?
    @ObservationIgnored private var frozenViewportCache: ChatFrozenViewportLayout?
    @ObservationIgnored private var buildWaiters: [(id: UUID, afterVersion: Int, continuation: CheckedContinuation<Int?, Never>)] = []
    /// Raw clip geometry of the last report. Decisions read it here; the
    /// observed `ChatView` state only mirrors it per quantized bucket.
    @ObservationIgnored private(set) var clipMetrics = ChatClipMetrics()
    @ObservationIgnored private var rowHeightCommitGeneration = 0
    @ObservationIgnored private var rowHeightCommitPending = false
    @ObservationIgnored private var rowHeightQuietCommitTask: Task<Void, Never>?
    @ObservationIgnored private var rowHeightMaxWaitCommitTask: Task<Void, Never>?

    private var recomputeTask: Task<Void, Never>?

    init() {
        anchors.rowHeightSink = { [weak self] id, height in
            self?.recordMountedRowHeights([id: height])
        }
    }

    func cancelPendingWork() {
        findPagingTask?.cancel()
        findPagingTask = nil
        anchorJumpTask?.cancel()
        anchorJumpTask = nil
        loadingAnchorMessageId = nil
        resumeOlderIdleWaiters()
        recomputeTask?.cancel()
        recomputeTask = nil
        anchors.cancelJump()
        if rowHeightCommitPending {
            commitRowHeightChanges(generation: rowHeightCommitGeneration)
        } else {
            cancelPendingRowHeightCommit()
        }
        cancelAllWaiters()
    }

    /// Takes the older-page guard; false while another fetch holds it.
    func beginOlderTranscriptLoad() -> Bool {
        guard !isLoadingOlderTranscript else { return false }
        isLoadingOlderTranscript = true
        return true
    }

    func endOlderTranscriptLoad() {
        isLoadingOlderTranscript = false
        resumeOlderIdleWaiters()
    }

    private func resumeOlderIdleWaiters() {
        let waiters = olderIdleWaiters
        olderIdleWaiters.removeAll()
        for waiter in waiters { waiter.resume() }
    }

    /// Returns once no older-page fetch holds the guard. A cancelled waiter is
    /// resumed by the fetch ending (or `cancelPendingWork`), then sees its
    /// cancellation.
    func waitForOlderTranscriptIdle() async {
        guard isLoadingOlderTranscript else { return }
        await withCheckedContinuation { olderIdleWaiters.append($0) }
    }

    /// Runs `work` as the outline's anchor jump, replacing a running one. The
    /// entry shows progress until `work` returns (not when it was replaced:
    /// the successor owns the marker then).
    func startAnchorJump(to messageId: String, _ work: @escaping @MainActor () async -> Void) {
        anchorJumpTask?.cancel()
        loadingAnchorMessageId = messageId
        anchorJumpTask = Task { [weak self] in
            await work()
            guard !Task.isCancelled, let self else { return }
            loadingAnchorMessageId = nil
            anchorJumpTask = nil
        }
    }

    func beginOlderPrefetch() {
        isOlderPrefetchInFlight = true
    }

    func finishOlderPrefetch() {
        guard isOlderPrefetchInFlight else { return }
        isOlderPrefetchInFlight = false
        olderPrefetchCompletionEpoch &+= 1
    }

    private func cancelAllWaiters() {
        let build = buildWaiters
        buildWaiters.removeAll()
        for waiter in build { waiter.continuation.resume(returning: nil) }
    }

    /// Wait until a recompute commits blocks newer than `version`.
    /// Call after a transcript change has scheduled recomputeBlocks.
    func waitForBuild(after version: Int) async -> Int? {
        if Task.isCancelled { return nil }
        if cachedBlocksVersion > version { return cachedBlocksVersion }
        let waiterId = UUID()
        return await withTaskCancellationHandler {
            await withCheckedContinuation { continuation in
                guard !Task.isCancelled else {
                    continuation.resume(returning: nil)
                    return
                }
                buildWaiters.append((waiterId, version, continuation))
            }
        } onCancel: {
            Task { @MainActor [weak self] in
                self?.cancelBuildWaiter(waiterId)
            }
        }
    }

    func noteTrailingExtent(_ height: CGFloat) {
        let bucket = ChatRenderState.viewportBucket(height)
        if bucket != trailingExtent { trailingExtent = bucket }
    }

    /// Stores the raw clip metrics. False when nothing changed.
    @discardableResult
    func noteClipMetrics(_ metrics: ChatClipMetrics) -> Bool {
        let changed = metrics != clipMetrics
        clipMetrics = metrics
        let observed = ChatObservedViewport(metrics: metrics, keepingHeightOf: viewport)
        if observed != viewport { viewport = observed }
        return changed
    }

    /// Allows one viewport-sized prefetch as the user approaches the top. The
    /// latch resets only after they scroll well away, preventing repeated
    /// metrics callbacks from fetching every page while they remain in range.
    func claimOlderPrefetch(
        documentTopOffset: CGFloat,
        visibleHeight: CGFloat,
        hasLeftBottom: Bool,
        userHasScrolledUp: Bool
    ) -> Bool {
        let eligible = ChatRenderState.shouldPrefetchOlderPage(
            documentTopOffset: documentTopOffset,
            visibleHeight: visibleHeight,
            hasLeftBottom: hasLeftBottom,
            userHasScrolledUp: userHasScrolledUp
        )
        if eligible {
            guard !olderPrefetchConsumedForApproach else { return false }
            olderPrefetchConsumedForApproach = true
            return true
        }

        let resetDistance = min(max(max(0, visibleHeight) * 2, 128), 2_400)
        if hasLeftBottom, userHasScrolledUp, documentTopOffset > resetDistance {
            olderPrefetchConsumedForApproach = false
        }
        return false
    }

    private func resumeBuildWaiters() {
        let ready = buildWaiters.filter { $0.afterVersion < cachedBlocksVersion }
        buildWaiters.removeAll { $0.afterVersion < cachedBlocksVersion }
        for waiter in ready {
            waiter.continuation.resume(returning: cachedBlocksVersion)
        }
    }

    private func cancelBuildWaiter(_ id: UUID) {
        guard let index = buildWaiters.firstIndex(where: { $0.id == id }) else { return }
        let waiter = buildWaiters.remove(at: index)
        waiter.continuation.resume(returning: nil)
    }

    /// Reuse the visual grouping across live-only IPC patches. The key tracks
    /// the transcript and the small set of live fields that affect grouping;
    /// streaming text and telemetry do not invalidate the plan.
    func visualPlan(
        for key: ChatVisualTimelinePlanCacheKey,
        build: () -> ChatVisualTimelinePlan
    ) -> ChatVisualTimelinePlan {
        if visualPlanCacheKey == key, let visualPlanCache {
            return visualPlanCache
        }
        let plan = build()
        visualPlanCacheKey = key
        visualPlanCache = plan
        return plan
    }

    func frozenViewportLayout(
        for key: ChatFrozenViewportCacheKey,
        build: () -> ChatFrozenViewportLayout
    ) -> ChatFrozenViewportLayout {
        if frozenViewportCacheKey == key, let frozenViewportCache {
            return frozenViewportCache
        }
        let layout = build()
        frozenViewportCacheKey = key
        frozenViewportCache = layout
        return layout
    }

    func settlingAssistantIdForFilter(generationPhase: String?) -> String? {
        guard let reveal = settlingReveal else { return nil }
        if generationPhase == "stopped" || generationPhase == "failed" { return nil }
        return reveal.assistantMessageId
    }

    func captureSettlingReveal(
        streamingText: String?,
        streamingReasoning: String?,
        lastAssistantId: String?
    ) {
        let text = (streamingText ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let reasoning = streamingReasoning?.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty || !(reasoning?.isEmpty ?? true) else {
            settlingReveal = nil
            return
        }
        guard let assistantId = lastAssistantId, !assistantId.isEmpty else {
            settlingReveal = nil
            return
        }
        settlingReveal = SettlingAssistantReveal(
            assistantMessageId: assistantId,
            text: text,
            reasoning: reasoning?.isEmpty == false ? reasoning : nil
        )
    }

    func clearSettlingReveal() {
        settlingReveal = nil
    }

    func clearSettlingIfMatches(_ assistantMessageId: String) {
        if settlingReveal?.assistantMessageId == assistantMessageId {
            settlingReveal = nil
        }
    }

    func recomputeBlocks(
        display: AgentState?,
        surfaceMode: MokunSurfaceMode,
        displayedSessionId: String?,
        keptRedirects: [String: String] = [:],
        highlightMessageId: String?,
        refreshHistoryIsolation: @escaping (_ sessionId: String, _ messages: [StoreMessage]) -> Void,
        clearHighlight: @escaping () -> Void,
        scrollToBottomWith proxy: ScrollViewProxy?,
        pauseAutoFollow: @escaping () -> Void,
        scrollToEnd: @escaping (_ proxy: ScrollViewProxy) -> Void,
        sessionStillDisplayed: @escaping (_ expected: String?) -> Bool
    ) {
        recomputeTask?.cancel()
        let messages = display?.messages ?? []
        let mode = surfaceMode
        let workspaceRoot = display?.workspaceRoot ?? ""
        let sessionIdForBuild = display?.sessionId ?? ""
        let expectedSessionId = displayedSessionId
        let targetMessageId = highlightMessageId
        recomputeTask = Task { [weak self] in
            let worker = Task.detached(priority: .userInitiated) {
                SessionTiming.mark("timeline.build") {
                    let builder = ChatTimelineBuilder(
                        mode: mode,
                        workspaceRoot: workspaceRoot,
                        sessionId: sessionIdForBuild,
                        keptRedirects: keptRedirects,
                        yieldsWhenCancelled: true
                    )
                    let b = builder.build(messages: messages)
                    // A superseded build is discarded by the caller: skip the
                    // index and revision passes it would only throw away.
                    if Task.isCancelled { return (b, false, ChatToolMessageIndex.empty, ChatBlockRevisionIndex.empty) }
                    let h = builder.hasRealContent(b)
                    let toolIndex = ChatToolMessageIndex.build(from: messages)
                    if Task.isCancelled { return (b, h, toolIndex, ChatBlockRevisionIndex.empty) }
                    return (b, h, toolIndex, ChatBlockRevisionIndex.build(from: b))
                }
            }
            let (blocks, hasContent, toolIndex, revisions) = await withTaskCancellationHandler {
                await worker.value
            } onCancel: {
                worker.cancel()
            }
            guard !Task.isCancelled else { return }
            guard sessionStillDisplayed(expectedSessionId) else { return }
            guard let self else { return }
            self.cachedBlocks = blocks
            self.cachedBlocksVersion &+= 1
            self.cachedBlocksSessionId = expectedSessionId
            self.cachedHasRealContent = hasContent
            self.cachedToolIndex = toolIndex
            self.cachedBlockRevisions = revisions
            self.resumeBuildWaiters()
            refreshHistoryIsolation(sessionIdForBuild, messages)
            if let proxy {
                if let msgId = targetMessageId,
                   self.jumpToMessage(
                       msgId,
                       in: blocks,
                       proxy: proxy,
                       pauseAutoFollow: pauseAutoFollow,
                       isStillCurrent: { sessionStillDisplayed(expectedSessionId) }
                   ) {
                    clearHighlight()
                } else {
                    scrollToEnd(proxy)
                }
            }
        }
    }

    /// The id of the view the transcript draws for `messageId` (a row, or a
    /// block inside a turn); nil when no loaded block holds it.
    func blockId(for messageId: String, in blocks: [ChatTimelineItem]) -> String? {
        guard let index = blocks.firstIndex(where: { $0.messageIds.contains(messageId) }) else { return nil }
        return ChatOutlinePlacement.jumpTargetId(forBlockAt: index, in: blocks)
    }

    /// The one jump to a message (outline, find, search, citation, session
    /// open). The whole loaded window is made available, then the anchor plane
    /// scrolls to the visual row's table estimate; the slice mounts the rows
    /// around it and the plane lands the row. A target inside a tall turn is
    /// finished with `scrollTo` once its row has landed. False when no loaded
    /// block holds the message.
    @discardableResult
    func jumpToMessage(
        _ messageId: String,
        in blocks: [ChatTimelineItem],
        proxy: ScrollViewProxy,
        pauseAutoFollow: () -> Void,
        isStillCurrent: @escaping @MainActor () -> Bool
    ) -> Bool {
        guard let target = blockId(for: messageId, in: blocks) else { return false }
        pauseAutoFollow()
        loadedBlockCount = max(loadedBlockCount, blocks.count)
        let table = ChatOutlineRowTable(blocks: blocks, loadedCount: loadedBlockCount)
        guard let rowIndex = table.rowByMessageId[messageId] ?? table.rowById[target] else { return false }
        let rowId = table.itemIds[rowIndex]
        let heights = rowHeights
        let itemCount = table.itemIds.count
        let jump = ChatScrollAnchoring.Jump(rowId: rowId) { [weak self] in
            let heightAtIndex: (Int) -> CGFloat = { index in
                heights.height(for: table.itemIds[index], fallback: table.estimatedHeights[index])
            }
            return ChatScrollAnchoring.JumpEstimate(
                distanceFromBottom: ChatRenderState.rowTopDistanceFromBottom(
                    rowIndex: rowIndex,
                    itemCount: itemCount,
                    heightAtIndex: heightAtIndex,
                    trailingExtent: self?.trailingExtent ?? 0
                ),
                rowHeight: heightAtIndex(rowIndex)
            )
        }
        // A target inside the row needs one more hop once the row has landed.
        var finish: (@MainActor () -> Void)?
        if target != rowId {
            finish = {
                guard isStillCurrent() else { return }
                proxy.scrollTo(target, anchor: .center)
            }
        }
        anchors.jump(to: jump, finish: finish)
        return true
    }

    func resetLayoutViewport() {
        cancelPendingRowHeightCommit()
        olderPaginationArmed = false
        finishOlderPrefetch()
        cancelAllWaiters()
        olderPrefetchConsumedForApproach = false
        rowHeights.removeAll()
        rowHeightEpoch = 0
        anchors.followTail = true
    }

    /// Keep the newest measurements immediately available to viewport math, but
    /// publish one epoch for a burst of layout frames. The quiet timer absorbs
    /// animation frames; the max-wait timer prevents a continuous stream of
    /// measurements from postponing a refresh forever.
    func recordMountedRowHeights(
        _ measurements: [String: CGFloat],
        quietPeriod: Duration = .milliseconds(75),
        maxWait: Duration = .milliseconds(220)
    ) {
        var changed = false
        for (id, height) in measurements where height >= 8 {
            if rowHeights.record(id, height) {
                changed = true
            }
        }
        guard changed else { return }
        scheduleRowHeightCommit(quietPeriod: quietPeriod, maxWait: maxWait)
    }

    private func scheduleRowHeightCommit(quietPeriod: Duration, maxWait: Duration) {
        if !rowHeightCommitPending {
            rowHeightCommitPending = true
            rowHeightCommitGeneration &+= 1
            let generation = rowHeightCommitGeneration
            rowHeightMaxWaitCommitTask = Task { @MainActor [weak self] in
                try? await Task.sleep(for: maxWait)
                guard !Task.isCancelled else { return }
                self?.commitRowHeightChanges(generation: generation)
            }
        }

        rowHeightQuietCommitTask?.cancel()
        let generation = rowHeightCommitGeneration
        rowHeightQuietCommitTask = Task { @MainActor [weak self] in
            try? await Task.sleep(for: quietPeriod)
            guard !Task.isCancelled else { return }
            self?.commitRowHeightChanges(generation: generation)
        }
    }

    private func commitRowHeightChanges(generation: Int) {
        guard rowHeightCommitPending, generation == rowHeightCommitGeneration else { return }
        rowHeightCommitPending = false
        rowHeightQuietCommitTask?.cancel()
        rowHeightQuietCommitTask = nil
        rowHeightMaxWaitCommitTask?.cancel()
        rowHeightMaxWaitCommitTask = nil

        var transaction = Transaction()
        transaction.disablesAnimations = true
        withTransaction(transaction) {
            rowHeightEpoch &+= 1
        }
    }

    private func cancelPendingRowHeightCommit() {
        rowHeightCommitGeneration &+= 1
        rowHeightCommitPending = false
        rowHeightQuietCommitTask?.cancel()
        rowHeightQuietCommitTask = nil
        rowHeightMaxWaitCommitTask?.cancel()
        rowHeightMaxWaitCommitTask = nil
    }

    func expandLoadedBlockCount(totalHint: Int) {
        loadedBlockCount = ChatRenderState.expandedCount(
            current: loadedBlockCount,
            increment: 60,
            total: max(loadedBlockCount + 60, totalHint)
        )
    }
}
