import XCTest
@testable import Mokun

private func intent(
    seq: Int, verb: String = "click", rect: BrowserPaneRegion = BrowserPaneRegion(x: 100, y: 50, width: 200, height: 40),
    to: BrowserPaneRegion? = nil, step: BrowserPaneAgentIntent.Step? = nil, ageMs: Double = 0
) -> BrowserPaneAgentIntent {
    BrowserPaneAgentIntent(seq: seq, verb: verb, rect: rect, to: to, step: step, ageMs: ageMs, tabId: nil)
}

final class BrowserAgentGeometryTests: XCTestCase {
    /// A 800x600 viewport drawn at half size, centered in a 500 pt wide area.
    private let geometry = BrowserAgentGeometry(
        imageRect: CGRect(x: 50, y: 0, width: 400, height: 300), viewport: CGSize(width: 800, height: 600))

    func testRectMapsFromViewportPixelsToAreaPoints() {
        let target = BrowserAgentPlayback.target(for: intent(seq: 1), geometry: geometry)
        XCTAssertEqual(target?.frame, CGRect(x: 100, y: 25, width: 100, height: 20))
        XCTAssertEqual(target?.hotspot, CGPoint(x: 150, y: 35))
        XCTAssertNil(target?.dragEnd)
    }

    func testPointTargetHasNoFrameAndStaysOnThePage() {
        let point = BrowserPaneRegion(x: 900, y: 700, width: 0, height: 0)
        let target = BrowserAgentPlayback.target(for: intent(seq: 1, rect: point), geometry: geometry)
        XCTAssertNil(target?.frame)
        XCTAssertEqual(target?.hotspot, CGPoint(x: 450, y: 300))
    }

    func testTypeParksAtTheFieldEndAndScrollHasNoFrame() {
        let typing = BrowserAgentPlayback.target(for: intent(seq: 1, verb: "type"), geometry: geometry)
        XCTAssertEqual(typing?.hotspot, CGPoint(x: 184, y: 35))
        XCTAssertNil(BrowserAgentPlayback.target(for: intent(seq: 1, verb: "scroll"), geometry: geometry)?.frame)
    }

    func testDragCarriesTheEndPoint() {
        let end = BrowserPaneRegion(x: 400, y: 300, width: 0, height: 0)
        let target = BrowserAgentPlayback.target(for: intent(seq: 1, verb: "drag", to: end), geometry: geometry)
        XCTAssertEqual(target?.dragEnd, CGPoint(x: 250, y: 150))
    }

    func testUnknownGeometryGivesNoTarget() {
        let empty = BrowserAgentGeometry(imageRect: .zero, viewport: .zero)
        XCTAssertNil(BrowserAgentPlayback.target(for: intent(seq: 1), geometry: empty))
    }
}

final class BrowserAgentPlaybackTests: XCTestCase {
    func testEachSeqPlaysOnce() {
        XCTAssertEqual(BrowserAgentPlayback.decide(lastPlayed: nil, intent: intent(seq: 4)), .play)
        XCTAssertEqual(BrowserAgentPlayback.decide(lastPlayed: 4, intent: intent(seq: 4)), .played)
        XCTAssertEqual(BrowserAgentPlayback.decide(lastPlayed: 4, intent: intent(seq: 5)), .play)
    }

    func testOlderAndStaleIntentsAreSkipped() {
        XCTAssertEqual(BrowserAgentPlayback.decide(lastPlayed: 7, intent: intent(seq: 6)), .older)
        XCTAssertEqual(BrowserAgentPlayback.decide(lastPlayed: nil, intent: intent(seq: 1, ageMs: 1_500)), .stale)
        XCTAssertEqual(BrowserAgentPlayback.decide(lastPlayed: nil, intent: intent(seq: 1, ageMs: 400)), .play)
    }

    func testGlideScalesWithDistanceWithinItsRange() {
        XCTAssertEqual(BrowserAgentPlayback.glideMs(distance: 0), 180)
        XCTAssertEqual(BrowserAgentPlayback.glideMs(distance: 5_000), 320)
        XCTAssertEqual(BrowserAgentPlayback.glideMs(distance: 300), 250)
    }

