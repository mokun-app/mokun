import XCTest
@testable import Mokun

/// The paint moments of the Design preview (`reportDesignTiming`): the clock itself, then one moment
/// per kind through the store that starts it. The runtime's side is `design/design-moments.ts`.
@MainActor
final class DesignMomentClockTests: XCTestCase {
    private let ref = "artifacts/landing/index.html"

    /// A clock on a hand-set time whose reports are collected and whose waits are fired by the test.
    @MainActor
    private final class Rig {
        var now: TimeInterval = 100
        var chat: String? = "s1"
        var sent: [(sessionId: String, report: DesignMomentReport)] = []
        var timers: [@MainActor () -> Void] = []
        private(set) var clock: DesignMomentClock!

        init() {
            clock = DesignMomentClock(
                patience: 60,
                now: { [unowned self] in self.now },
                schedule: { [unowned self] _, fire in
                    self.timers.append(fire)
                    return Task {}
                }
            )
            clock.live = { [unowned self] in self.chat }
            clock.send = { [unowned self] sessionId, report in self.sent.append((sessionId, report)) }
        }
    }

    // MARK: Clock

    func testAMomentIsReportedOnceAtTheNextPaintOfALoadOpenedAfterTheAction() {
        let rig = Rig()
        rig.clock.begin(.historyPainted, sessionId: "s1", scope: ref, variant: "undo")
        rig.now = 100.12
        rig.clock.painted(openedAt: 100.05, scope: ref)
        rig.clock.painted(openedAt: 100.10, scope: ref)

        XCTAssertEqual(rig.sent.count, 1)
        XCTAssertEqual(rig.sent.first?.sessionId, "s1")
        XCTAssertEqual(
            rig.sent.first?.report,
            DesignMomentReport(moment: .historyPainted, durationMs: 120, variant: "undo", outcome: .ok)
        )
    }

    func testTheWireParamsAreTheRuntimesShape() {
        let report = DesignMomentReport(moment: .editPainted, durationMs: 80, variant: "style_text", outcome: .failed)
        XCTAssertEqual(report.wireParams["moment"] as? String, "edit_painted")
        XCTAssertEqual(report.wireParams["durationMs"] as? Int, 80)
        XCTAssertEqual(report.wireParams["variant"] as? String, "style_text")
        XCTAssertEqual(report.wireParams["outcome"] as? String, "failed")
        let bare = DesignMomentReport(moment: .refinePainted, durationMs: 1, variant: nil, outcome: .ok)
        XCTAssertNil(bare.wireParams["variant"])
    }

    func testALoadOpenedBeforeTheActionOrAnotherPageDoesNotEndIt() {
        let rig = Rig()
        rig.clock.begin(.editPainted, sessionId: "s1", scope: ref)
        rig.clock.painted(openedAt: 99, scope: ref)
        rig.clock.painted(openedAt: 150, scope: "artifacts/pricing/index.html")
        XCTAssertTrue(rig.sent.isEmpty)
        rig.clock.painted(openedAt: 150, scope: ref)
        XCTAssertEqual(rig.sent.count, 1)
        XCTAssertNil(rig.sent.first?.report.variant)
    }

    func testOneCoalescingMomentWaitsForThePaintAlreadyWaiting() {
        let rig = Rig()
        XCTAssertNotNil(rig.clock.begin(.draftPainted, sessionId: "s1", scope: ref, variant: "first", coalesce: true))
        XCTAssertNil(rig.clock.begin(.draftPainted, sessionId: "s1", scope: ref, variant: "revision", coalesce: true))
        rig.clock.painted(openedAt: 200, scope: ref)
        XCTAssertEqual(rig.sent.map(\.report.variant), ["first"])
        XCTAssertNotNil(rig.clock.begin(.draftPainted, sessionId: "s1", scope: ref, variant: "revision", coalesce: true))
    }

    func testAChatThatIsNotTheDisplayedOneIsNeverReported() {
        let rig = Rig()
        XCTAssertNil(rig.clock.begin(.editPainted, sessionId: "s2", scope: ref))
        rig.clock.begin(.editPainted, sessionId: "s1", scope: ref)
        rig.chat = "s2"
        rig.clock.painted(openedAt: 200, scope: ref)
        XCTAssertTrue(rig.sent.isEmpty)
    }

