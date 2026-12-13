import AppKit
import SwiftUI
import XCTest
@testable import Mokun

@MainActor
final class ChatTimelineViewModelTests: XCTestCase {
    func testSettlingFilterHidesOnTerminalPhase() {
        let viewModel = ChatTimelineViewModel()
        viewModel.settlingReveal = SettlingAssistantReveal(
            assistantMessageId: "a1",
            text: "hello",
            reasoning: nil
        )

        XCTAssertEqual(viewModel.settlingAssistantIdForFilter(generationPhase: "running"), "a1")
        XCTAssertNil(viewModel.settlingAssistantIdForFilter(generationPhase: "stopped"))
        XCTAssertNil(viewModel.settlingAssistantIdForFilter(generationPhase: "failed"))
    }

    func testTrailingExtentChangesOnlyAcrossViewportBuckets() {
        let viewModel = ChatTimelineViewModel()
        let step = ChatRenderState.viewportQuantize
        viewModel.noteTrailingExtent(step * 21 - 3)
        XCTAssertEqual(viewModel.trailingExtent, step * 21)
        viewModel.noteTrailingExtent(step * 21 + 3)
        XCTAssertEqual(viewModel.trailingExtent, step * 21)
        viewModel.noteTrailingExtent(step * 22 - 3)
        XCTAssertEqual(viewModel.trailingExtent, step * 22)
    }

    func testObservedViewportMovesOnlyAcrossViewportBuckets() {
        let viewModel = ChatTimelineViewModel()
        let step = ChatRenderState.viewportQuantize
        viewModel.noteClipMetrics(ChatClipMetrics(documentTopOffset: step * 4, distanceFromBottom: step * 9, visibleHeight: 720))
        let settled = viewModel.viewport
        XCTAssertEqual(settled.documentTopOffset, step * 4)
        XCTAssertEqual(settled.distanceFromBottom, step * 9)
        XCTAssertEqual(settled.visibleHeight, 720)

        XCTAssertTrue(viewModel.noteClipMetrics(
            ChatClipMetrics(documentTopOffset: step * 4 + 5, distanceFromBottom: step * 9 - 5, visibleHeight: 720)
        ))
        XCTAssertEqual(viewModel.viewport, settled, "a scroll inside one bucket must not change observed state")
        XCTAssertEqual(viewModel.clipMetrics.documentTopOffset, step * 4 + 5)

        viewModel.noteClipMetrics(ChatClipMetrics(documentTopOffset: step * 5, distanceFromBottom: step * 8, visibleHeight: 0))
        XCTAssertEqual(viewModel.viewport.documentTopOffset, step * 5)
        XCTAssertEqual(viewModel.viewport.visibleHeight, 720, "an unlaid clip keeps the last height")
    }

    func testClearSettlingIfMatchesOnlyTarget() {
        let viewModel = ChatTimelineViewModel()
        viewModel.settlingReveal = SettlingAssistantReveal(
            assistantMessageId: "a1",
            text: "hello",
            reasoning: nil
        )
        viewModel.clearSettlingIfMatches("other")
        XCTAssertEqual(viewModel.settlingReveal?.assistantMessageId, "a1")
        viewModel.clearSettlingIfMatches("a1")
        XCTAssertNil(viewModel.settlingReveal)
    }

    func testExpandLoadedBlockCountUsesRenderStateWindow() {
        let viewModel = ChatTimelineViewModel()
        viewModel.loadedBlockCount = 80
        viewModel.expandLoadedBlockCount(totalHint: 200)
        XCTAssertEqual(
            viewModel.loadedBlockCount,
            ChatRenderState.expandedCount(current: 80, increment: 60, total: 200)
        )
    }

    func testVisualPlanIsReusedUntilItsInputsChange() {
        let viewModel = ChatTimelineViewModel()
        let key = ChatVisualTimelinePlanCacheKey(
            displayedSessionId: "session",
            transcriptRevision: "r1",
            historyEpoch: 1,
            blocksVersion: 2,
            loadedBlockCount: 80,
            isGenerating: true,
            activeToolName: nil,
            coveredToolCallIds: []
        )
        var buildCount = 0
        let build = {
            buildCount += 1
            return ChatVisualTimelinePlan.build(
                cachedBlocks: [],
                loadedCount: key.loadedBlockCount,
                liveWork: nil,
                isGenerating: key.isGenerating
            )
        }

        _ = viewModel.visualPlan(for: key, build: build)
        _ = viewModel.visualPlan(for: key, build: build)
        XCTAssertEqual(buildCount, 1)

        let changedKey = ChatVisualTimelinePlanCacheKey(
            displayedSessionId: key.displayedSessionId,
            transcriptRevision: key.transcriptRevision,
            historyEpoch: key.historyEpoch,
            blocksVersion: key.blocksVersion,
            loadedBlockCount: key.loadedBlockCount + 1,
            isGenerating: key.isGenerating,
            activeToolName: key.activeToolName,
            coveredToolCallIds: key.coveredToolCallIds
        )
        _ = viewModel.visualPlan(for: changedKey) {
            buildCount += 1
            return ChatVisualTimelinePlan.build(
                cachedBlocks: [],
                loadedCount: changedKey.loadedBlockCount,
                liveWork: nil,
                isGenerating: changedKey.isGenerating
            )
        }
        XCTAssertEqual(buildCount, 2)
    }

