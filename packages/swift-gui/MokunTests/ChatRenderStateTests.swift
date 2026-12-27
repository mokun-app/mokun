import MokunGUIKit
import SwiftUI
import XCTest
@testable import Mokun

final class ChatRenderStateTests: XCTestCase {
    func testAutoScrollDoesNotResumeUntilTheUserHasLeftTheBottom() {
        XCTAssertFalse(
            ChatRenderState.shouldResumeAutoScroll(
                distanceFromBottom: 0,
                resumeThreshold: 12,
                hasLeftBottom: false
            )
        )
        XCTAssertTrue(
            ChatRenderState.shouldResumeAutoScroll(
                distanceFromBottom: 0,
                resumeThreshold: 12,
                hasLeftBottom: true
            )
        )
        XCTAssertTrue(ChatRenderState.hasLeftAutoFollowBottom(distanceFromBottom: 40, leaveThreshold: 24))
        XCTAssertFalse(ChatRenderState.hasLeftAutoFollowBottom(distanceFromBottom: 8, leaveThreshold: 24))
        XCTAssertFalse(
            ChatRenderState.hasLeftAutoFollowBottom(
                distanceFromBottom: 400,
                leaveThreshold: 24,
                hasObservedTail: false
            )
        )
        XCTAssertTrue(
            ChatRenderState.hasLeftAutoFollowBottom(
                distanceFromBottom: 400,
                leaveThreshold: 24,
                hasObservedTail: true
            )
        )
        XCTAssertTrue(
            ChatRenderState.hasObservedFollowTail(distanceFromBottom: 0, resumeThreshold: 12)
        )
        XCTAssertFalse(
            ChatRenderState.hasObservedFollowTail(distanceFromBottom: 80, resumeThreshold: 12)
        )
        XCTAssertTrue(
            ChatRenderState.shouldResumeAutoScroll(
                distanceFromBottom: 0,
                resumeThreshold: 12,
                hasLeftBottom: true
            )
        )
    }

    func testOnlyAPhaseLessMomentumFreeWheelEventIsADiscreteWheelStep() throws {
        func wheelEvent(momentumPhase: Int64) throws -> NSEvent {
            let cgEvent = try XCTUnwrap(CGEvent(
                scrollWheelEvent2Source: nil, units: .line, wheelCount: 1, wheel1: -3, wheel2: 0, wheel3: 0
            ))
            cgEvent.setIntegerValueField(.scrollWheelEventMomentumPhase, value: momentumPhase)
            return try XCTUnwrap(NSEvent(cgEvent: cgEvent))
        }

        XCTAssertTrue(ChatScrollClip.isDiscreteWheelStep(try wheelEvent(momentumPhase: 0)))
        XCTAssertFalse(ChatScrollClip.isDiscreteWheelStep(try wheelEvent(momentumPhase: 2)))
        XCTAssertFalse(ChatScrollClip.isDiscreteWheelStep(nil))
    }

    func testMessagesRevisionChangesWhenCappedTailChangesButCountIsStable() {
        let first = (0..<30).map { index in
            message(id: "m\(index)", order: index, role: index.isMultiple(of: 2) ? .user : .assistant, text: "message \(index)")
        }
        let second = Array(first.dropFirst()) + [
            message(id: "m30", order: 30, role: .assistant, text: "new tail")
        ]

        let firstRevision = ChatRenderState.messagesRevision(sessionId: "s1", messages: first)
        let secondRevision = ChatRenderState.messagesRevision(sessionId: "s1", messages: second)

        XCTAssertEqual(first.count, second.count)
        XCTAssertNotEqual(firstRevision, secondRevision)
    }

    func testMessagesRevisionChangesWhenSameLengthTextChanges() {
        let first = [
            message(id: "a1", order: 0, role: .assistant, text: "abc")
        ]
        let second = [
            message(id: "a1", order: 0, role: .assistant, text: "xyz")
        ]

        XCTAssertNotEqual(
            ChatRenderState.messagesRevision(sessionId: "s1", messages: first),
            ChatRenderState.messagesRevision(sessionId: "s1", messages: second)
        )
    }

    func testTextFingerprintIsStableAndSeesEditsAtEitherEndOfALongText() {
        let middle = String(repeating: "m", count: 2_000_000)
        let text = "head-" + middle + "-tail"
        XCTAssertEqual(ChatRenderState.textFingerprint(text), ChatRenderState.textFingerprint(text))
        XCTAssertNotEqual(
            ChatRenderState.textFingerprint(text),
            ChatRenderState.textFingerprint(text + "!")
        )
        XCTAssertNotEqual(
            ChatRenderState.textFingerprint(text),
            ChatRenderState.textFingerprint("HEAD-" + middle + "-tail")
        )
        XCTAssertNotEqual(
            ChatRenderState.textFingerprint(text),
            ChatRenderState.textFingerprint("head-" + middle + "-TAIL")
        )
        XCTAssertNotEqual(
            ChatRenderState.textFingerprint(text),
            ChatRenderState.textFingerprint("x" + text)
        )
    }

    func testTextFingerprintCoversEveryByteOfAShortText() {
        let short = String(repeating: "a", count: 500)
        var edited = short
        edited.replaceSubrange(
            edited.index(edited.startIndex, offsetBy: 250)...edited.index(edited.startIndex, offsetBy: 250),
            with: "b"
        )
        XCTAssertNotEqual(ChatRenderState.textFingerprint(short), ChatRenderState.textFingerprint(edited))
        XCTAssertNotEqual(ChatRenderState.textFingerprint(""), ChatRenderState.textFingerprint("a"))
    }

    func testMessagesRevisionChangesWhenALongTextChangesOnlyAtItsEnd() {
        let body = String(repeating: "line of streamed prose\n", count: 40_000)
        let first = [message(id: "a1", order: 0, role: .assistant, text: body + "done.")]
        let same = [message(id: "a1", order: 0, role: .assistant, text: body + "done.")]
        let edited = [message(id: "a1", order: 0, role: .assistant, text: body + "dine.")]

        XCTAssertEqual(
            ChatRenderState.messagesRevision(sessionId: "s1", messages: first),
            ChatRenderState.messagesRevision(sessionId: "s1", messages: same)
        )
        XCTAssertNotEqual(
            ChatRenderState.messagesRevision(sessionId: "s1", messages: first),
            ChatRenderState.messagesRevision(sessionId: "s1", messages: edited)
        )
    }

    func testMessagesRevisionChangesWhenOnlyThePlanApprovalMarkerFlips() {
        let plain = message(id: "a1", order: 0, role: .assistant, text: "Plan: split it")
        var marked = plain
        marked.planApproval = true

        XCTAssertNotEqual(
            ChatRenderState.messagesRevision(sessionId: "s1", messages: [plain]),
            ChatRenderState.messagesRevision(sessionId: "s1", messages: [marked])
        )
    }

    func testViewportSliceRendersEverythingWhenShort() {
        let slice = ChatRenderState.viewportSlice(
            itemCount: 8,
            heightAtIndex: { _ in 100 },
            scrollOffset: 0,
            visibleHeight: 400
        )
        XCTAssertEqual(slice.start, 0)
        XCTAssertEqual(slice.count, 8)
        XCTAssertEqual(slice.topSpacer, 0)
        XCTAssertEqual(slice.bottomSpacer, 0)
        XCTAssertTrue(slice.coversAll)
    }