    func testAFailureIsReportedOnceAndADroppedMomentNever() {
        let rig = Rig()
        let refused = rig.clock.begin(.editPainted, sessionId: "s1", scope: ref, variant: "reorder")
        rig.now = 100.04
        refused?.failed()
        refused?.failed()
        rig.clock.begin(.refinePainted, sessionId: "s1", scope: ref)?.drop()
        rig.clock.painted(openedAt: 200, scope: ref)

        XCTAssertEqual(rig.sent.count, 1)
        XCTAssertEqual(rig.sent.first?.report.outcome, .failed)
        XCTAssertEqual(rig.sent.first?.report.durationMs, 40)
    }

    func testAMomentThatNeverPaintedIsFailedWhenItsWaitIsOver() {
        let rig = Rig()
        rig.clock.begin(.historyPainted, sessionId: "s1", scope: ref, variant: "redo")
        rig.now = 160
        rig.timers.forEach { $0() }
        XCTAssertEqual(rig.sent.map(\.report.outcome), [.failed])
        XCTAssertEqual(rig.sent.first?.report.durationMs, 60_000)
        rig.clock.painted(openedAt: 200, scope: ref)
        XCTAssertEqual(rig.sent.count, 1, "the paint that comes later reports nothing more")
    }

    func testResetDropsWhatWaits() {
        let rig = Rig()
        rig.clock.begin(.editPainted, sessionId: "s1", scope: ref)
        rig.clock.reset()
        rig.clock.painted(openedAt: 200, scope: ref)
        XCTAssertTrue(rig.sent.isEmpty)
    }

    func testASaveIsNamedByTheDistinctKindsItWrites() {
        let changes: [DesignEditRequest] = [
            .style(selector: "h1", props: ["color": "red"]), .text(from: "a", to: "b"), .style(selector: "h2", props: [:])
        ]
        XCTAssertEqual(DesignEditRequest.momentVariant(changes), "style_text")
        XCTAssertEqual(DesignEditRequest.tokens(["--gap": "4px"]).momentKind, "tokens")
    }

    // MARK: One moment per kind

    func testAStepIsTimedFromTheRequestUntilThePageShowsAndARefusalIsFailed() async {
        let rig = Rig()
        let client = HistoryClientFake()
        client.history = DesignPageHistory(changes: [DesignPageChange(id: "r1", source: "model", kind: "run", label: "A", startedAt: 1)])
        let history = DesignPageHistoryStore()
        history.client = client
        history.moments = rig.clock
        history.setTarget(sessionId: "s1", ref: ref, modifiedAt: 1)
        for _ in 0..<5 { await Task.yield() }

        await history.perform(.undo)
        XCTAssertTrue(rig.sent.isEmpty, "the step is written; the page has not shown it yet")
        rig.clock.painted(openedAt: 200, scope: ref)
        XCTAssertEqual(rig.sent.map(\.report.moment), [.historyPainted])
        XCTAssertEqual(rig.sent.first?.report.variant, "undo")
        XCTAssertEqual(rig.sent.first?.report.outcome, .ok)

        client.stepFailure = "Out of date."
        client.history = DesignPageHistory(changes: [DesignPageChange(id: "r2", source: "model", kind: "run", label: "B", startedAt: 2)])
        await history.load()
        await history.perform(.undo)
        XCTAssertEqual(rig.sent.map(\.report.outcome), [.ok, .failed])
    }

    func testAGestureIsTimedFromItsEndAndARefusedOneIsFailed() async {
        let rig = Rig()
        let client = HistoryClientFake()
        let edits = DesignEditStore()
        edits.setPage(sessionId: "s1", ref: ref)
        let editor = DesignDirectEditor()
        editor.client = client
        editor.edits = edits
        editor.moments = rig.clock
        let gesture = DesignDirectEdit(edit: ["kind": "spacing", "selector": "#cta"], selection: [])

        editor.apply(gesture)
        for _ in 0..<5 { await Task.yield() }
        rig.clock.painted(openedAt: 200, scope: ref)
        XCTAssertEqual(rig.sent.map(\.report.variant), ["spacing"])
        XCTAssertEqual(rig.sent.map(\.report.outcome), [.ok])

        client.editFailure = APIError.serverError("No.")
        editor.apply(gesture)
        for _ in 0..<5 { await Task.yield() }
        XCTAssertEqual(rig.sent.map(\.report.outcome), [.ok, .failed])
    }