    func testGlideJumpsWhenLateMidGlideOrReduced() {
        XCTAssertEqual(BrowserAgentPlayback.animatedMs(distance: 300, ageMs: 0, midGlide: false, reduceMotion: false), 250)
        XCTAssertEqual(BrowserAgentPlayback.animatedMs(distance: 300, ageMs: 100, midGlide: false, reduceMotion: false), 150)
        XCTAssertEqual(BrowserAgentPlayback.animatedMs(distance: 300, ageMs: 240, midGlide: false, reduceMotion: false), 0)
        XCTAssertEqual(BrowserAgentPlayback.animatedMs(distance: 300, ageMs: 0, midGlide: true, reduceMotion: false), 0)
        XCTAssertEqual(BrowserAgentPlayback.animatedMs(distance: 300, ageMs: 0, midGlide: false, reduceMotion: true), 0)
    }

    @MainActor
    func testModelPlaysASeqOnceAndResetsWithTheChat() {
        let model = BrowserAgentCursorModel()
        let geometry = BrowserAgentGeometry(
            imageRect: CGRect(x: 0, y: 0, width: 400, height: 300), viewport: CGSize(width: 800, height: 600))
        XCTAssertEqual(model.play(intent(seq: 3), geometry: geometry, reduceMotion: true), .play)
        XCTAssertTrue(model.isVisible)
        XCTAssertEqual(model.position, CGPoint(x: 100, y: 35))
        XCTAssertEqual(model.play(intent(seq: 3), geometry: geometry, reduceMotion: true), .played)
        XCTAssertEqual(model.play(intent(seq: 2), geometry: geometry, reduceMotion: true), .older)
        model.reset()
        XCTAssertFalse(model.isVisible)
        XCTAssertEqual(model.play(intent(seq: 2), geometry: geometry, reduceMotion: true), .play)
    }

    @MainActor
    func testPausedCursorStaysPut() {
        let model = BrowserAgentCursorModel()
        let geometry = BrowserAgentGeometry(
            imageRect: CGRect(x: 0, y: 0, width: 400, height: 300), viewport: CGSize(width: 800, height: 600))
        model.play(intent(seq: 1), geometry: geometry, reduceMotion: true)
        model.setPaused(true)
        XCTAssertTrue(model.isPaused)
        XCTAssertTrue(model.isVisible)
        XCTAssertEqual(model.position, CGPoint(x: 100, y: 35))
    }
}

final class BrowserAgentDockTests: XCTestCase {
    private let area = CGSize(width: 500, height: 400)
    private let dock = CGSize(width: 400, height: 48)

    func testDockSitsAtTheBottomAboveTheDrawer() {
        XCTAssertEqual(BrowserAgentDockLayout.frame(edge: .bottom, dock: dock, area: area, drawerHeight: 0).maxY, 388)
        XCTAssertEqual(BrowserAgentDockLayout.frame(edge: .bottom, dock: dock, area: area, drawerHeight: 100).maxY, 288)
    }

    func testDockMovesToTheTopWhenTheTargetIsBelow() {
        let low = CGRect(x: 200, y: 350, width: 80, height: 24)
        XCTAssertEqual(BrowserAgentDockLayout.edge(dock: dock, area: area, drawerHeight: 0, avoiding: low), .top)
        let high = CGRect(x: 200, y: 20, width: 80, height: 24)
        XCTAssertEqual(BrowserAgentDockLayout.edge(dock: dock, area: area, drawerHeight: 0, avoiding: high), .bottom)
        XCTAssertEqual(BrowserAgentDockLayout.edge(dock: dock, area: area, drawerHeight: 0, avoiding: nil), .bottom)
    }

    func testDockStaysAtTheBottomWhenBothEdgesAreCovered() {
        let tall = CGRect(x: 0, y: 0, width: 500, height: 400)
        XCTAssertEqual(BrowserAgentDockLayout.edge(dock: dock, area: area, drawerHeight: 0, avoiding: tall), .bottom)
    }

    func testAvoidanceCoversADragPath() {
        let target = BrowserAgentTarget(hotspot: CGPoint(x: 10, y: 10), frame: nil, dragEnd: CGPoint(x: 300, y: 300))
        let rect = BrowserAgentDockLayout.avoidance(target, cursorReach: 24)
        XCTAssertTrue(rect.contains(CGPoint(x: 10, y: 10)))
        XCTAssertTrue(rect.contains(CGPoint(x: 300, y: 300)))
    }