    func testViewportSliceUsesBottomFallbackWhenVisibleHeightUnknown() {
        let slice = ChatRenderState.viewportSlice(
            itemCount: 40,
            heightAtIndex: { _ in 100 },
            scrollOffset: 0,
            visibleHeight: 0,
            followingLatest: true
        )
        XCTAssertEqual(slice.count, ChatRenderState.viewportFallbackCount)
        XCTAssertEqual(slice.start, 40 - ChatRenderState.viewportFallbackCount)
        XCTAssertEqual(slice.bottomSpacer, 0)
        XCTAssertEqual(slice.topSpacer, CGFloat(slice.start) * 100)
    }

    func testViewportSliceUnknownHeightWhileBrowsingFollowsOffsetNotTail() {
        let slice = ChatRenderState.viewportSlice(
            itemCount: 40,
            heightAtIndex: { _ in 100 },
            scrollOffset: 0,
            visibleHeight: 0,
            followingLatest: false
        )
        XCTAssertEqual(slice.start, 0)
        XCTAssertEqual(slice.topSpacer, 0)
        XCTAssertEqual(slice.count, ChatRenderState.viewportFallbackCount)
        XCTAssertGreaterThan(slice.bottomSpacer, 0)
    }

    func testViewportSliceSpacersMatchHiddenRows() {
        let heights: [CGFloat] = Array(repeating: 50, count: 40)
        let slice = ChatRenderState.viewportSlice(
            itemCount: heights.count,
            heightAtIndex: { heights[$0] },
            scrollOffset: 600,
            visibleHeight: 400,
            overscan: 100
        )
        XCTAssertFalse(slice.coversAll)
        XCTAssertGreaterThan(slice.count, 0)
        XCTAssertLessThan(slice.count, heights.count)
        let visibleHeight = heights[slice.range].reduce(0, +)
        XCTAssertEqual(slice.topSpacer + visibleHeight + slice.bottomSpacer, 50 * 40, accuracy: 0.5)
        XCTAssertEqual(slice.range.count, slice.count)
    }

    func testViewportSliceAtTopIncludesLeadingRows() {
        let slice = ChatRenderState.viewportSlice(
            itemCount: 30,
            heightAtIndex: { _ in 80 },
            scrollOffset: 0,
            visibleHeight: 320,
            overscan: 80
        )
        XCTAssertEqual(slice.start, 0)
        XCTAssertEqual(slice.topSpacer, 0)
        XCTAssertGreaterThan(slice.bottomSpacer, 0)
    }

    func testViewportSliceAtBottomIncludesTrailingRows() {
        let itemCount = 30
        let row: CGFloat = 80
        let visible: CGFloat = 320
        let total = CGFloat(itemCount) * row
        let slice = ChatRenderState.viewportSlice(
            itemCount: itemCount,
            heightAtIndex: { _ in row },
            scrollOffset: total - visible,
            visibleHeight: visible,
            overscan: 80
        )
        XCTAssertEqual(slice.start + slice.count, itemCount)
        XCTAssertEqual(slice.bottomSpacer, 0)
        XCTAssertGreaterThan(slice.topSpacer, 0)
    }

    func testViewportSliceEmpty() {
        let slice = ChatRenderState.viewportSlice(
            itemCount: 0,
            heightAtIndex: { _ in 10 },
            scrollOffset: 0,
            visibleHeight: 400
        )
        XCTAssertEqual(slice, .empty)
    }

    func testEffectiveViewportScrollOffsetPinsToEndWhileFollowingLatest() {
        XCTAssertEqual(
            ChatRenderState.effectiveViewportScrollOffset(reported: 0, followingLatest: true),
            ChatRenderState.sessionOpenScrollOffset
        )
        XCTAssertEqual(
            ChatRenderState.effectiveViewportScrollOffset(reported: 240, followingLatest: false),
            240
        )
    }

    func testViewportDocumentOffsetPrefersSentinelOverClipOrigin() {
        let total: CGFloat = 8_000
        let visible: CGFloat = 700
        let maxOffset = total - visible
        XCTAssertEqual(
            ChatRenderState.viewportDocumentOffset(
                followingLatest: false,
                reported: 0,
                distanceFromBottom: 0,
                totalHeight: total,
                visibleHeight: visible
            ),
            maxOffset
        )
        XCTAssertEqual(
            ChatRenderState.viewportDocumentOffset(
                followingLatest: false,
                reported: maxOffset,
                distanceFromBottom: maxOffset,
                totalHeight: total,
                visibleHeight: visible
            ),
            0
        )
        XCTAssertEqual(
            ChatRenderState.viewportDocumentOffset(
                followingLatest: true,
                reported: 0,
                distanceFromBottom: 0,
                totalHeight: total,
                visibleHeight: visible
            ),
            maxOffset
        )
    }

    func testDocumentTopOffsetNormalizesFlippedAndUnflippedClipViews() {
        let documentHeight: CGFloat = 4_000
        let visibleHeight: CGFloat = 800
        let maxOffset = documentHeight - visibleHeight

        let flippedBottom = CGRect(x: 0, y: maxOffset, width: 400, height: visibleHeight)
        XCTAssertEqual(
            ChatRenderState.documentTopScrollOffset(
                visibleRect: flippedBottom,
                documentHeight: documentHeight,
                isFlipped: true
            ),
            maxOffset
        )
        XCTAssertEqual(
            ChatRenderState.distanceFromDocumentBottom(
                visibleRect: flippedBottom,
                documentHeight: documentHeight,
                isFlipped: true
            ),
            0
        )

        let unflippedBottom = CGRect(x: 0, y: 0, width: 400, height: visibleHeight)
        XCTAssertEqual(
            ChatRenderState.documentTopScrollOffset(
                visibleRect: unflippedBottom,
                documentHeight: documentHeight,
                isFlipped: false
            ),
            maxOffset
        )
        XCTAssertEqual(
            ChatRenderState.distanceFromDocumentBottom(
                visibleRect: unflippedBottom,
                documentHeight: documentHeight,
                isFlipped: false
            ),
            0
        )

        let flippedTop = CGRect(x: 0, y: 0, width: 400, height: visibleHeight)
        XCTAssertEqual(
            ChatRenderState.documentTopScrollOffset(
                visibleRect: flippedTop,
                documentHeight: documentHeight,
                isFlipped: true
            ),
            0
        )
        let unflippedTop = CGRect(x: 0, y: maxOffset, width: 400, height: visibleHeight)
        XCTAssertEqual(
            ChatRenderState.documentTopScrollOffset(
                visibleRect: unflippedTop,
                documentHeight: documentHeight,
                isFlipped: false
            ),
            0
        )
    }

    func testViewportDocumentOffsetFirstScrollAtTailKeepsLatestRows() {
        let total: CGFloat = 8_000
        let visible: CGFloat = 700
        let maxOffset = total - visible
        XCTAssertEqual(
            ChatRenderState.viewportDocumentOffset(
                followingLatest: false,
                reported: 0,
                distanceFromBottom: 0,
                totalHeight: total,
                visibleHeight: visible
            ),
            maxOffset
        )
        XCTAssertEqual(
            ChatRenderState.viewportDocumentOffset(
                followingLatest: false,
                reported: 0,
                distanceFromBottom: maxOffset,
                totalHeight: total,
                visibleHeight: visible
            ),
            0
        )
        XCTAssertEqual(
            ChatRenderState.viewportDocumentOffset(
                followingLatest: true,
                reported: 0,
                distanceFromBottom: 0,
                totalHeight: total,
                visibleHeight: visible
            ),
            maxOffset
        )
    }

