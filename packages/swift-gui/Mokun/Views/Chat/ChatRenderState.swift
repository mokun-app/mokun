import CoreGraphics
import Foundation

enum ChatRenderState {
    static func shouldResumeAutoScroll(
        distanceFromBottom: CGFloat,
        resumeThreshold: CGFloat
    ) -> Bool {
        distanceFromBottom <= resumeThreshold
    }

    /// First-scroll must not immediately re-pin the tail: clip distance still
    /// reads ~0 until the user has actually left the bottom.
    static func shouldResumeAutoScroll(
        distanceFromBottom: CGFloat,
        resumeThreshold: CGFloat,
        hasLeftBottom: Bool
    ) -> Bool {
        hasLeftBottom && shouldResumeAutoScroll(
            distanceFromBottom: distanceFromBottom,
            resumeThreshold: resumeThreshold
        )
    }

    static func hasLeftAutoFollowBottom(
        distanceFromBottom: CGFloat,
        leaveThreshold: CGFloat
    ) -> Bool {
        hasLeftAutoFollowBottom(
            distanceFromBottom: distanceFromBottom,
            leaveThreshold: leaveThreshold,
            hasObservedTail: true
        )
    }

    /// SwiftUI may report offset 0 (document start) before `defaultScrollAnchor`
    /// pins the tail — ignore "left the bottom" until the clip has actually been
    /// at the tail once this session.
    static func hasObservedFollowTail(
        distanceFromBottom: CGFloat,
        resumeThreshold: CGFloat
    ) -> Bool {
        distanceFromBottom <= resumeThreshold
    }

    static func hasLeftAutoFollowBottom(
        distanceFromBottom: CGFloat,
        leaveThreshold: CGFloat,
        hasObservedTail: Bool
    ) -> Bool {
        guard hasObservedTail else { return false }
        return distanceFromBottom > leaveThreshold
    }

    static func messagesRevision(sessionId: String, messages: [StoreMessage]) -> String {
        var tail = Hasher()
        for message in messages.suffix(18) { tail.combine(messageRevisionToken(message)) }

        return [
            sessionId,
            String(messages.count),
            messages.first?.id ?? "",
            messages.last?.id ?? "",
            String(messages.last?.text.utf8.count ?? 0),
            String(tail.finalize())
        ].joined(separator: "#")
    }

    /// UTF-8 sample hashed from each end of a long text.
    static let textFingerprintSampleBytes = 256

    /// Bounded change fingerprint of a message-sized text: the UTF-8 byte count
    /// plus a hash of the first and last `textFingerprintSampleBytes` bytes, so
    /// the cost is independent of the text length. Appends, truncations and
    /// edits at either end change it; a same-length edit strictly inside the
    /// middle of a long text is not seen here (`RevisionTextDepth.full` is).
    static func textFingerprint(_ text: String) -> String {
        let bytes = text.utf8
        var hasher = Hasher()
        for byte in bytes.prefix(textFingerprintSampleBytes) { hasher.combine(byte) }
        for byte in bytes.suffix(textFingerprintSampleBytes) { hasher.combine(byte) }
        return "\(bytes.count).\(hasher.finalize())"
    }

    /// How much of a long text a revision reads. `sampled` costs the same for
    /// any length (the main-thread transcript paths); `full` reads every byte,
    /// for the revisions the off-main block rebuild computes.
    enum RevisionTextDepth { case sampled, full }

    /// Identity of everything a row can paint from one message. A field that
    /// paints but is missing here leaves its row stale.
    static func messageRevisionToken(_ message: StoreMessage) -> Int {
        var hasher = Hasher()
        combineRevision(of: message, depth: .sampled, into: &hasher)
        return hasher.finalize()
    }

    static func combineRevision(
        of message: StoreMessage,
        depth: RevisionTextDepth,
        into hasher: inout Hasher
    ) {
        func text(_ value: String?) {
            let value = value ?? ""
            switch depth {
            case .sampled: hasher.combine(textFingerprint(value))
            case .full: hasher.combine(value)
            }
        }
        hasher.combine(message.id)
        hasher.combine(message.order)
        hasher.combine(message.createdAt)
        hasher.combine(message.role.rawValue)
        text(message.text)
        text(message.reasoning)
        hasher.combine(message.reasoningDeferred == true)
        hasher.combine(message.textDeferred == true)
        hasher.combine(message.planApproval == true ? message.planSteps ?? [] : nil)
        hasher.combine(message.toolName)
        hasher.combine(message.toolCallId)
        hasher.combine(message.isError == true)
        hasher.combine(message.agentId)
        hasher.combine(message.checkpointRunId)
        hasher.combine(message.actions)
        hasher.combine(message.audience?.rawValue)
        hasher.combine(message.noticeKind)
        hasher.combine(message.noticeArgs)
        hasher.combine(message.toolOutcome)
        hasher.combine(message.subAgentRun)
        hasher.combine(message.compaction)
        hasher.combine(message.talk)
        hasher.combine(message.fromSession)
        hasher.combine(message.pullRequestNews)
        for call in message.toolCalls ?? [] {
            hasher.combine(call.id)
            hasher.combine(call.function.name)
            text(call.function.arguments)
        }
        hasher.combine(message.attachmentPaths)
        hasher.combine(message.documentAttachments?.map(\.id))
        hasher.combine(message.citations)
        // An answer arrives as an in-place patch of the same message.
        hasher.combine(message.inlineWidget)
        // Attaching these must move the revision, or finished rails vanish after the live chrome clears.
        hasher.combine(message.presentation)
        hasher.combine(message.turnPresentation)
    }