    func testResetLayoutViewportClearsPaginationArm() {
        let viewModel = ChatTimelineViewModel()
        viewModel.olderPaginationArmed = true
        viewModel.resetLayoutViewport()
        XCTAssertFalse(viewModel.olderPaginationArmed)
    }

    func testMountedRowHeightBurstPublishesOneViewportEpochWithLatestMeasurement() async {
        let viewModel = ChatTimelineViewModel()

        viewModel.recordMountedRowHeights(
            ["turn": 120],
            quietPeriod: .milliseconds(35),
            maxWait: .milliseconds(200)
        )
        XCTAssertEqual(viewModel.rowHeights.height(for: "turn", fallback: 1), 120)
        XCTAssertEqual(viewModel.rowHeightEpoch, 0)

        try? await Task.sleep(for: .milliseconds(20))
        viewModel.recordMountedRowHeights(
            ["turn": 260],
            quietPeriod: .milliseconds(35),
            maxWait: .milliseconds(200)
        )
        try? await Task.sleep(for: .milliseconds(20))
        XCTAssertEqual(viewModel.rowHeightEpoch, 0, "Intermediate layout frames should not each invalidate the viewport")

        try? await Task.sleep(for: .milliseconds(30))
        XCTAssertEqual(viewModel.rowHeightEpoch, 1)
        XCTAssertEqual(viewModel.rowHeights.height(for: "turn", fallback: 1), 260)
    }

    func testMountedRowHeightCommitHasMaxWaitDuringContinuousMeasurements() async {
        let viewModel = ChatTimelineViewModel()
        for height in stride(from: 100, through: 150, by: 10) {
            viewModel.recordMountedRowHeights(
                ["turn": CGFloat(height)],
                quietPeriod: .milliseconds(80),
                maxWait: .milliseconds(40)
            )
            try? await Task.sleep(for: .milliseconds(10))
        }

        XCTAssertGreaterThan(viewModel.rowHeightEpoch, 0, "Continuous layout changes must not starve viewport refreshes")
        try? await Task.sleep(for: .milliseconds(100))
        XCTAssertGreaterThanOrEqual(viewModel.rowHeightEpoch, 2)
        XCTAssertEqual(viewModel.rowHeights.height(for: "turn", fallback: 1), 150)
    }

    func testResetLayoutViewportCancelsPendingRowHeightCommit() async {
        let viewModel = ChatTimelineViewModel()
        viewModel.recordMountedRowHeights(
            ["turn": 300],
            quietPeriod: .milliseconds(50),
            maxWait: .milliseconds(100)
        )

        viewModel.resetLayoutViewport()
        try? await Task.sleep(for: .milliseconds(120))

        XCTAssertEqual(viewModel.rowHeightEpoch, 0)
        XCTAssertEqual(viewModel.rowHeights.height(for: "turn", fallback: 1), 1)
    }

    func testCancelPendingWorkPublishesFinalMountedHeight() {
        let viewModel = ChatTimelineViewModel()
        viewModel.recordMountedRowHeights(
            ["turn": 240],
            quietPeriod: .seconds(1),
            maxWait: .seconds(2)
        )

        viewModel.cancelPendingWork()

        XCTAssertEqual(viewModel.rowHeightEpoch, 1)
        XCTAssertEqual(viewModel.rowHeights.height(for: "turn", fallback: 1), 240)
    }

    func testAnchorRegistryForwardsMeasuredRowHeightsToTheHeightCache() {
        let viewModel = ChatTimelineViewModel()
        viewModel.anchors.noteRowHeight("turn", 140)
        XCTAssertEqual(viewModel.rowHeights.height(for: "turn", fallback: 1), 140)
    }

    func testResetLayoutViewportHoldsTheTailAnchor() {
        let viewModel = ChatTimelineViewModel()
        viewModel.resetLayoutViewport()
        XCTAssertEqual(viewModel.anchors.anchor, .tail)
    }