    func testViewportSliceFirstScrollDoesNotBlankTheTail() {
        let itemCount = 40
        let row: CGFloat = 80
        let visible: CGFloat = 320
        let slice = ChatRenderState.viewportSlice(
            itemCount: itemCount,
            heightAtIndex: { _ in row },
            scrollOffset: 0,
            visibleHeight: visible,
            overscan: 80,
            followingLatest: false,
            distanceFromBottom: 0
        )
        XCTAssertEqual(slice.start + slice.count, itemCount)
        XCTAssertEqual(slice.bottomSpacer, 0)
        XCTAssertGreaterThan(slice.topSpacer, 0)
        XCTAssertNotEqual(slice.start, 0)
    }

    func testViewportSliceAtRealTopWithZeroOriginMountsLeadingRows() {
        let itemCount = 40
        let row: CGFloat = 80
        let visible: CGFloat = 320
        let total = CGFloat(itemCount) * row
        let slice = ChatRenderState.viewportSlice(
            itemCount: itemCount,
            heightAtIndex: { _ in row },
            scrollOffset: 0,
            visibleHeight: visible,
            overscan: 80,
            followingLatest: false,
            distanceFromBottom: total - visible
        )
        XCTAssertEqual(slice.start, 0)
        XCTAssertEqual(slice.topSpacer, 0)
        XCTAssertGreaterThan(slice.bottomSpacer, 0)
    }

    func testViewportSliceTrustsSentinelWhenClipOriginLooksLikeTheTail() {
        let itemCount = 40
        let row: CGFloat = 80
        let visible: CGFloat = 320
        let total = CGFloat(itemCount) * row
        let slice = ChatRenderState.viewportSlice(
            itemCount: itemCount,
            heightAtIndex: { _ in row },
            scrollOffset: total - visible,
            visibleHeight: visible,
            overscan: 80,
            followingLatest: false,
            distanceFromBottom: total - visible
        )
        XCTAssertEqual(slice.start, 0)
        XCTAssertEqual(slice.topSpacer, 0)
        XCTAssertGreaterThan(slice.bottomSpacer, 0)
    }

    func testSessionOpenOffsetMountsTrailingRowsNotTheWindowStart() {
        let itemCount = 40
        let row: CGFloat = 80
        let visible: CGFloat = 320
        let slice = ChatRenderState.viewportSlice(
            itemCount: itemCount,
            heightAtIndex: { _ in row },
            scrollOffset: ChatRenderState.effectiveViewportScrollOffset(
                reported: 0,
                followingLatest: true
            ),
            visibleHeight: visible,
            overscan: 80
        )
        XCTAssertEqual(slice.start + slice.count, itemCount)
        XCTAssertEqual(slice.bottomSpacer, 0)
        XCTAssertGreaterThan(slice.topSpacer, 0)
        XCTAssertNotEqual(slice.start, 0)
    }

    func testExpandViewportRangePrefersEarlierRowsSoLatestStayPinned() {
        let expanded = ChatRenderState.expandViewportRange(
            start: 38,
            last: 39,
            itemCount: 40,
            minRowCount: 20
        )
        XCTAssertEqual(expanded.start, 20)
        XCTAssertEqual(expanded.last, 39)
    }

    func testExpandViewportRangeGrowsForwardWhenAlreadyAtTop() {
        let expanded = ChatRenderState.expandViewportRange(
            start: 0,
            last: 2,
            itemCount: 40,
            minRowCount: 10
        )
        XCTAssertEqual(expanded.start, 0)
        XCTAssertEqual(expanded.last, 9)
    }

    func testViewportMinRowCountFillsVisibleHeightAtCollapsedRowFloor() {
        XCTAssertEqual(ChatRenderState.viewportMinRowCount(visibleHeight: 0), ChatRenderState.viewportFallbackCount)
        let visible: CGFloat = 600
        let minRows = ChatRenderState.viewportMinRowCount(visibleHeight: visible)
        XCTAssertGreaterThanOrEqual(
            minRows,
            Int(ceil(visible / ChatRenderState.viewportMinimumRowHeight))
        )
        XCTAssertGreaterThanOrEqual(minRows, ChatRenderState.viewportFallbackCount)
    }

    func testViewportSliceAtBottomWithInflatedHeightsMountsEnoughRows() {
        // Cached/estimated turn heights stay at the old expanded-thinking 480pt
        // after Cursor-collapse. Height-only slicing mounted ~3 rows that laid
        // out short and left topSpacer in the viewport (empty scroll above).
        let itemCount = 40
        let inflated: CGFloat = 400
        let visible: CGFloat = 600
        let total = CGFloat(itemCount) * inflated
        let slice = ChatRenderState.viewportSlice(
            itemCount: itemCount,
            heightAtIndex: { _ in inflated },
            scrollOffset: total - visible,
            visibleHeight: visible,
            overscan: 800
        )
        let minRows = ChatRenderState.viewportMinRowCount(visibleHeight: visible)
        XCTAssertGreaterThanOrEqual(slice.count, minRows)
        XCTAssertEqual(slice.start + slice.count, itemCount)
        XCTAssertEqual(slice.bottomSpacer, 0)
        XCTAssertGreaterThan(slice.topSpacer, 0)
    }

    func testViewportSliceAtTopKeepsZeroTopSpacerWithInflatedHeights() {
        let slice = ChatRenderState.viewportSlice(
            itemCount: 40,
            heightAtIndex: { _ in 400 },
            scrollOffset: 0,
            visibleHeight: 600,
            overscan: 800
        )
        XCTAssertEqual(slice.start, 0)
        XCTAssertEqual(slice.topSpacer, 0)
        XCTAssertGreaterThan(slice.bottomSpacer, 0)
        XCTAssertGreaterThanOrEqual(
            slice.count,
            ChatRenderState.viewportMinRowCount(visibleHeight: 600)
        )
    }

    func testViewportSliceMountsOnlyTheWindowWhenTallRowsAreMeasured() {
        let itemCount = 40
        let tall: CGFloat = 1500
        let visible: CGFloat = 900
        let slice = ChatRenderState.viewportSlice(
            itemCount: itemCount,
            heightAtIndex: { _ in tall },
            isMeasured: { _ in true },
            scrollOffset: CGFloat(itemCount) * tall - visible,
            visibleHeight: visible,
            overscan: 800
        )
        // Clip plus overscan above the tail spans 1700pt: two measured rows.
        XCTAssertEqual(slice.count, 2)
        XCTAssertEqual(slice.start + slice.count, itemCount)
        XCTAssertEqual(slice.topSpacer, CGFloat(itemCount - 2) * tall)
    }

    func testViewportSliceKeepsRowFloorForMeasuredShortRows() {
        let visible: CGFloat = 900
        let slice = ChatRenderState.viewportSlice(
            itemCount: 200,
            heightAtIndex: { _ in ChatRenderState.viewportMinimumRowHeight },
            isMeasured: { _ in true },
            scrollOffset: 0,
            visibleHeight: visible,
            overscan: 0
        )
        XCTAssertGreaterThanOrEqual(slice.count, ChatRenderState.viewportMinRowCount(visibleHeight: visible))
    }

    func testExpandViewportRangeStopsOnceMeasuredRowsCoverTheFloor() {
        let expanded = ChatRenderState.expandViewportRange(
            start: 38,
            last: 39,
            itemCount: 40,
            minRowCount: 20,
            rowCredit: { $0 == 37 ? 30 : 1 }
        )
        XCTAssertEqual(expanded.start, 37)
        XCTAssertEqual(expanded.last, 39)
    }