    /// The footer rule: every turn-final assistant message keeps its actions row
    /// (that's where the model stopped). Only the newest one hides it while a
    /// generation is still running, so a settling/streaming reply never shows
    /// premature actions — finished older turns are unaffected.
    static func assistantFooterVisible(
        blockId: String,
        turnFinalAssistantIds: Set<String>,
        latestAssistantId: String?,
        canShowAssistantFooter: Bool
    ) -> Bool {
        guard turnFinalAssistantIds.contains(blockId) else { return false }
        return blockId != latestAssistantId || canShowAssistantFooter
    }

    /// What the plan decides about one frozen row beyond its content: its
    /// position and which of its blocks carry the assistant footer.
    static func frozenRowFlags(
        item: ChatVisualTimelineItem,
        isFirst: Bool,
        plan: ChatVisualTimelinePlan
    ) -> ChatFrozenRowFlags {
        ChatFrozenRowFlags(
            isFirst: isFirst,
            footerBlockIds: orderedTimelineBlocks(item).map(\.id).filter {
                assistantFooterVisible(
                    blockId: $0,
                    turnFinalAssistantIds: plan.turnFinalAssistantIds,
                    latestAssistantId: plan.latestAssistantId,
                    canShowAssistantFooter: plan.canShowAssistantFooter
                )
            }
        )
    }

    static func frozenRowRenderKey(
        item: ChatVisualTimelineItem,
        revisions: ChatBlockRevisionIndex,
        flags: ChatFrozenRowFlags,
        shared: ChatHistoryRenderKey
    ) -> ChatFrozenRowRenderKey {
        ChatFrozenRowRenderKey(
            itemId: item.id,
            itemRevision: revisions.revision(for: item),
            flags: flags,
            shared: shared
        )
    }

    // MARK: - Layout viewport
    //
    // Wire + `windowedBlocks` bound *data*. This slice bounds *laid-out views*.
    // Offscreen rows are spacers; only start..<(start+count) mount SwiftUI bodies.
    // Do not replace this with LazyVStack — unknown heights blanked the scroll.

    static let viewportOverscan: CGFloat = 800
    static let viewportFallbackCount = 14
    /// Grain of the clip metrics the transcript body observes. Every step
    /// re-evaluates the whole chat screen, so it is as coarse as the mounted
    /// window allows: clip distance, trailing extent and slice offset each
    /// round by half a step, and together stay well inside `viewportOverscan`.
    static let viewportQuantize: CGFloat = 160
    /// Clip distance from the document bottom that still counts as the tail.
    static let followTailThreshold: CGFloat = 12
    /// Floor for "how many rows to mount so the viewport cannot show spacer
    /// void". Hidden-row estimates run high (collapsed thinking vs expanded
    /// cache); using them alone mounted ~3 tall guesses that laid out as ~3
    /// short rows and left empty scroll above the latest turn. A measured row
    /// is a fact, not a guess: it counts for as many floor rows as it fills
    /// (`viewportFillCredit`), so tall measured turns do not drag a screenful
    /// of offscreen neighbours into the mounted slice.
    static let viewportMinimumRowHeight: CGFloat = 44
    static let viewportMinExtraRows = 6
    /// Larger than any loaded-window height so `viewportSlice` clamps to `maxOffset`
    /// (latest rows). Used while auto-following — session open/switch must not feed
    /// offset 0 or the slice mounts the *start* of the 80-block window.
    static let sessionOpenScrollOffset: CGFloat = 10_000_000

    static func estimatedHeight(for item: ChatVisualTimelineItem) -> CGFloat {
        switch item {
        case .single(let block):
            switch block {
            case .user: return 82
            case .assistant: return 160
            case .workActivity: return 56
            case .subAgent: return 64
            case .system: return 40
            case .outline(let row): return row.estimatedHeight
            }
        case .conversationTurn:
            // Collapsed Cursor rail + answer — not expanded reasoning (480).
            return 96
        }
    }