    func testClipMetricsReportWhetherAnythingChanged() {
        let viewModel = ChatTimelineViewModel()
        let metrics = ChatClipMetrics(documentTopOffset: 400, distanceFromBottom: 900, visibleHeight: 600)
        XCTAssertTrue(viewModel.noteClipMetrics(metrics))
        XCTAssertFalse(viewModel.noteClipMetrics(metrics))
        XCTAssertEqual(viewModel.clipMetrics, metrics)
    }

    func testWaitForBuildReturnsCommittedRevisionAndHonorsCancellation() async {
        let viewModel = ChatTimelineViewModel()
        viewModel.cachedBlocksVersion = 3
        let alreadyCommitted = await viewModel.waitForBuild(after: 2)
        XCTAssertEqual(alreadyCommitted, 3)

        let waiting = Task { await viewModel.waitForBuild(after: 3) }
        waiting.cancel()
        let cancelledResult = await waiting.value
        XCTAssertNil(cancelledResult)
    }

    func testViewModelCleanupResumesPendingBuildWaitersOnce() async {
        let viewModel = ChatTimelineViewModel()
        let buildWaiter = Task { await viewModel.waitForBuild(after: 0) }
        await Task.yield()

        viewModel.cancelPendingWork()

        let buildResult = await buildWaiter.value
        XCTAssertNil(buildResult)

        let resetWaiter = Task { await viewModel.waitForBuild(after: 0) }
        await Task.yield()
        viewModel.resetLayoutViewport()
        let resetResult = await resetWaiter.value
        XCTAssertNil(resetResult)
    }

    func testOlderPageGuardIsSingleFlightAndWakesWaiters() async {
        let viewModel = ChatTimelineViewModel()
        XCTAssertTrue(viewModel.beginOlderTranscriptLoad())
        XCTAssertFalse(viewModel.beginOlderTranscriptLoad())

        let waiter = Task { await viewModel.waitForOlderTranscriptIdle() }
        await Task.yield()
        viewModel.endOlderTranscriptLoad()
        await waiter.value
        XCTAssertFalse(viewModel.isLoadingOlderTranscript)
        XCTAssertTrue(viewModel.beginOlderTranscriptLoad())
    }

    func testAnchorJumpMarksTheEntryUntilItsWorkEndsAndReplacementKeepsTheMarker() async {
        let viewModel = ChatTimelineViewModel()
        viewModel.startAnchorJump(to: "m1") { try? await Task.sleep(for: .seconds(30)) }
        XCTAssertEqual(viewModel.loadingAnchorMessageId, "m1")

        var finished = false
        viewModel.startAnchorJump(to: "m2") { finished = true }
        XCTAssertEqual(viewModel.loadingAnchorMessageId, "m2")
        for _ in 0..<50 where viewModel.loadingAnchorMessageId != nil { await Task.yield() }
        XCTAssertTrue(finished)
        XCTAssertNil(viewModel.loadingAnchorMessageId)
    }

    func testCancelPendingWorkClearsTheAnchorMarkerAndWakesOlderWaiters() async {
        let viewModel = ChatTimelineViewModel()
        viewModel.startAnchorJump(to: "m1") { try? await Task.sleep(for: .seconds(30)) }
        XCTAssertTrue(viewModel.beginOlderTranscriptLoad())
        let waiter = Task { await viewModel.waitForOlderTranscriptIdle() }
        await Task.yield()

        viewModel.cancelPendingWork()

        await waiter.value
        XCTAssertNil(viewModel.loadingAnchorMessageId)
    }

    func testOlderPrefetchCompletionAdvancesPaginationEpoch() {
        let viewModel = ChatTimelineViewModel()
        XCTAssertFalse(viewModel.isOlderPrefetchInFlight)
        XCTAssertEqual(viewModel.olderPrefetchCompletionEpoch, 0)

        viewModel.beginOlderPrefetch()
        XCTAssertTrue(viewModel.isOlderPrefetchInFlight)
        viewModel.finishOlderPrefetch()
        XCTAssertFalse(viewModel.isOlderPrefetchInFlight)
        XCTAssertEqual(viewModel.olderPrefetchCompletionEpoch, 1)

        viewModel.finishOlderPrefetch()
        XCTAssertEqual(viewModel.olderPrefetchCompletionEpoch, 1)
    }
}

// MARK: - Hosted scroll anchoring

@MainActor
private final class AnchorHarnessModel: ObservableObject {
    @Published var topSpacer: CGFloat = 0
    @Published var firstRow = 0
    @Published var rowCount: Int

    init(rowCount: Int) {
        self.rowCount = rowCount
    }
}

private struct AnchorHarness: View {
    static let rowHeight: CGFloat = 50
    static let viewportHeight: CGFloat = 300