    func testRowHeightCacheIgnoresSubPointNoise() {
        let cache = ChatRowHeightCache()
        XCTAssertTrue(cache.record("a", 120.4))
        XCTAssertFalse(cache.record("a", 120.2))
        XCTAssertEqual(cache.height(for: "a", fallback: 1), 120)
        XCTAssertTrue(cache.record("a", 200))
        XCTAssertEqual(cache.height(for: "a", fallback: 1), 200)
        cache.removeAll()
        XCTAssertEqual(cache.height(for: "a", fallback: 77), 77)
    }

    func testWindowingUsesRecentItemsAndCapsExpansionAtTotal() {
        let blocks = (0..<6).map { index in
            ChatTimelineItem.system(message(id: "m\(index)", order: index, role: .system, text: "system \(index)"))
        }

        let windowed = ChatRenderState.windowedBlocks(blocks, loadedCount: 3)

        XCTAssertEqual(windowed.map(\.id), ["sys_m3", "sys_m4", "sys_m5"])
        XCTAssertTrue(ChatRenderState.hasEarlierBlocks(blocks, loadedCount: 3))
        XCTAssertEqual(ChatRenderState.expandedCount(current: 3, increment: 60, total: blocks.count), 6)
    }

    func testOlderPageActionExpandsLocalWindowBeforeWireFetch() {
        XCTAssertEqual(
            ChatRenderState.olderPageAction(
                hasEarlierBlocks: true,
                olderAvailable: true,
                loadedCount: 80,
                totalBlocks: 200
            ),
            .expandUIWindow
        )
        XCTAssertEqual(
            ChatRenderState.olderPageAction(
                hasEarlierBlocks: false,
                olderAvailable: true,
                loadedCount: 200,
                totalBlocks: 200
            ),
            .fetchOlderWire
        )
        XCTAssertEqual(
            ChatRenderState.olderPageAction(
                hasEarlierBlocks: false,
                olderAvailable: false,
                loadedCount: 80,
                totalBlocks: 80
            ),
            .done
        )
    }

    func testOlderLoopStepPagesUntilTheConditionOrTheStoreEnds() {
        func step(
            wanted: Bool = true, older: Bool = true, pages: Int = 0, max: Int? = nil, inFlight: Bool = false
        ) -> ChatRenderState.OlderLoopStep {
            ChatRenderState.olderLoopStep(
                wanted: wanted, olderAvailable: older, pagesMerged: pages, maxPages: max, fetchInFlight: inFlight
            )
        }
        XCTAssertEqual(step(), .fetch)
        XCTAssertEqual(step(pages: 500), .fetch, "no cap without a bound")
        XCTAssertEqual(step(wanted: false), .stop)
        XCTAssertEqual(step(older: false), .stop)
        XCTAssertEqual(step(pages: 20, max: 20), .stop)
        XCTAssertEqual(step(pages: 19, max: 20), .fetch)
        XCTAssertEqual(step(inFlight: true), .awaitInFlight)
        XCTAssertEqual(step(wanted: false, inFlight: true), .stop, "a satisfied loop does not wait")
    }

    func testOlderPageActionFallsThroughToWireWhenExpandIsANoOp() {
        XCTAssertEqual(
            ChatRenderState.olderPageAction(
                hasEarlierBlocks: true,
                olderAvailable: true,
                loadedCount: 200,
                totalBlocks: 200
            ),
            .fetchOlderWire
        )
    }

    func testOlderPaginationArmsOnlyWhenTheTopSentinelIntersectsTheClip() {
        XCTAssertFalse(
            ChatRenderState.olderPaginationArmed(
                userHasScrolledUp: false,
                topSentinelVisible: true,
                isLoadingOlder: false
            )
        )
        XCTAssertFalse(
            ChatRenderState.olderPaginationArmed(
                userHasScrolledUp: true,
                topSentinelVisible: false,
                isLoadingOlder: false
            )
        )
        XCTAssertTrue(
            ChatRenderState.olderPaginationArmed(
                userHasScrolledUp: true,
                topSentinelVisible: true,
                isLoadingOlder: false
            )
        )
        XCTAssertTrue(
            ChatRenderState.olderPaginationArmed(
                userHasScrolledUp: true,
                topSentinelVisible: false,
                isLoadingOlder: true
            )
        )
        XCTAssertFalse(
            ChatRenderState.olderPaginationArmed(
                userHasScrolledUp: true,
                topSentinelVisible: true,
                isLoadingOlder: true,
                prefetchInFlight: true
            )
        )
        XCTAssertTrue(
            ChatRenderState.olderPaginationArmed(
                userHasScrolledUp: true,
                topSentinelVisible: true,
                isLoadingOlder: false,
                prefetchInFlight: false
            )
        )
        XCTAssertFalse(
            ChatRenderState.olderPaginationArmed(
                userHasScrolledUp: false,
                topSentinelVisible: false,
                isLoadingOlder: true
            )
        )
        XCTAssertTrue(
            ChatRenderState.olderPaginationArmed(
                userHasScrolledUp: true,
                topSentinelVisible: false,
                isLoadingOlder: false,
                atDocumentTop: true
            )
        )
        XCTAssertFalse(
            ChatRenderState.olderPaginationArmed(
                userHasScrolledUp: true,
                topSentinelVisible: false,
                isLoadingOlder: false,
                atDocumentTop: false
            )
        )
    }

    func testIsAtDocumentTopRequiresHavingLeftTheBottom() {
        XCTAssertFalse(
            ChatRenderState.isAtDocumentTop(documentTopOffset: 0, hasLeftBottom: false)
        )
        XCTAssertTrue(
            ChatRenderState.isAtDocumentTop(documentTopOffset: 0, hasLeftBottom: true)
        )
        XCTAssertTrue(
            ChatRenderState.isAtDocumentTop(
                documentTopOffset: ChatRenderState.documentTopArmThreshold,
                hasLeftBottom: true
            )
        )
        XCTAssertFalse(
            ChatRenderState.isAtDocumentTop(documentTopOffset: 400, hasLeftBottom: true)
        )
    }

    func testOlderPrefetchIsViewportBasedAndRetainsIntentGates() {
        XCTAssertTrue(ChatRenderState.shouldPrefetchOlderPage(
            documentTopOffset: 1_000,
            visibleHeight: 800,
            hasLeftBottom: true,
            userHasScrolledUp: true
        ))
        XCTAssertFalse(ChatRenderState.shouldPrefetchOlderPage(
            documentTopOffset: ChatRenderState.documentTopArmThreshold,
            visibleHeight: 800,
            hasLeftBottom: true,
            userHasScrolledUp: true
        ))
        XCTAssertFalse(ChatRenderState.shouldPrefetchOlderPage(
            documentTopOffset: 1_000,
            visibleHeight: 800,
            hasLeftBottom: false,
            userHasScrolledUp: true
        ))
        XCTAssertTrue(ChatRenderState.shouldStartOlderPrefetch(
            eligible: true,
            alreadyPrefetchedForCurrentApproach: false
        ))
        XCTAssertFalse(ChatRenderState.shouldStartOlderPrefetch(
            eligible: true,
            alreadyPrefetchedForCurrentApproach: true
        ))
    }

    func testFrozenLayoutSliceUnknownVisibleHeightWhileBrowsingDoesNotKeepTailSpacer() {
        let slice = ChatRenderState.frozenLayoutSlice(
            itemCount: 40,
            heightAtIndex: { _ in 80 },
            visibleHeight: 0,
            followingLatest: false,
            documentTopOffset: 0,
            overscan: 80
        )
        XCTAssertEqual(slice.start, 0)
        XCTAssertEqual(slice.topSpacer, 0)
    }