    /// Observed UI state mirrors raw clip metrics at this grain only, so a
    /// scroll does not re-evaluate the transcript body on every frame.
    static func viewportBucket(_ value: CGFloat) -> CGFloat {
        (max(0, value) / viewportQuantize).rounded() * viewportQuantize
    }

    static func viewportMinRowCount(visibleHeight: CGFloat) -> Int {
        let visible = max(visibleHeight, 0)
        if visible <= 0 { return viewportFallbackCount }
        let fillRows = Int(ceil(visible / viewportMinimumRowHeight))
        return max(viewportFallbackCount, fillRows + viewportMinExtraRows)
    }

    /// Floor rows one mounted row stands for: an unmeasured row may lay out
    /// at the collapsed minimum, a measured one fills what it measured.
    static func viewportFillCredit(height: CGFloat, measured: Bool) -> CGFloat {
        measured ? max(1, height / viewportMinimumRowHeight) : 1
    }

    /// Grow the slice so a screen of short (collapsed) rows still fills.
    /// Prefer pulling earlier rows so the latest turn stays pinned at the end.
    static func expandViewportRange(
        start: Int,
        last: Int,
        itemCount: Int,
        minRowCount: Int,
        rowCredit: (Int) -> CGFloat = { _ in 1 }
    ) -> (start: Int, last: Int) {
        guard itemCount > 0 else { return (0, -1) }
        var start = min(max(0, start), itemCount - 1)
        var last = min(max(start, last), itemCount - 1)
        let needed = CGFloat(min(itemCount, max(1, minRowCount)))
        var credit = (start...last).reduce(CGFloat(0)) { $0 + rowCredit($1) }
        while credit < needed {
            if start > 0 {
                start -= 1
                credit += rowCredit(start)
            } else if last < itemCount - 1 {
                last += 1
                credit += rowCredit(last)
            } else {
                break
            }
        }
        return (start, last)
    }

    /// The tail is mounted while following; browsing mounts whatever the clip
    /// geometry says — the scroll anchor plane keeps the clip stationary when
    /// rows above it change height.
    static func frozenLayoutSlice(
        itemCount: Int,
        heightAtIndex: (Int) -> CGFloat,
        isMeasured: (Int) -> Bool = { _ in false },
        visibleHeight: CGFloat,
        followingLatest: Bool,
        documentTopOffset: CGFloat,
        overscan: CGFloat = viewportOverscan,
        distanceFromBottom: CGFloat? = nil,
        trailingExtent: CGFloat = 0
    ) -> ChatTimelineViewportSlice {
        if itemCount <= 0 { return .empty }
        return viewportSlice(
            itemCount: itemCount,
            heightAtIndex: heightAtIndex,
            isMeasured: isMeasured,
            scrollOffset: documentTopOffset,
            visibleHeight: visibleHeight,
            overscan: overscan,
            followingLatest: followingLatest,
            distanceFromBottom: followingLatest ? nil : distanceFromBottom,
            trailingExtent: trailingExtent
        )
    }

    /// Distance from the top of row `rowIndex` to the document bottom, from the
    /// same height table `viewportSlice` reads. A clip that puts this row's top
    /// `o` below the clip top reads a slice offset of `rowTop - o` in the
    /// slice's own row coordinates (`viewportDocumentOffset` takes the live
    /// `trailingExtent` off the clip's distance), so the row is mounted by
    /// construction whatever else the document holds above or below the rows.
    static func rowTopDistanceFromBottom(
        rowIndex: Int,
        itemCount: Int,
        heightAtIndex: (Int) -> CGFloat,
        trailingExtent: CGFloat
    ) -> CGFloat {
        var below = max(0, trailingExtent)
        for index in max(0, rowIndex)..<max(max(0, rowIndex), itemCount) {
            below += max(1, heightAtIndex(index))
        }
        return below
    }

