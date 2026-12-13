import CoreGraphics
import Foundation

extension ChatRenderState {
    /// Sentinel pagination — `onAppear` is one-shot while the row stays mounted,
    /// so the task restarts (`olderPaginationTaskId`) until `.done`. Expand the
    /// local UI window before hitting the wire.
    enum OlderPageAction: Equatable {
        case expandUIWindow
        case fetchOlderWire
        case done
    }

    /// Near the document start after the user has left the tail. Keep this as
    /// the immediate-page threshold; viewport-sized prefetch is a separate,
    /// one-shot action so the pagination loop cannot drain multiple pages.
    static let documentTopArmThreshold: CGFloat = 64

    static func shouldPrefetchOlderPage(
        documentTopOffset: CGFloat,
        visibleHeight: CGFloat,
        hasLeftBottom: Bool,
        userHasScrolledUp: Bool
    ) -> Bool {
        guard hasLeftBottom, userHasScrolledUp else { return false }
        let viewport = max(0, visibleHeight)
        guard viewport > 0 else { return false }
        let prefetchDistance = min(max(viewport * 1.5, 64), 1_600)
        return documentTopOffset > documentTopArmThreshold
            && documentTopOffset <= prefetchDistance
    }

    static func shouldStartOlderPrefetch(
        eligible: Bool,
        alreadyPrefetchedForCurrentApproach: Bool
    ) -> Bool {
        eligible && !alreadyPrefetchedForCurrentApproach
    }

    static func windowedBlocks(_ blocks: [ChatTimelineItem], loadedCount: Int) -> [ChatTimelineItem] {
        Array(blocks.suffix(max(0, loadedCount)))
    }

    static func hasEarlierBlocks(_ blocks: [ChatTimelineItem], loadedCount: Int) -> Bool {
        blocks.count > max(0, loadedCount)
    }

    static func expandedCount(current: Int, increment: Int, total: Int) -> Int {
        min(total, max(0, current) + max(0, increment))
    }

    /// Normalize flipped and unflipped AppKit clips before windowing or
    /// arming older-message pagination.
    static func documentTopScrollOffset(
        visibleRect: CGRect,
        documentHeight: CGFloat,
        isFlipped: Bool
    ) -> CGFloat {
        let visibleHeight = max(0, visibleRect.height)
        let maxOffset = max(0, documentHeight - visibleHeight)
        if isFlipped {
            return min(maxOffset, max(0, visibleRect.minY))
        }
        return min(maxOffset, max(0, documentHeight - visibleRect.maxY))
    }

    static func distanceFromDocumentBottom(
        visibleRect: CGRect,
        documentHeight: CGFloat,
        isFlipped: Bool
    ) -> CGFloat {
        let maxOffset = max(0, documentHeight - max(0, visibleRect.height))
        let top = documentTopScrollOffset(
            visibleRect: visibleRect,
            documentHeight: documentHeight,
            isFlipped: isFlipped
        )
        return max(0, maxOffset - top)
    }

    /// The bottom distance is the browse-position owner once the user has
    /// left the tail; the clip offset is only a fallback. `totalHeight` is the
    /// frozen rows only, while the clip's distance runs to the bottom of the
    /// whole document: the measured `trailingExtent` (live turn, streaming
    /// row) below the frozen rows is taken off it, or a tall live turn would
    /// slide the window up and away from the clip.
    static func viewportDocumentOffset(
        followingLatest: Bool,
        reported: CGFloat,
        distanceFromBottom: CGFloat?,
        totalHeight: CGFloat,
        visibleHeight: CGFloat,
        trailingExtent: CGFloat = 0
    ) -> CGFloat {
        let maxOffset = max(0, totalHeight - max(0, visibleHeight))
        if maxOffset == 0 { return 0 }
        if followingLatest { return maxOffset }
        if let distanceFromBottom {
            let belowFrozen = max(0, distanceFromBottom - max(0, trailingExtent))
            return min(maxOffset, max(0, maxOffset - belowFrozen))
        }
        return min(maxOffset, max(0, reported))
    }

    static func effectiveViewportScrollOffset(
        reported: CGFloat,
        followingLatest: Bool
    ) -> CGFloat {
        followingLatest ? sessionOpenScrollOffset : reported
    }

    /// Document start, but only after clip has left the tail this session.
    /// Offset 0 before the first bottom pin is layout, not "load older".
    static func isAtDocumentTop(
        documentTopOffset: CGFloat,
        hasLeftBottom: Bool
    ) -> Bool {
        guard hasLeftBottom else { return false }
        return documentTopOffset <= documentTopArmThreshold
    }

    /// Browse intent at the document start. The sentinel probe is extra
    /// confirmation — it is not required. Zero-size probes and a missing
    /// NSScrollView ancestor fail closed without skipping the fetch.
    /// Stay armed while a fetch is in flight so prepend cannot cancel the task.
    static func olderPaginationArmed(
        userHasScrolledUp: Bool,
        topSentinelVisible: Bool,
        isLoadingOlder: Bool,
        prefetchInFlight: Bool = false,
        atDocumentTop: Bool = false
    ) -> Bool {
        guard userHasScrolledUp, !prefetchInFlight else { return false }
        if topSentinelVisible || atDocumentTop { return true }
        return isLoadingOlder
    }

    /// `.task(id:)` must restart when the wire flag flips true while the user
    /// is already at the top — otherwise the task already returned `.done`. The
    /// last page flips it false mid-fetch; holding the id while a fetch is in
    /// flight keeps that flip from cancelling the fetch. The window size restarts
    /// the task after each prepend, once the layout pass (and the anchor plane)
    /// has moved the clip.
    static func olderPaginationTaskId(
        armed: Bool,
        olderAvailable: Bool,
        fetchInFlight: Bool = false,
        prefetchCompletionEpoch: Int = 0,
        loadedCount: Int = 0
    ) -> String {
        let available = olderAvailable || fetchInFlight
        return "\(armed ? 1 : 0):\(available ? 1 : 0):\(prefetchCompletionEpoch):\(loadedCount)"
    }

    static func olderPageAction(
        hasEarlierBlocks: Bool,
        olderAvailable: Bool,
        loadedCount: Int,
        totalBlocks: Int
    ) -> OlderPageAction {
        if hasEarlierBlocks {
            let next = expandedCount(current: loadedCount, increment: 60, total: totalBlocks)
            if next > loadedCount { return .expandUIWindow }
        }
        if olderAvailable { return .fetchOlderWire }
        return .done
    }

    /// What a loop that pages older wire rows in until `wanted` fails does next.
    enum OlderLoopStep: Equatable {
        case fetch
        /// Another fetch holds the older-page guard; wait for it, then decide again.
        case awaitInFlight
        case stop
    }

    static func olderLoopStep(
        wanted: Bool,
        olderAvailable: Bool,
        pagesMerged: Int,
        maxPages: Int?,
        fetchInFlight: Bool
    ) -> OlderLoopStep {
        guard wanted, olderAvailable else { return .stop }
        if let maxPages, pagesMerged >= maxPages { return .stop }
        return fetchInFlight ? .awaitInFlight : .fetch
    }

    static func blocksContainAny(_ blocks: [ChatTimelineItem], ids: Set<String>) -> Bool {
        guard !ids.isEmpty else { return false }
        return blocks.contains { item in
            item.messageIds.contains(where: ids.contains)
        }
    }
}