    func testOlderPaginationTaskIdRestartsAfterEachPrepend() {
        XCTAssertNotEqual(
            ChatRenderState.olderPaginationTaskId(armed: true, olderAvailable: true, loadedCount: 80),
            ChatRenderState.olderPaginationTaskId(armed: true, olderAvailable: true, loadedCount: 140)
        )
    }

    func testOlderPaginationTaskIdRestartsWhenOlderAvailableFlips() {
        let armedWithoutFlag = ChatRenderState.olderPaginationTaskId(
            armed: true,
            olderAvailable: false
        )
        let armedWithFlag = ChatRenderState.olderPaginationTaskId(
            armed: true,
            olderAvailable: true
        )
        XCTAssertNotEqual(armedWithoutFlag, armedWithFlag)
        XCTAssertEqual(
            armedWithoutFlag,
            ChatRenderState.olderPaginationTaskId(armed: true, olderAvailable: false)
        )
        XCTAssertNotEqual(
            ChatRenderState.olderPaginationTaskId(
                armed: true,
                olderAvailable: true,
                prefetchCompletionEpoch: 0
            ),
            ChatRenderState.olderPaginationTaskId(
                armed: true,
                olderAvailable: true,
                prefetchCompletionEpoch: 1
            )
        )
    }

    func testOlderPaginationTaskIdHoldsWhileFetchInFlightFlipsOlderAvailable() {
        XCTAssertEqual(
            ChatRenderState.olderPaginationTaskId(
                armed: true,
                olderAvailable: true,
                fetchInFlight: true
            ),
            ChatRenderState.olderPaginationTaskId(
                armed: true,
                olderAvailable: false,
                fetchInFlight: true
            )
        )
        XCTAssertNotEqual(
            ChatRenderState.olderPaginationTaskId(
                armed: true,
                olderAvailable: false,
                fetchInFlight: false
            ),
            ChatRenderState.olderPaginationTaskId(
                armed: true,
                olderAvailable: true,
                fetchInFlight: false
            )
        )
    }

    func testBlocksContainAnyMatchesTimelineMessageIds() {
        let user = ChatTimelineItem.user(UserMessagePresentation(
            message: message(id: "u1", order: 0, role: .user, text: "Hi"),
            footerTimestamp: ""
        ))
        XCTAssertTrue(ChatRenderState.blocksContainAny([user], ids: ["u1"]))
        XCTAssertFalse(ChatRenderState.blocksContainAny([user], ids: ["missing"]))
        XCTAssertFalse(ChatRenderState.blocksContainAny([user], ids: []))
    }

    func testFrozenLayoutSlicePinsTailWhileFollowing() {
        let itemCount = 40
        let row: CGFloat = 80
        let visible: CGFloat = 320
        let following = ChatRenderState.frozenLayoutSlice(
            itemCount: itemCount,
            heightAtIndex: { _ in row },
            visibleHeight: visible,
            followingLatest: true,
            documentTopOffset: 0,
            overscan: 80
        )
        XCTAssertEqual(following.start + following.count, itemCount)
        XCTAssertEqual(following.bottomSpacer, 0)
        XCTAssertGreaterThan(following.topSpacer, 0)
        XCTAssertNotEqual(following.start, 0)
    }

    func testFrozenLayoutSliceAtRealTopAfterLeavingBottomMountsLeadingRows() {
        let itemCount = 40
        let row: CGFloat = 80
        let visible: CGFloat = 320
        let slice = ChatRenderState.frozenLayoutSlice(
            itemCount: itemCount,
            heightAtIndex: { _ in row },
            visibleHeight: visible,
            followingLatest: false,
            documentTopOffset: 0,
            overscan: 80
        )
        XCTAssertEqual(slice.start, 0)
        XCTAssertEqual(slice.topSpacer, 0)
        XCTAssertGreaterThan(slice.bottomSpacer, 0)
    }

    func testFrozenLayoutSliceWhileBrowsingUsesDistanceFromBottomNotStaleOrigin() {
        let itemCount = 40
        let row: CGFloat = 80
        let visible: CGFloat = 320
        let slice = ChatRenderState.frozenLayoutSlice(
            itemCount: itemCount,
            heightAtIndex: { _ in row },
            visibleHeight: visible,
            followingLatest: false,
            documentTopOffset: ChatRenderState.sessionOpenScrollOffset,
            overscan: 80,
            distanceFromBottom: 2_800
        )
        XCTAssertEqual(slice.start, 0)
        XCTAssertEqual(slice.topSpacer, 0)
        XCTAssertGreaterThan(slice.bottomSpacer, 0)
    }

    func testFrozenLayoutSliceUsesClipOffsetWhileBrowsingMidDocument() {
        let itemCount = 40
        let row: CGFloat = 80
        let visible: CGFloat = 320
        let slice = ChatRenderState.frozenLayoutSlice(
            itemCount: itemCount,
            heightAtIndex: { _ in row },
            visibleHeight: visible,
            followingLatest: false,
            documentTopOffset: 1_200,
            overscan: 80
        )
        XCTAssertGreaterThan(slice.start, 0)
        XCTAssertLessThan(slice.start + slice.count, itemCount)
        XCTAssertGreaterThan(slice.topSpacer, 0)
        XCTAssertGreaterThan(slice.bottomSpacer, 0)
        XCTAssertFalse(slice.coversAll)
    }

    func testFrozenLayoutSliceNearTailAfterLeavingBottomKeepsTrailingRows() {
        let itemCount = 40
        let row: CGFloat = 80
        let visible: CGFloat = 320
        let total = CGFloat(itemCount) * row
        let slice = ChatRenderState.frozenLayoutSlice(
            itemCount: itemCount,
            heightAtIndex: { _ in row },
            visibleHeight: visible,
            followingLatest: false,
            documentTopOffset: total - visible,
            overscan: 80
        )
        XCTAssertEqual(slice.start + slice.count, itemCount)
        XCTAssertEqual(slice.bottomSpacer, 0)
        XCTAssertGreaterThan(slice.topSpacer, 0)
        XCTAssertNotEqual(slice.start, 0)
    }

    func testRowTopDistanceFromBottomPutsTheRowInsideTheSliceItDrives() {
        let itemCount = 400
        let heights: [CGFloat] = (0..<itemCount).map { CGFloat(60 + ($0 * 37) % 90) }
        let heightAtIndex: (Int) -> CGFloat = { heights[$0] }
        let visible: CGFloat = 640
        let trailing: CGFloat = 220
        let total = heights.reduce(0, +)
        for row in [0, 3, 57, 199, 398] {
            let distance = ChatRenderState.rowTopDistanceFromBottom(
                rowIndex: row,
                itemCount: itemCount,
                heightAtIndex: heightAtIndex,
                trailingExtent: trailing
            )
            let rowTop = heights.prefix(row).reduce(0, +)
            XCTAssertEqual(distance, total - rowTop + trailing, accuracy: 0.001)
            let offset = ChatScrollAnchoring.jumpOffsetFromClipTop(rowHeight: heights[row], visibleHeight: visible)
            // The clip's distance from the document bottom when the row's top sits `offset` below the clip top.
            let clipDistance = max(0, distance + offset - visible)
            let slice = ChatRenderState.frozenLayoutSlice(
                itemCount: itemCount,
                heightAtIndex: heightAtIndex,
                visibleHeight: visible,
                followingLatest: false,
                documentTopOffset: 0,
                distanceFromBottom: clipDistance,
                trailingExtent: trailing
            )
            XCTAssertTrue(slice.range.contains(row), "row \(row) in \(slice.range)")
            XCTAssertLessThan(slice.count, 40, "the slice stays near the viewport, not the loaded window")
        }
    }