    func testASaveIsTimedByTheKindsItWritesAndNothingToSaveIsNotTimed() async {
        let rig = Rig()
        let client = DesignClientFake()
        let edits = DesignEditStore()
        edits.client = client
        edits.moments = rig.clock
        edits.setPage(sessionId: "s1", ref: ref)
        let pick = DesignEditTarget(
            anchor: DesignPinAnchor(
                selector: "#cta", label: "button", rect: DesignPreviewRect(x: 0, y: 0, width: 10, height: 10),
                viewportWidth: 1280, viewportHeight: 800
            ),
            text: nil, style: [:]
        )

        edits.begin(pick)
        await edits.flush()
        rig.clock.painted(openedAt: 200, scope: ref)
        XCTAssertTrue(rig.sent.isEmpty)

        edits.begin(pick)
        edits.setStyle("color", "red")
        await edits.flush()
        rig.clock.painted(openedAt: 200, scope: ref)
        XCTAssertEqual(rig.sent.map(\.report.moment), [.editPainted])
        XCTAssertEqual(rig.sent.first?.report.variant, "style")
        withExtendedLifetime(client) {}
    }

    func testAQuickEditIsTimedWhenAppliedAndNotWhenItWentToTheChat() async {
        let rig = Rig()
        let client = HistoryClientFake()
        let quick = DesignQuickEditStore()
        quick.client = client
        quick.moments = rig.clock
        let target = DesignActionTarget(sessionId: "s1", ref: ref)
        let elements: [[String: Any]] = [["tag": "h1", "selector": "#hero"]]

        client.quickAnswer = .sentToChat
        _ = await quick.send("bolder", elements: elements, target: target, view: DesignViewState(), surface: "design")
        rig.clock.painted(openedAt: 200, scope: ref)
        XCTAssertTrue(rig.sent.isEmpty)

        client.quickAnswer = .applied(edits: 1, modifiedAtMs: 5)
        _ = await quick.send("bolder", elements: elements, target: target, view: DesignViewState(), surface: "design")
        rig.clock.painted(openedAt: 200, scope: ref)
        XCTAssertEqual(rig.sent.map(\.report.moment), [.refinePainted])

        client.quickFailure = "No."
        _ = await quick.send("bolder", elements: elements, target: target, view: DesignViewState(), surface: "design")
        XCTAssertEqual(rig.sent.map(\.report.outcome), [.ok, .failed])
    }

    func testTheHostEndsMomentsWhenALoadItOpenedAfterThemIsUp() {
        // The clock reads the same monotonic time the host stamps its loads with.
        let clock = DesignMomentClock(patience: 60)
        var sent: [DesignMomentReport] = []
        clock.live = { "s1" }
        clock.send = { _, report in sent.append(report) }
        let host = DesignPreviewHost()
        host.moments = clock
        let target = DesignPreviewTarget(sessionId: "s1", ref: ref, version: nil, modifiedAt: 1, runtimeInstance: "r1")
        host.show(target)
        host.didCommitLoad()
        host.receive(.ready(url: "", title: "Landing", scroll: .zero, viewport: .zero))

        clock.begin(.historyPainted, sessionId: "s1", scope: ref, variant: "undo")
        host.receive(.ready(url: "", title: "Landing", scroll: .zero, viewport: .zero))
        XCTAssertTrue(sent.isEmpty, "the page on screen was loaded before the action")

        host.reload()
        host.didCommitLoad()
        host.receive(.ready(url: "", title: "Landing", scroll: .zero, viewport: .zero))
        XCTAssertEqual(sent.map(\.moment), [.historyPainted])
        XCTAssertEqual(sent.first?.outcome, .ok)
    }

    func testADraftIsTimedFromItsFirstRevisionAndLaterOnesShareThePaintThatWaits() {
        let clock = DesignMomentClock(patience: 60)
        var sent: [DesignMomentReport] = []
        clock.live = { "s1" }
        clock.send = { _, report in sent.append(report) }
        let host = DesignPreviewHost()
        host.moments = clock
        func draft(_ revision: Int) -> DesignPreviewTarget {
            DesignPreviewTarget(
                sessionId: "s1", ref: ref, version: nil, modifiedAt: 1, runtimeInstance: "r1", draftRevision: revision
            )
        }

        host.show(draft(1))
        host.show(draft(2))
        host.didCommitLoad()
        host.receive(.ready(url: "", title: "Landing", scroll: .zero, viewport: .zero))
        XCTAssertEqual(sent.map(\.variant), ["first"])

        host.show(draft(3))
        clock.painted(openedAt: DesignMomentClock.uptime() + 1, scope: ref)
        XCTAssertEqual(sent.map(\.variant), ["first", "revision"])
    }
}