    @ObservedObject var model: AnchorHarnessModel
    let registry: ChatScrollAnchorRegistry

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                Color.clear.frame(height: model.topSpacer)
                ForEach(model.firstRow..<model.rowCount, id: \.self) { index in
                    Rectangle()
                        .fill(index.isMultiple(of: 2) ? Color.blue : Color.green)
                        .frame(height: Self.rowHeight)
                        .background { ChatRowAnchorProbe(rowId: "row\(index)", registry: registry) }
                }
            }
        }
        .frame(width: 400, height: Self.viewportHeight)
    }
}

/// Real SwiftUI ScrollView in a window, real probes, real registry: content
/// growing above the clip must not move what the reader is looking at.
@MainActor
final class ChatScrollAnchoringHostedTests: XCTestCase {
    private struct Fixture {
        let window: NSWindow
        let model: AnchorHarnessModel
        let registry: ChatScrollAnchorRegistry
        let scrollView: NSScrollView
    }

    private func makeFixture(rows: Int, followTail: Bool = false) throws -> Fixture {
        let model = AnchorHarnessModel(rowCount: rows)
        let registry = ChatScrollAnchorRegistry()
        registry.followTail = followTail
        let host = NSHostingView(rootView: AnchorHarness(model: model, registry: registry))
        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 400, height: AnchorHarness.viewportHeight),
            styleMask: [.titled],
            backing: .buffered,
            defer: false
        )
        window.contentView = host
        window.orderFrontRegardless()
        pump(0.3)
        let scrollView = try XCTUnwrap(Self.firstScrollView(in: host))
        return Fixture(window: window, model: model, registry: registry, scrollView: scrollView)
    }

    private func pump(_ seconds: TimeInterval) {
        RunLoop.main.run(until: Date().addingTimeInterval(seconds))
    }

    private func scrollClip(_ fixture: Fixture, toDocumentTop top: CGFloat) {
        let clip = fixture.scrollView.contentView
        let originY = ChatScrollAnchoring.clipOriginY(
            documentTop: top,
            visibleHeight: clip.bounds.height,
            documentHeight: fixture.scrollView.documentView?.frame.height ?? 0,
            isFlipped: clip.isFlipped
        )
        clip.scroll(to: NSPoint(x: clip.bounds.origin.x, y: originY))
        fixture.scrollView.reflectScrolledClipView(clip)
        pump(0.1)
    }

    private func windowRect(ofRow rowId: String, in fixture: Fixture) throws -> CGRect {
        let probe = try XCTUnwrap(Self.probe(rowId, in: try XCTUnwrap(fixture.window.contentView)))
        return probe.convert(probe.bounds, to: nil)
    }

    private func clipMetrics(_ fixture: Fixture) -> ChatClipMetrics {
        ChatScrollClip.metrics(in: fixture.scrollView)
    }

    func testGrowingTheSpacerAboveTheClipKeepsTheAnchorRowStationary() throws {
        let fixture = try makeFixture(rows: 40)
        defer { fixture.window.orderOut(nil) }
        scrollClip(fixture, toDocumentTop: 1_010)
        XCTAssertEqual(clipMetrics(fixture).documentTopOffset, 1_010, accuracy: 1)
        let before = try windowRect(ofRow: "row20", in: fixture)

        fixture.model.topSpacer = 300
        pump(0.3)

        let after = try windowRect(ofRow: "row20", in: fixture)
        XCTAssertEqual(after.minY, before.minY, accuracy: 1)
        XCTAssertEqual(after.height, before.height, accuracy: 1)
        XCTAssertEqual(clipMetrics(fixture).documentTopOffset, 1_310, accuracy: 1)
        guard case .row(let id, _) = fixture.registry.anchor else {
            return XCTFail("a browsing clip anchors on a row, got \(String(describing: fixture.registry.anchor))")
        }
        XCTAssertEqual(id, "row20")
    }

    func testClipAtTheTailStaysAtTheTailWhenRowsAreAppended() throws {
        let fixture = try makeFixture(rows: 40)
        defer { fixture.window.orderOut(nil) }
        let documentHeight = try XCTUnwrap(fixture.scrollView.documentView).frame.height
        scrollClip(fixture, toDocumentTop: documentHeight - AnchorHarness.viewportHeight)
        XCTAssertEqual(fixture.registry.anchor, .tail)

        fixture.model.rowCount = 50
        pump(0.3)

        let metrics = clipMetrics(fixture)
        XCTAssertEqual(metrics.distanceFromBottom, 0, accuracy: 1)
        XCTAssertEqual(
            metrics.documentTopOffset,
            documentHeight + 10 * AnchorHarness.rowHeight - AnchorHarness.viewportHeight,
            accuracy: 1
        )
        XCTAssertEqual(fixture.registry.anchor, .tail)
    }

    func testProgrammaticScrollWithoutHeightChangeMovesTheAnchor() throws {
        let fixture = try makeFixture(rows: 40)
        defer { fixture.window.orderOut(nil) }
        scrollClip(fixture, toDocumentTop: 1_010)
        scrollClip(fixture, toDocumentTop: 510)
        let before = try windowRect(ofRow: "row10", in: fixture)

        fixture.model.topSpacer = 300
        pump(0.3)

        let after = try windowRect(ofRow: "row10", in: fixture)
        XCTAssertEqual(after.minY, before.minY, accuracy: 1)
        XCTAssertEqual(clipMetrics(fixture).documentTopOffset, 810, accuracy: 1)
    }

    func testPrependingRowsAtTheDocumentTopLeavesTheClipOffTheTop() throws {
        let fixture = try makeFixture(rows: 40)
        defer { fixture.window.orderOut(nil) }
        scrollClip(fixture, toDocumentTop: 200)
        scrollClip(fixture, toDocumentTop: 0)
        XCTAssertTrue(ChatRenderState.isAtDocumentTop(
            documentTopOffset: clipMetrics(fixture).documentTopOffset,
            hasLeftBottom: true
        ))
        let before = try windowRect(ofRow: "row0", in: fixture)

        fixture.model.firstRow = -12
        pump(0.3)

        let after = try windowRect(ofRow: "row0", in: fixture)
        XCTAssertEqual(after.minY, before.minY, accuracy: 1)
        let offset = clipMetrics(fixture).documentTopOffset
        XCTAssertEqual(offset, 12 * AnchorHarness.rowHeight, accuracy: 1)
        XCTAssertGreaterThan(offset, ChatRenderState.documentTopArmThreshold)
        XCTAssertFalse(ChatRenderState.isAtDocumentTop(documentTopOffset: offset, hasLeftBottom: true))
    }

    func testPrependingRowsAboveAScrolledClipKeepsTheVisibleRowStationary() throws {
        let fixture = try makeFixture(rows: 40)
        defer { fixture.window.orderOut(nil) }
        scrollClip(fixture, toDocumentTop: 610)
        let before = try windowRect(ofRow: "row12", in: fixture)

        fixture.model.firstRow = -20
        pump(0.3)

        let after = try windowRect(ofRow: "row12", in: fixture)
        XCTAssertEqual(after.minY, before.minY, accuracy: 1)
        XCTAssertEqual(clipMetrics(fixture).documentTopOffset, 610 + 20 * AnchorHarness.rowHeight, accuracy: 1)
    }

    /// Past the registry's settle window (`MokunMotion.standardDuration`).
    private static let settlePump = MokunMotion.standardDuration + 0.3

    func testFollowingClipThatLandedShortSettlesOntoTheTail() throws {
        let fixture = try makeFixture(rows: 40, followTail: true)
        defer { fixture.window.orderOut(nil) }
        let documentHeight = try XCTUnwrap(fixture.scrollView.documentView).frame.height
        XCTAssertEqual(clipMetrics(fixture).distanceFromBottom, 0, accuracy: 1)

        scrollClip(fixture, toDocumentTop: documentHeight - AnchorHarness.viewportHeight - 300)
        pump(Self.settlePump)

        XCTAssertEqual(clipMetrics(fixture).distanceFromBottom, 0, accuracy: 1)
        XCTAssertEqual(fixture.registry.anchor, .tail)
    }

    func testFollowingClipThatLandedShortReachesTheTailWhenTheDocumentGrows() throws {
        let fixture = try makeFixture(rows: 40, followTail: true)
        defer { fixture.window.orderOut(nil) }
        let documentHeight = try XCTUnwrap(fixture.scrollView.documentView).frame.height
        scrollClip(fixture, toDocumentTop: documentHeight - AnchorHarness.viewportHeight - 300)

        fixture.model.rowCount = 50
        pump(0.3)

        XCTAssertEqual(clipMetrics(fixture).distanceFromBottom, 0, accuracy: 1)
        XCTAssertEqual(fixture.registry.anchor, .tail)
    }

    func testLeavingFollowModeStopsPullingTheClipToTheTail() throws {
        let fixture = try makeFixture(rows: 40, followTail: true)
        defer { fixture.window.orderOut(nil) }
        let documentHeight = try XCTUnwrap(fixture.scrollView.documentView).frame.height
        fixture.registry.followTail = false

        scrollClip(fixture, toDocumentTop: documentHeight - AnchorHarness.viewportHeight - 300)
        pump(Self.settlePump)

        XCTAssertEqual(clipMetrics(fixture).distanceFromBottom, 300, accuracy: 1)
        guard case .row = fixture.registry.anchor else {
            return XCTFail("a browsing clip anchors on a row, got \(String(describing: fixture.registry.anchor))")
        }
    }

    func testBrowsingClipStaysWhereAProgrammaticScrollPutIt() throws {
        let fixture = try makeFixture(rows: 40)
        defer { fixture.window.orderOut(nil) }
        scrollClip(fixture, toDocumentTop: 700)
        pump(Self.settlePump)
        XCTAssertEqual(clipMetrics(fixture).documentTopOffset, 700, accuracy: 1)
    }

    func testResumingFollowPullsABrowsingClipToTheTail() throws {
        let fixture = try makeFixture(rows: 40)
        defer { fixture.window.orderOut(nil) }
        scrollClip(fixture, toDocumentTop: 700)

        fixture.registry.followTail = true

        XCTAssertEqual(clipMetrics(fixture).distanceFromBottom, 0, accuracy: 1)
    }

    func testProgrammaticScrollIsNotAUserScroll() throws {
        let fixture = try makeFixture(rows: 40)
        defer { fixture.window.orderOut(nil) }
        var userScrolls = 0
        let observation = ChatClipObservation(
            scrollView: fixture.scrollView,
            queue: nil,
            onBoundsChange: {},
            onLiveScrollStart: { userScrolls += 1 }
        )

        scrollClip(fixture, toDocumentTop: 700)
        fixture.model.topSpacer = 300
        pump(0.3)

        XCTAssertEqual(userScrolls, 0)
        withExtendedLifetime(observation) {}
    }

    func testALiveScrollSessionIsOneUserScrollMomentumIncluded() throws {
        let fixture = try makeFixture(rows: 40)
        defer { fixture.window.orderOut(nil) }
        var userScrolls = 0
        let observation = ChatClipObservation(
            scrollView: fixture.scrollView,
            queue: nil,
            onBoundsChange: {},
            onLiveScrollStart: { userScrolls += 1 }
        )
        let center = NotificationCenter.default

        center.post(name: NSScrollView.willStartLiveScrollNotification, object: fixture.scrollView)
        XCTAssertEqual(userScrolls, 1, "delivered synchronously, before the clip moves")
        for _ in 0..<5 {
            center.post(name: NSScrollView.didLiveScrollNotification, object: fixture.scrollView)
        }
        XCTAssertEqual(userScrolls, 1)
        center.post(name: NSScrollView.didEndLiveScrollNotification, object: fixture.scrollView)
        center.post(name: NSScrollView.willStartLiveScrollNotification, object: fixture.scrollView)
        XCTAssertEqual(userScrolls, 2)
        withExtendedLifetime(observation) {}
    }

    func testAnotherScrollViewsLiveScrollIsNotOurUserScroll() throws {
        let fixture = try makeFixture(rows: 40)
        defer { fixture.window.orderOut(nil) }
        var userScrolls = 0
        let observation = ChatClipObservation(
            scrollView: fixture.scrollView,
            queue: nil,
            onBoundsChange: {},
            onLiveScrollStart: { userScrolls += 1 }
        )

        NotificationCenter.default.post(name: NSScrollView.willStartLiveScrollNotification, object: NSScrollView())

        XCTAssertEqual(userScrolls, 0)
        withExtendedLifetime(observation) {}
    }

    // MARK: Jump to a row

    private func jumpRequest(_ rowId: String, distanceFromBottom: CGFloat = 0) -> ChatScrollAnchoring.Jump {
        ChatScrollAnchoring.Jump(rowId: rowId) {
            ChatScrollAnchoring.JumpEstimate(distanceFromBottom: distanceFromBottom, rowHeight: AnchorHarness.rowHeight)
        }
    }

    func testJumpToAMountedRowPlacesItCentredAndReleasesTheAnchorForTheFinalHop() throws {
        let fixture = try makeFixture(rows: 40)
        defer { fixture.window.orderOut(nil) }
        var finished = 0
        fixture.registry.followTail = false

        fixture.registry.jump(to: jumpRequest("row12", distanceFromBottom: 28 * AnchorHarness.rowHeight)) {
            finished += 1
        }
        pump(0.3)

        let clip = try XCTUnwrap(fixture.window.contentView)
        let rect = try windowRect(ofRow: "row12", in: fixture)
        let clipRect = fixture.scrollView.convert(fixture.scrollView.bounds, to: nil)
        XCTAssertEqual(rect.midY, clipRect.midY, accuracy: 1, "a short row is centred in the clip")
        XCTAssertFalse(fixture.registry.hasPendingJump)
        XCTAssertEqual(finished, 1)
        if case .row(let id, _) = fixture.registry.anchor {
            XCTAssertNotEqual(id, "row12", "the final hop starts from a released anchor")
        }
        withExtendedLifetime(clip) {}
    }

    func testLandedRowStaysPutWhileTheSpacerAboveItGrows() throws {
        let fixture = try makeFixture(rows: 40)
        defer { fixture.window.orderOut(nil) }
        fixture.registry.followTail = false
        fixture.registry.jump(to: jumpRequest("row12", distanceFromBottom: 28 * AnchorHarness.rowHeight))
        pump(0.3)
        let before = try windowRect(ofRow: "row12", in: fixture)
        guard case .row(let id, _) = fixture.registry.anchor else {
            return XCTFail("a landed jump anchors on its row, got \(String(describing: fixture.registry.anchor))")
        }
        XCTAssertEqual(id, "row12")

        fixture.model.topSpacer = 400
        pump(0.3)

        XCTAssertEqual(try windowRect(ofRow: "row12", in: fixture).minY, before.minY, accuracy: 1)
    }

    func testJumpToARowThatMountsLaterWaitsForItsProbeAndLandsIt() throws {
        let fixture = try makeFixture(rows: 20)
        defer { fixture.window.orderOut(nil) }
        fixture.registry.followTail = false

        fixture.registry.jump(to: jumpRequest("row30"))
        pump(0.2)
        XCTAssertTrue(fixture.registry.hasPendingJump, "the row is not mounted yet")

        fixture.model.rowCount = 40
        pump(0.3)

        XCTAssertFalse(fixture.registry.hasPendingJump)
        let rect = try windowRect(ofRow: "row30", in: fixture)
        let clipRect = fixture.scrollView.convert(fixture.scrollView.bounds, to: nil)
        XCTAssertEqual(rect.midY, clipRect.midY, accuracy: 1)
    }

    func testAUserScrollEndsAPendingJump() throws {
        let fixture = try makeFixture(rows: 20)
        defer { fixture.window.orderOut(nil) }
        fixture.registry.followTail = false
        fixture.registry.jump(to: jumpRequest("row30"))
        pump(0.2)
        XCTAssertTrue(fixture.registry.hasPendingJump)

        NotificationCenter.default.post(name: NSScrollView.willStartLiveScrollNotification, object: fixture.scrollView)
        XCTAssertFalse(fixture.registry.hasPendingJump)

        scrollClip(fixture, toDocumentTop: 300)
        fixture.model.rowCount = 40
        pump(0.3)
        XCTAssertEqual(clipMetrics(fixture).documentTopOffset, 300, accuracy: 1, "the late row does not pull the reader")
    }

    func testMomentumOfAnEarlierFlickDoesNotEndAPendingJump() throws {
        let fixture = try makeFixture(rows: 20)
        defer { fixture.window.orderOut(nil) }
        fixture.registry.followTail = false
        let center = NotificationCenter.default
        center.post(name: NSScrollView.willStartLiveScrollNotification, object: fixture.scrollView)

        fixture.registry.jump(to: jumpRequest("row30"))
        pump(0.2)
        scrollClip(fixture, toDocumentTop: 120)
        XCTAssertTrue(fixture.registry.hasPendingJump, "the flick began before the click")

        center.post(name: NSScrollView.didEndLiveScrollNotification, object: fixture.scrollView)
        fixture.model.rowCount = 40
        pump(0.3)
        XCTAssertFalse(fixture.registry.hasPendingJump)
        let rect = try windowRect(ofRow: "row30", in: fixture)
        let clipRect = fixture.scrollView.convert(fixture.scrollView.bounds, to: nil)
        XCTAssertEqual(rect.midY, clipRect.midY, accuracy: 1)
    }

    func testResumingFollowAndANewerJumpEndThePendingOne() throws {
        let fixture = try makeFixture(rows: 20)
        defer { fixture.window.orderOut(nil) }
        fixture.registry.followTail = false
        fixture.registry.jump(to: jumpRequest("row30"))
        fixture.registry.followTail = true
        XCTAssertFalse(fixture.registry.hasPendingJump)

        fixture.registry.followTail = false
        var firstFinished = 0
        fixture.registry.jump(to: jumpRequest("row31")) { firstFinished += 1 }
        fixture.registry.jump(to: jumpRequest("row5"))
        pump(0.3)
        XCTAssertFalse(fixture.registry.hasPendingJump)
        XCTAssertEqual(firstFinished, 0, "a replaced jump never runs its finish")
    }

    func testJumpEndsAndFinishesWhenLayoutPassesKeepMissingTheRow() throws {
        let fixture = try makeFixture(rows: 20)
        defer { fixture.window.orderOut(nil) }
        fixture.registry.followTail = false
        var finished = 0
        fixture.registry.jump(to: jumpRequest("ghost", distanceFromBottom: 10_000)) { finished += 1 }

        for count in 21...(20 + ChatScrollAnchoring.jumpPassesWithoutRow) {
            XCTAssertTrue(fixture.registry.hasPendingJump)
            fixture.model.rowCount = count
            pump(0.2)
        }

        XCTAssertFalse(fixture.registry.hasPendingJump)
        XCTAssertEqual(finished, 1)
    }

    private static func firstScrollView(in view: NSView) -> NSScrollView? {
        if let scrollView = view as? NSScrollView { return scrollView }
        return view.subviews.lazy.compactMap(firstScrollView(in:)).first
    }

    private static func probe(_ rowId: String, in view: NSView) -> ChatRowAnchorProbe.ProbeView? {
        if let probe = view as? ChatRowAnchorProbe.ProbeView, probe.rowId == rowId { return probe }
        return view.subviews.lazy.compactMap { probe(rowId, in: $0) }.first
    }
}