    func testRowTopDistanceFromBottomIgnoresRowsAboveAndClampsAnIndexPastTheEnd() {
        XCTAssertEqual(
            ChatRenderState.rowTopDistanceFromBottom(
                rowIndex: 2, itemCount: 3, heightAtIndex: { _ in 100 }, trailingExtent: 30
            ),
            130
        )
        XCTAssertEqual(
            ChatRenderState.rowTopDistanceFromBottom(
                rowIndex: 9, itemCount: 3, heightAtIndex: { _ in 100 }, trailingExtent: 30
            ),
            30
        )
    }

    func testJumpOffsetCentresAShortRowAndTopAlignsATallOne() {
        XCTAssertEqual(ChatScrollAnchoring.jumpOffsetFromClipTop(rowHeight: 100, visibleHeight: 500), 200)
        XCTAssertEqual(ChatScrollAnchoring.jumpOffsetFromClipTop(rowHeight: 420, visibleHeight: 500), ChatScrollAnchoring.jumpTopMargin)
        XCTAssertEqual(ChatScrollAnchoring.jumpOffsetFromClipTop(rowHeight: 900, visibleHeight: 500), ChatScrollAnchoring.jumpTopMargin)
        // Exactly the margin on both sides still centres.
        let height = 500 - 2 * ChatScrollAnchoring.jumpTopMargin
        XCTAssertEqual(
            ChatScrollAnchoring.jumpOffsetFromClipTop(rowHeight: height, visibleHeight: 500),
            ChatScrollAnchoring.jumpTopMargin
        )
    }

    func testEstimatedJumpClipTopIsClampedToTheScrollableRange() {
        func clipTop(distance: CGFloat) -> CGFloat {
            ChatScrollAnchoring.estimatedJumpClipTop(
                ChatScrollAnchoring.JumpEstimate(distanceFromBottom: distance, rowHeight: 100),
                visibleHeight: 500,
                documentHeight: 3_000
            )
        }
        // Row top at 3000 - 10000 < 0 -> document start.
        XCTAssertEqual(clipTop(distance: 10_000), 0)
        // Row top at 2000, centred (offset 200) -> clip top 1800.
        XCTAssertEqual(clipTop(distance: 1_000), 1_800)
        // Beyond the last scrollable position -> the tail.
        XCTAssertEqual(clipTop(distance: 60), 2_500)
    }

    // MARK: Scroll anchoring

    private func anchorRows(_ tops: [(String, CGFloat, CGFloat)]) -> [ChatScrollAnchoring.RowRect] {
        tops.map { ChatScrollAnchoring.RowRect(id: $0.0, top: $0.1, bottom: $0.1 + $0.2) }
    }

    func testAnchorIsTheTailWithinTheThresholdOfTheBottom() {
        let rows = anchorRows([("a", 0, 100), ("b", 100, 100)])
        // document 1000, visible 400 -> max clip top 600
        for clipTop: CGFloat in [600, 590] {
            XCTAssertEqual(
                ChatScrollAnchoring.pickAnchor(
                    rows: rows, clipTop: clipTop, visibleHeight: 400, documentHeight: 1000, tailThreshold: 12, followTail: false
                ),
                .tail
            )
        }
        XCTAssertNotEqual(
            ChatScrollAnchoring.pickAnchor(
                rows: rows, clipTop: 580, visibleHeight: 400, documentHeight: 1000, tailThreshold: 12, followTail: false
            ),
            .tail
        )
        // A document shorter than the viewport is always at the tail.
        XCTAssertEqual(
            ChatScrollAnchoring.pickAnchor(
                rows: rows, clipTop: 0, visibleHeight: 400, documentHeight: 300, tailThreshold: 12, followTail: false
            ),
            .tail
        )
    }

    func testFollowingTheLatestAnchorsTheTailWhateverTheDistance() {
        let rows = anchorRows([("a", 0, 100), ("b", 100, 100)])
        for clipTop: CGFloat in [0, 150, 300, 600] {
            XCTAssertEqual(
                ChatScrollAnchoring.pickAnchor(
                    rows: rows, clipTop: clipTop, visibleHeight: 400, documentHeight: 1000,
                    tailThreshold: 12, followTail: true
                ),
                .tail
            )
        }
        XCTAssertEqual(
            ChatScrollAnchoring.pickAnchor(
                rows: [], clipTop: 0, visibleHeight: 400, documentHeight: 5000,
                tailThreshold: 12, followTail: true
            ),
            .tail
        )
    }

    func testAnchorIsTheFirstRowWhoseBottomIsBelowTheClipTop() {
        let rows = anchorRows([("c", 300, 100), ("a", 0, 100), ("b", 100, 200)])
        let anchor = ChatScrollAnchoring.pickAnchor(
            rows: rows, clipTop: 150, visibleHeight: 400, documentHeight: 2000, tailThreshold: 12, followTail: false
        )
        // "b" straddles the clip top: its offset is negative.
        XCTAssertEqual(anchor, .row(id: "b", offsetFromClipTop: -50))

        let aligned = ChatScrollAnchoring.pickAnchor(
            rows: rows, clipTop: 100, visibleHeight: 400, documentHeight: 2000, tailThreshold: 12, followTail: false
        )
        XCTAssertEqual(aligned, .row(id: "b", offsetFromClipTop: 0))
    }

    func testAnchorOverASpacerGapTakesTheNextRowWithAPositiveOffset() {
        let rows = anchorRows([("a", 1_000, 100), ("b", 1_100, 100)])
        let anchor = ChatScrollAnchoring.pickAnchor(
            rows: rows, clipTop: 400, visibleHeight: 400, documentHeight: 5000, tailThreshold: 12, followTail: false
        )
        XCTAssertEqual(anchor, .row(id: "a", offsetFromClipTop: 600))
    }

    func testAnchorBelowEveryRowHoldsTheLastRowAndNoRowsMeansNoAnchor() {
        let rows = anchorRows([("a", 0, 100), ("b", 100, 100)])
        XCTAssertEqual(
            ChatScrollAnchoring.pickAnchor(
                rows: rows, clipTop: 900, visibleHeight: 400, documentHeight: 5000, tailThreshold: 12, followTail: false
            ),
            .row(id: "b", offsetFromClipTop: -800)
        )
        XCTAssertNil(
            ChatScrollAnchoring.pickAnchor(
                rows: [], clipTop: 900, visibleHeight: 400, documentHeight: 5000, tailThreshold: 12, followTail: false
            )
        )
    }

    func testStationaryClipTopFollowsTheAnchorAndClampsToTheDocument() {
        XCTAssertEqual(
            ChatScrollAnchoring.stationaryClipTop(
                for: .tail, rowTop: nil, visibleHeight: 400, documentHeight: 1_300
            ),
            900
        )
        XCTAssertEqual(
            ChatScrollAnchoring.stationaryClipTop(
                for: .row(id: "a", offsetFromClipTop: 40), rowTop: 1_300, visibleHeight: 400, documentHeight: 5_000
            ),
            1_260
        )
        XCTAssertEqual(
            ChatScrollAnchoring.stationaryClipTop(
                for: .row(id: "a", offsetFromClipTop: -50), rowTop: 100, visibleHeight: 400, documentHeight: 5_000
            ),
            150
        )
        XCTAssertEqual(
            ChatScrollAnchoring.stationaryClipTop(
                for: .row(id: "a", offsetFromClipTop: 500), rowTop: 100, visibleHeight: 400, documentHeight: 5_000
            ),
            0
        )
        XCTAssertEqual(
            ChatScrollAnchoring.stationaryClipTop(
                for: .row(id: "a", offsetFromClipTop: 0), rowTop: 4_900, visibleHeight: 400, documentHeight: 5_000
            ),
            4_600
        )
        XCTAssertNil(
            ChatScrollAnchoring.stationaryClipTop(
                for: .row(id: "gone", offsetFromClipTop: 0), rowTop: nil, visibleHeight: 400, documentHeight: 5_000
            )
        )
    }