    func testStepTextOnlyWhereTheTotalIsKnown() {
        XCTAssertEqual(BrowserAgentDockText.detail(step: nil, label: "Click Sign in"), "Click Sign in")
        XCTAssertNil(BrowserAgentDockText.detail(step: nil, label: nil))
        let counted = BrowserAgentDockText.detail(step: .init(index: 2, total: 5), label: "Click Sign in")
        XCTAssertTrue(counted?.contains("2") == true && counted?.contains("5") == true)
        XCTAssertTrue(counted?.contains("Click Sign in") == true)
    }

    func testModeFollowsTheState() {
        func state(acting: Bool?, driving: Bool?) -> BrowserPaneState {
            BrowserPaneState(
                url: "https://a.test", title: "", loading: false, canGoBack: false, canGoForward: false,
                viewport: BrowserPaneViewport(width: 800, height: 600), agentActing: acting, userDriving: driving)
        }
        XCTAssertNil(BrowserAgentDockMode.of(nil))
        XCTAssertNil(BrowserAgentDockMode.of(state(acting: nil, driving: nil)))
        XCTAssertEqual(BrowserAgentDockMode.of(state(acting: true, driving: nil)), .acting)
        XCTAssertEqual(BrowserAgentDockMode.of(state(acting: true, driving: true)), .driving)
        XCTAssertEqual(BrowserAgentDockMode.of(state(acting: nil, driving: true)), .driving)
    }
}

@MainActor
private final class DriveRecordingClient: BrowserPaneClient, BrowserPaneDriveClient {
    var drives: [(BrowserDriveAction, String?)] = []
    var answer = WorkbenchActionResult(success: true, reason: nil)

    func browserPaneDrive(_ action: BrowserDriveAction, sessionId: String?) async -> WorkbenchActionResult {
        drives.append((action, sessionId))
        return answer
    }
    func browserPaneNavigate(url: String?, action: String?, tabId: String?, sessionId: String?) async -> WorkbenchActionResult { answer }
    func browserPaneInput(_ input: BrowserPaneUserInput, sessionId: String?) async -> WorkbenchActionResult { answer }
    func browserPaneResize(width: Int, height: Int, deviceScaleFactor: Double, sessionId: String?) async -> Bool { true }
    func browserPaneSetPicking(_ picking: Bool, sessionId: String?) async -> WorkbenchActionResult { answer }
    func browserPanePickElement(x: Double, y: Double, sessionId: String?) async -> AttachActionOutcome {
        .rejected(code: nil, reason: "unused")
    }
    func readBrowserPaneFrame(afterSeq: Int?, waitMs: Int, sessionId: String?) async -> BrowserPaneFrameRead? { nil }
}

@MainActor
final class BrowserAgentDriveTests: XCTestCase {
    func testTakeAndReleaseReachTheClient() async {
        let client = DriveRecordingClient()
        let store = BrowserPaneStore()
        store.client = client
        await store.drive(.take, sessionId: "s1").value
        await store.drive(.release, sessionId: "s1").value
        XCTAssertEqual(client.drives.map(\.0), [.take, .release])
        XCTAssertEqual(client.drives.map(\.1), ["s1", "s1"])
        XCTAssertNil(store.lastError)
    }

    func testARefusalShowsAsTheNotice() async {
        let client = DriveRecordingClient()
        client.answer = WorkbenchActionResult(success: false, reason: "No page is open.")
        let store = BrowserPaneStore()
        store.client = client
        await store.drive(.take, sessionId: nil).value
        XCTAssertEqual(store.lastError, "No page is open.")
    }

    func testIntentDecodesFromTheWireAndIgnoresAgeInEquality() throws {
        let json = """
        {"url":"https://a.test","title":"","loading":false,"canGoBack":false,"canGoForward":false,
         "viewport":{"width":800,"height":600},"agentActing":true,"agentTabId":"t1","userDriving":true,
         "agentIntent":{"seq":2,"verb":"click","rect":{"x":1,"y":2,"width":3,"height":4},
                        "step":{"index":1,"total":3},"ageMs":120,"tabId":"t1"}}
        """
        let state = try JSONDecoder().decode(BrowserPaneState.self, from: Data(json.utf8))
        XCTAssertEqual(state.agentIntent?.step, .init(index: 1, total: 3))
        XCTAssertEqual(state.agentTabId, "t1")
        XCTAssertEqual(state.userDriving, true)
        var later = state
        later.agentIntent = BrowserPaneAgentIntent(
            seq: 2, verb: "click", rect: state.agentIntent!.rect, step: state.agentIntent?.step, ageMs: 900, tabId: "t1")
        XCTAssertTrue(state.equalsIgnoringActionAge(later))
    }
}