/// The real ContentView: only the user can take the clip off the tail while it follows.
@MainActor
final class ChatScrollFollowHostedTests: XCTestCase {
    private static let settleWindowMs = (MokunMotion.standardDuration + 0.4) * 1_000

    private func openFollowingChat() async throws -> (PerfHarness, NSScrollView) {
        let messages = PerfFixtures.transcript(prefix: "follow", rows: 40, assistantBytes: 6_000, seed: 3)
        let state = try PerfFixtures.stateJSON(sessionId: "chat_follow", messages: messages)
        let harness = try PerfHarness(initial: state)
        await harness.settle()
        let scrollView = try XCTUnwrap(harness.transcriptScrollView())
        await wait(harness, milliseconds: 600)
        XCTAssertEqual(ChatScrollClip.metrics(in: scrollView).distanceFromBottom, 0, accuracy: 2)
        return (harness, scrollView)
    }

    private func wait(_ harness: PerfHarness, milliseconds: Double) async {
        let end = PerfClock.wall() + milliseconds
        while PerfClock.wall() < end { await harness.flush() }
    }

    /// Moves the clip the way layout lag does: no wheel, no gesture.
    private func moveClipUp(_ scrollView: NSScrollView, by distance: CGFloat) {
        let clip = scrollView.contentView
        let origin = clip.bounds.origin
        let documentHeight = scrollView.documentView?.frame.height ?? 0
        let maxTop = max(0, documentHeight - clip.bounds.height)
        let target = ChatScrollAnchoring.clipOriginY(
            documentTop: max(0, maxTop - distance),
            visibleHeight: clip.bounds.height,
            documentHeight: documentHeight,
            isFlipped: clip.isFlipped
        )
        clip.scroll(to: NSPoint(x: origin.x, y: target))
        scrollView.reflectScrolledClipView(clip)
    }