    func testCorrectionIgnoresSubPixelDifferences() {
        XCTAssertFalse(ChatScrollAnchoring.needsCorrection(currentClipTop: 100, targetClipTop: 100.4))
        XCTAssertTrue(ChatScrollAnchoring.needsCorrection(currentClipTop: 100, targetClipTop: 101))
        XCTAssertTrue(ChatScrollAnchoring.needsCorrection(currentClipTop: 100, targetClipTop: 99))
    }

    func testAnchorIsRepickedOnlyWhenTheDocumentHeightIsUnchanged() {
        // A user scroll or scrollTo leaves the document height alone.
        XCTAssertTrue(ChatScrollAnchoring.shouldRepick(
            documentHeight: 2_000, lastSeenDocumentHeight: 2_000, isApplyingCorrection: false
        ))
        // An AppKit clamp after a resize arrives with a height not yet seen.
        XCTAssertFalse(ChatScrollAnchoring.shouldRepick(
            documentHeight: 1_700, lastSeenDocumentHeight: 2_000, isApplyingCorrection: false
        ))
        XCTAssertTrue(ChatScrollAnchoring.shouldRepick(
            documentHeight: 2_000, lastSeenDocumentHeight: nil, isApplyingCorrection: false
        ))
        // The registry's own scroll never changes the anchor.
        XCTAssertFalse(ChatScrollAnchoring.shouldRepick(
            documentHeight: 2_000, lastSeenDocumentHeight: 2_000, isApplyingCorrection: true
        ))
    }

    func testDocumentTopAndClipOriginRoundTripForFlippedAndUnflippedClips() {
        let documentHeight: CGFloat = 3_000
        let visibleHeight: CGFloat = 400
        for isFlipped in [true, false] {
            for top: CGFloat in [0, 250, 2_600] {
                let originY = ChatScrollAnchoring.clipOriginY(
                    documentTop: top,
                    visibleHeight: visibleHeight,
                    documentHeight: documentHeight,
                    isFlipped: isFlipped
                )
                let visible = CGRect(x: 0, y: originY, width: 600, height: visibleHeight)
                XCTAssertEqual(
                    ChatRenderState.documentTopScrollOffset(
                        visibleRect: visible, documentHeight: documentHeight, isFlipped: isFlipped
                    ),
                    top,
                    "top \(top) flipped \(isFlipped)"
                )
            }
        }
    }

    func testRowRectDocumentTopMatchesBothCoordinateSystems() {
        let rect = CGRect(x: 0, y: 700, width: 600, height: 120)
        XCTAssertEqual(ChatScrollAnchoring.documentTop(of: rect, documentHeight: 1_000, isFlipped: true), 700)
        XCTAssertEqual(ChatScrollAnchoring.documentTop(of: rect, documentHeight: 1_000, isFlipped: false), 180)
    }

    func testViewportBucketOnlyChangesAcrossAQuantizedStep() {
        let step = ChatRenderState.viewportQuantize
        XCTAssertEqual(ChatRenderState.viewportBucket(0), 0)
        XCTAssertEqual(ChatRenderState.viewportBucket(step / 2 - 1), 0)
        XCTAssertEqual(ChatRenderState.viewportBucket(step), step)
        XCTAssertEqual(ChatRenderState.viewportBucket(step + 3), step)
        XCTAssertEqual(ChatRenderState.viewportBucket(-40), 0)
        let buckets = Set((0..<16).map { ChatRenderState.viewportBucket(1_000 + CGFloat($0) * 0.5) })
        XCTAssertEqual(buckets.count, 1, "sub-bucket scrolling must not change observed state")
    }

    func testViewportGrainLeavesMostOfTheOverscanMounted() {
        // Clip distance, trailing extent and slice offset each round by half a step.
        let worstRounding = ChatRenderState.viewportQuantize * 1.5
        XCTAssertLessThanOrEqual(worstRounding, ChatRenderState.viewportOverscan / 2)
    }

    func testMessagesRevisionChangesWhenToolMetadataChangesButTextIsStable() {
        let base = [
            message(id: "u1", order: 0, role: .user, text: "Build it"),
            message(id: "a1", order: 1, role: .assistant, text: "")
        ]
        let withToolCall = [
            base[0],
            message(
                id: "a1",
                order: 1,
                role: .assistant,
                text: "",
                toolCalls: [
                    ToolCall(
                        id: "call-1",
                        type: "function",
                        function: ToolCallFunction(name: "workspace_write", arguments: "{}")
                    )
                ]
            )
        ]

        XCTAssertNotEqual(
            ChatRenderState.messagesRevision(sessionId: "s1", messages: base),
            ChatRenderState.messagesRevision(sessionId: "s1", messages: withToolCall)
        )
    }

    func testMessagesRevisionChangesWhenDisplayMetadataChangesButTextIsStable() {
        let base = [
            message(id: "a1", order: 0, role: .assistant, text: "Done")
        ]
        let enriched = [
            message(
                id: "a1",
                order: 0,
                role: .assistant,
                text: "Done",
                citations: [
                    MessageCitation(
                        url: "https://example.com/doc",
                        title: "Doc",
                        publishedAt: nil
                    )
                ],
                inlineWidget: InlineWidget(
                    kind: "summary",
                    title: "Result",
                    subtitle: nil,
                    columns: nil,
                    rows: nil,
                    metrics: [
                        InlineWidgetMetric(label: "Files", value: "1", detail: nil, tone: nil)
                    ],
                    items: nil
                )
            )
        ]

        XCTAssertNotEqual(
            ChatRenderState.messagesRevision(sessionId: "s1", messages: base),
            ChatRenderState.messagesRevision(sessionId: "s1", messages: enriched)
        )
    }

    func testInlineWidgetAnswerDecodesAndChangesTheRevision() throws {
        let json = """
        {"id":"t1","order":2,"role":"tool","text":"Inline widget ready: Optionen","createdAt":2,
         "inlineWidget":{"kind":"cards","title":"Optionen",
           "items":[{"title":"A","reply":"Nimm A"},{"title":"B"}],
           "replies":["Zeig mehr"]}}
        """
        let open = try JSONDecoder().decode(StoreMessage.self, from: Data(json.utf8))
        XCTAssertEqual(open.inlineWidget?.items?.first?.reply, "Nimm A")
        XCTAssertNil(open.inlineWidget?.items?.last?.reply)
        XCTAssertEqual(open.inlineWidget?.replies, ["Zeig mehr"])
        XCTAssertNil(open.inlineWidget?.chosen)

        let answeredJSON = json.replacingOccurrences(
            of: "\"replies\":[\"Zeig mehr\"]",
            with: "\"replies\":[\"Zeig mehr\"],\"chosen\":{\"item\":0}"
        )
        let answered = try JSONDecoder().decode(StoreMessage.self, from: Data(answeredJSON.utf8))
        XCTAssertEqual(answered.inlineWidget?.chosen, InlineWidgetChoice(item: 0))
        // The answer arrives as an in-place patch of the same message: the row must repaint.
        XCTAssertNotEqual(
            ChatRenderState.messagesRevision(sessionId: "s1", messages: [open]),
            ChatRenderState.messagesRevision(sessionId: "s1", messages: [answered])
        )
    }