    static func viewportSlice(
        itemCount: Int,
        heightAtIndex: (Int) -> CGFloat,
        isMeasured: (Int) -> Bool = { _ in false },
        scrollOffset: CGFloat,
        visibleHeight: CGFloat,
        overscan: CGFloat = viewportOverscan,
        followingLatest: Bool = false,
        distanceFromBottom: CGFloat? = nil,
        trailingExtent: CGFloat = 0
    ) -> ChatTimelineViewportSlice {
        guard itemCount > 0 else { return .empty }

        var heights = [CGFloat](repeating: 0, count: itemCount)
        var total: CGFloat = 0
        for index in 0..<itemCount {
            let height = max(1, heightAtIndex(index))
            heights[index] = height
            total += height
        }

        if itemCount <= viewportFallbackCount {
            return ChatTimelineViewportSlice(start: 0, count: itemCount, topSpacer: 0, bottomSpacer: 0)
        }

        let safeVisible = max(0, visibleHeight)
        if safeVisible <= 0 {
            let count = min(itemCount, viewportFallbackCount)
            if followingLatest {
                let start = itemCount - count
                let top = heights.prefix(start).reduce(0, +)
                return ChatTimelineViewportSlice(
                    start: start,
                    count: count,
                    topSpacer: top,
                    bottomSpacer: 0
                )
            }
            // Browse with unknown clip height must still follow the document
            // offset — a 0 container height would freeze the tail window and
            // turn every earlier row into a spacer void (long-session scroll).
            let resolved = viewportDocumentOffset(
                followingLatest: false,
                reported: scrollOffset,
                distanceFromBottom: distanceFromBottom,
                totalHeight: total,
                visibleHeight: 0,
                trailingExtent: trailingExtent
            )
            var accumulated: CGFloat = 0
            var first = 0
            for index in 0..<itemCount {
                let next = accumulated + heights[index]
                if next > resolved {
                    first = index
                    break
                }
                accumulated = next
                first = index
            }
            let start = min(first, max(0, itemCount - count))
            let top = heights.prefix(start).reduce(0, +)
            let bottom = heights.suffix(itemCount - (start + count)).reduce(0, +)
            return ChatTimelineViewportSlice(
                start: start,
                count: count,
                topSpacer: top,
                bottomSpacer: bottom
            )
        }

        if total <= safeVisible + overscan {
            return ChatTimelineViewportSlice(start: 0, count: itemCount, topSpacer: 0, bottomSpacer: 0)
        }

        let resolved = viewportDocumentOffset(
            followingLatest: followingLatest,
            reported: scrollOffset,
            distanceFromBottom: distanceFromBottom,
            totalHeight: total,
            visibleHeight: safeVisible,
            trailingExtent: trailingExtent
        )
        let maxOffset = max(0, total - safeVisible)
        let offset = min(maxOffset, viewportBucket(resolved))
        let windowStart = offset - overscan
        let windowEnd = offset + safeVisible + overscan

        var accumulated: CGFloat = 0
        var first = 0
        for index in 0..<itemCount {
            let next = accumulated + heights[index]
            if next > windowStart {
                first = index
                break
            }
            accumulated = next
            first = index
        }

        var last = first
        accumulated = 0
        for index in 0..<itemCount {
            if accumulated < windowEnd {
                last = index
            }
            accumulated += heights[index]
        }
        last = min(itemCount - 1, max(last, first))

        let minRows = viewportMinRowCount(visibleHeight: safeVisible)
        let expanded = expandViewportRange(
            start: first,
            last: last,
            itemCount: itemCount,
            minRowCount: minRows,
            rowCredit: { viewportFillCredit(height: heights[$0], measured: isMeasured($0)) }
        )
        let start = expanded.start
        let count = expanded.last - expanded.start + 1
        let topSpacer = heights.prefix(start).reduce(0, +)
        let bottomSpacer = heights.suffix(itemCount - (start + count)).reduce(0, +)
        return ChatTimelineViewportSlice(
            start: start,
            count: count,
            topSpacer: topSpacer,
            bottomSpacer: bottomSpacer
        )
    }
}

struct ChatTimelineViewportSlice: Equatable {
    let start: Int
    let count: Int
    let topSpacer: CGFloat
    let bottomSpacer: CGFloat

    static let empty = ChatTimelineViewportSlice(start: 0, count: 0, topSpacer: 0, bottomSpacer: 0)

    var range: Range<Int> {
        start..<(start + max(0, count))
    }

    var coversAll: Bool { topSpacer == 0 && bottomSpacer == 0 && count > 0 }
}

/// Measured row heights. Not Observable — layout must not invalidate history rows.
final class ChatRowHeightCache: @unchecked Sendable {
    private var heights: [String: CGFloat] = [:]
    private let lock = NSLock()

    func height(for id: String, fallback: CGFloat) -> CGFloat {
        lock.lock()
        defer { lock.unlock() }
        return heights[id] ?? fallback
    }

    func isMeasured(_ id: String) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        return heights[id] != nil
    }

    @discardableResult
    func record(_ id: String, _ height: CGFloat) -> Bool {
        let rounded = max(1, height.rounded())
        lock.lock()
        defer { lock.unlock() }
        if let previous = heights[id], abs(previous - rounded) < 1 { return false }
        heights[id] = rounded
        return true
    }

    func removeAll() {
        lock.lock()
        heights.removeAll(keepingCapacity: true)
        lock.unlock()
    }
}