    func testClipPushedOffTheTailWithoutUserScrollIsPulledBackWhileFollowing() async throws {
        let (harness, scrollView) = try await openFollowingChat()
        defer { harness.close() }

        moveClipUp(scrollView, by: 400)
        await wait(harness, milliseconds: Self.settleWindowMs)

        XCTAssertEqual(ChatScrollClip.metrics(in: scrollView).distanceFromBottom, 0, accuracy: 2)
    }

    func testClipGrowthOverTheOldPauseThresholdKeepsFollowing() async throws {
        let (harness, scrollView) = try await openFollowingChat()
        defer { harness.close() }

        for lag in [30, 120, 400] as [CGFloat] {
            moveClipUp(scrollView, by: lag)
            await wait(harness, milliseconds: 150)
        }
        await wait(harness, milliseconds: Self.settleWindowMs)

        XCTAssertEqual(ChatScrollClip.metrics(in: scrollView).distanceFromBottom, 0, accuracy: 2)
    }

    func testUserLiveScrollPausesFollowSoTheClipStaysWhereTheUserPutIt() async throws {
        let (harness, scrollView) = try await openFollowingChat()
        defer { harness.close() }
        let center = NotificationCenter.default

        center.post(name: NSScrollView.willStartLiveScrollNotification, object: scrollView)
        moveClipUp(scrollView, by: 400)
        center.post(name: NSScrollView.didEndLiveScrollNotification, object: scrollView)
        await wait(harness, milliseconds: Self.settleWindowMs)

        XCTAssertEqual(ChatScrollClip.metrics(in: scrollView).distanceFromBottom, 400, accuracy: 2)
    }
}