    @MainActor
    func testInlineWidgetChartDrawsInTheThemeInk() {
        let svg = #"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 405"><text x="10" y="20" fill="currentColor">Jan</text></svg>"#
        XCTAssertNotNil(InlineWidgetChartView.image(svg: svg, ink: "#E5E7EB"))
        XCTAssertNil(InlineWidgetChartView.image(svg: "<div></div>", ink: "#E5E7EB"))
        XCTAssertEqual(
            InlineWidgetChartView.hex(Color.Resolved(red: 1, green: 0.5, blue: 0)),
            "#FF8000"
        )
    }

    func testMessagesRevisionChangesWhenTurnPresentationAttaches() {
        let base = [
            message(id: "a1", order: 0, role: .assistant, text: "Done")
        ]
        var withRail = message(id: "a1", order: 0, role: .assistant, text: "Done")
        withRail.turnPresentation = LiveTurnPresentation(
            turnId: "turn-1",
            steps: [
                TurnStepSnapshot(
                    id: "step-1",
                    kind: .tool,
                    phase: .completed,
                    title: "Read",
                    summary: "src/a.ts",
                    subtitle: "src/a.ts",
                    icon: .read,
                    reasoning: nil,
                    toolCallId: "c1",
                    toolName: "workspace_read",
                    argsPreview: nil,
                    startedAt: 1,
                    completedAt: 2
                )
            ],
            startedAt: 1,
            collapseSummary: "Read 1 file"
        )

        XCTAssertNotEqual(
            ChatRenderState.messagesRevision(sessionId: "s1", messages: base),
            ChatRenderState.messagesRevision(sessionId: "s1", messages: [withRail])
        )
    }

    private func userItem(id: String, order: Int) -> ChatTimelineItem {
        .user(UserMessagePresentation(
            message: message(id: id, order: order, role: .user, text: "Hi"),
            footerTimestamp: ""
        ))
    }

    private func assistantItem(id: String, order: Int) -> ChatTimelineItem {
        .assistant(AssistantMessagePresentation(
            message: message(id: id, order: order, role: .assistant, text: "Hello"),
            precedingUserMessage: nil,
            citations: [],
            markdownText: "Hello",
            copyText: "Hello",
            footerTimestamp: ""
        ))
    }

    // MARK: - Browse window against a document with live content below the frozen rows

    /// Leading padding + loading row above, bottom padding below the frozen rows.
    private let leadingExtent: CGFloat = 90
    private let bottomPadding: CGFloat = 9

    private func assertWindowCoversClip(
        _ slice: ChatTimelineViewportSlice,
        heights: [CGFloat],
        clipTopInFrozenRows: CGFloat,
        visible: CGFloat,
        file: StaticString = #filePath,
        line: UInt = #line
    ) {
        let mounted = heights[slice.range].reduce(0, +)
        XCTAssertLessThanOrEqual(slice.topSpacer, clipTopInFrozenRows, "window starts below the clip", file: file, line: line)
        XCTAssertGreaterThanOrEqual(
            slice.topSpacer + mounted, clipTopInFrozenRows + visible, "window ends above the clip", file: file, line: line
        )
    }

    func testViewportSliceFlickedToTopMountsTheFirstRows() {
        // 106 never-mounted rows at the 96/160 estimates, then the 14 mounted tail rows at 3,500 pt.
        let heights: [CGFloat] = (0..<120).map { $0 >= 106 ? 3_500 : ($0 % 2 == 0 ? 96 : 160) }
        let visible: CGFloat = 800
        let documentHeight = leadingExtent + heights.reduce(0, +) + bottomPadding
        let slice = ChatRenderState.viewportSlice(
            itemCount: heights.count,
            heightAtIndex: { heights[$0] },
            scrollOffset: 0,
            visibleHeight: visible,
            followingLatest: false,
            distanceFromBottom: ChatRenderState.viewportBucket(documentHeight - visible),
            trailingExtent: bottomPadding
        )
        XCTAssertEqual(slice.start, 0)
        XCTAssertEqual(slice.topSpacer, 0)
        assertWindowCoversClip(slice, heights: heights, clipTopInFrozenRows: 0, visible: visible)
    }

    func testViewportSliceFollowsTheClipBelowATallLiveTurn() {
        // 120 rows of 700 pt, a 3,400 pt live turn under them, the reader 20,000 pt down.
        let heights = [CGFloat](repeating: 700, count: 120)
        let visible: CGFloat = 800
        let trailing: CGFloat = 3_400 + bottomPadding
        let documentHeight = leadingExtent + heights.reduce(0, +) + trailing
        let clipTop: CGFloat = 20_000
        let distance = ChatRenderState.viewportBucket(documentHeight - visible - clipTop)
        let slice = ChatRenderState.viewportSlice(
            itemCount: heights.count,
            heightAtIndex: { heights[$0] },
            scrollOffset: clipTop,
            visibleHeight: visible,
            followingLatest: false,
            distanceFromBottom: distance,
            trailingExtent: trailing
        )
        assertWindowCoversClip(slice, heights: heights, clipTopInFrozenRows: clipTop - leadingExtent, visible: visible)
    }

    func testViewportDocumentOffsetTakesTheTrailingExtentOffTheClipDistance() {
        XCTAssertEqual(
            ChatRenderState.viewportDocumentOffset(
                followingLatest: false, reported: 0, distanceFromBottom: 3_000,
                totalHeight: 8_000, visibleHeight: 700, trailingExtent: 900
            ),
            5_200
        )
        // The clip sits over the live content: the frozen rows' tail window.
        XCTAssertEqual(
            ChatRenderState.viewportDocumentOffset(
                followingLatest: false, reported: 0, distanceFromBottom: 600,
                totalHeight: 8_000, visibleHeight: 700, trailingExtent: 900
            ),
            7_300
        )
        XCTAssertEqual(
            ChatRenderState.viewportDocumentOffset(
                followingLatest: false, reported: 0, distanceFromBottom: 3_000,
                totalHeight: 8_000, visibleHeight: 700, trailingExtent: -50
            ),
            4_300
        )
    }

    private func message(
        id: String,
        order: Int,
        role: StoreRole,
        text: String,
        toolCalls: [ToolCall]? = nil,
        citations: [MessageCitation]? = nil,
        inlineWidget: InlineWidget? = nil
    ) -> StoreMessage {
        StoreMessage(
            id: id,
            order: order,
            role: role,
            text: text,
            reasoning: nil,
            createdAt: 1_700_000_000 + Double(order),
            agentId: nil,
            toolName: nil,
            toolCallId: nil,
            toolCalls: toolCalls,
            attachmentPaths: nil,
            documentAttachments: nil,
            isError: nil,
            checkpointRunId: nil,
            citations: citations,
            inlineWidget: inlineWidget
        )
    }

    func testArtifactQualityWidgetIsKeyedOnRoleNotTitle() throws {
        let tagged = try JSONDecoder().decode(
            InlineWidget.self,
            from: Data(#"{"kind":"checklist","role":"artifact_quality","title":"Qualité"}"#.utf8)
        )
        XCTAssertTrue(tagged.isArtifactQuality)
        let other = try JSONDecoder().decode(
            InlineWidget.self,
            from: Data(#"{"kind":"checklist","role":"other","title":"Artifact QA"}"#.utf8)
        )
        XCTAssertFalse(other.isArtifactQuality)
        let legacy = try JSONDecoder().decode(
            InlineWidget.self,
            from: Data(#"{"kind":"checklist","title":"Artifact QA"}"#.utf8)
        )
        XCTAssertTrue(legacy.isArtifactQuality)
    }
}
