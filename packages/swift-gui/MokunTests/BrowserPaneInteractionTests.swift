import XCTest
@testable import Mokun

final class BrowserPaneInteractionTests: XCTestCase {
    typealias Mods = BrowserPaneKeyMapping.Modifiers

    func testPointerPayloadsCarryButtonAndModifiers() {
        let down = BrowserPaneUserInput.down(x: 1, y: 2, button: "middle", clickCount: 2, modifiers: ["Shift", "Meta"])
        XCTAssertEqual(down.payload["kind"] as? String, "down")
        XCTAssertEqual(down.payload["button"] as? String, "middle")
        XCTAssertEqual(down.payload["modifiers"] as? [String], ["Shift", "Meta"])
        XCTAssertNil(BrowserPaneUserInput.up(x: 1, y: 2, button: "left", clickCount: 1).payload["modifiers"])
        XCTAssertEqual(Mods([.shift, .command, .option]).playwrightNames, ["Shift", "Alt", "Meta"])
    }

    func testCompositionPayloads() {
        let marked = BrowserPaneUserInput.composition(text: "にほ", selectionStart: 1, selectionEnd: 2)
        XCTAssertEqual(marked.payload["kind"] as? String, "composition")
        XCTAssertEqual(marked.payload["selectionEnd"] as? Int, 2)
        XCTAssertEqual(BrowserPaneUserInput.compositionEnd("日本").payload["text"] as? String, "日本")
    }

    func testReleaseOutsideTheFrameClampsToTheEdge() {
        let rect = CGRect(x: 10, y: 0, width: 400, height: 300)
        let viewport = CGSize(width: 800, height: 600)
        XCTAssertNil(BrowserPaneGeometry.viewportPoint(local: CGPoint(x: 500, y: 100), imageRect: rect, viewport: viewport))
        XCTAssertEqual(
            BrowserPaneGeometry.clampedViewportPoint(local: CGPoint(x: 500, y: -20), imageRect: rect, viewport: viewport),
            CGPoint(x: 800, y: 0)
        )
    }

    func testWheelScalesLikeClicks() {
        let plain = BrowserPaneGeometry.wheelDelta(scrollingDeltaX: 0, scrollingDeltaY: -10, precise: true)
        let scaled = BrowserPaneGeometry.wheelDelta(scrollingDeltaX: 0, scrollingDeltaY: -10, precise: true, scale: 2)
        XCTAssertEqual(plain.height, 10)
        XCTAssertEqual(scaled.height, 20)
    }

    func testPointerWaitsForTheResizedFrame() {
        let frame = CGSize(width: 800, height: 600)
        XCTAssertTrue(BrowserPaneGeometry.acceptsPointer(requested: nil, frame: frame, emulating: false))
        XCTAssertTrue(BrowserPaneGeometry.acceptsPointer(requested: (800, 600), frame: frame, emulating: false))
        XCTAssertFalse(BrowserPaneGeometry.acceptsPointer(requested: (640, 600), frame: frame, emulating: false))
        XCTAssertTrue(BrowserPaneGeometry.acceptsPointer(requested: (640, 600), frame: frame, emulating: true))
        XCTAssertTrue(BrowserPaneUserInput.wheel(x: 0, y: 0, deltaX: 0, deltaY: 1).isPointerAction)
        XCTAssertFalse(BrowserPaneUserInput.up(x: 0, y: 0, button: "left", clickCount: 1).isPointerAction)
    }

    func testQueueKeepsDragEndsAndCollapsesMoves() {
        var queue = BrowserPaneInputQueue()
        queue.enqueue(.down(x: 1, y: 1, button: "left", clickCount: 1))
        queue.enqueue(.move(x: 2, y: 2))
        queue.enqueue(.move(x: 3, y: 3))
        queue.enqueue(.up(x: 3, y: 3, button: "left", clickCount: 1))
        XCTAssertEqual(queue.pending.count, 3)
        XCTAssertEqual(queue.pending.last, .up(x: 3, y: 3, button: "left", clickCount: 1))
    }

    func testBrowserShortcutsAndRouting() {
        typealias S = BrowserPaneShortcuts
        XCTAssertEqual(S.shortcut(charactersIgnoringModifiers: "l", modifiers: [.command]), .focusAddress)
        XCTAssertEqual(S.shortcut(charactersIgnoringModifiers: "=", modifiers: [.command, .shift]), .zoomIn)
        XCTAssertEqual(S.shortcut(charactersIgnoringModifiers: "[", modifiers: [.command]), .back)
        XCTAssertNil(S.shortcut(charactersIgnoringModifiers: "f", modifiers: [.command, .shift]))
        XCTAssertEqual(S.route(charactersIgnoringModifiers: "a", modifiers: [.command], menuOwns: true), .page)
        XCTAssertEqual(S.route(charactersIgnoringModifiers: "z", modifiers: [.command, .shift], menuOwns: true), .page)
        XCTAssertEqual(S.route(charactersIgnoringModifiers: "w", modifiers: [.command], menuOwns: false), .app)
        XCTAssertEqual(S.route(charactersIgnoringModifiers: "r", modifiers: [.command], menuOwns: true), .pane(.reload))
        XCTAssertEqual(S.route(charactersIgnoringModifiers: "k", modifiers: [.command], menuOwns: true), .app)
        XCTAssertEqual(S.route(charactersIgnoringModifiers: "k", modifiers: [.command], menuOwns: false), .page)
        XCTAssertTrue(S.isLeaveChord(keyCode: 53, modifiers: [.shift]))
        XCTAssertTrue(S.isLeaveChord(keyCode: 97, modifiers: [.control]))
        XCTAssertFalse(S.isLeaveChord(keyCode: 53, modifiers: []))
    }

    func testCompositionLifecycle() {
        var c = BrowserPaneComposition()
        XCTAssertEqual(c.insert("a"), .text("a"))
        XCTAssertEqual(c.setMarked("に", selection: NSRange(location: 1, length: 0)), .composition(text: "に", selectionStart: 1, selectionEnd: 1))
        XCTAssertTrue(c.isActive)
        XCTAssertEqual(c.insert("日"), .compositionEnd("日"))
        XCTAssertFalse(c.isActive)
        _ = c.setMarked("´", selection: NSRange(location: NSNotFound, length: 0))
        XCTAssertEqual(c.unmark(), .compositionEnd("´"))
        _ = c.setMarked("x", selection: NSRange(location: 1, length: 0))
        XCTAssertEqual(c.setMarked("", selection: NSRange(location: 0, length: 0)), .compositionEnd(""))
        XCTAssertNil(c.cancel())
    }

    func testWatchingStopsWhenNobodyCanSeeTheWindow() {
        XCTAssertTrue(BrowserPaneWatching.isWatching(occluded: false, miniaturized: false, appHidden: false))
        XCTAssertFalse(BrowserPaneWatching.isWatching(occluded: true, miniaturized: false, appHidden: false))
        XCTAssertFalse(BrowserPaneWatching.isWatching(occluded: false, miniaturized: true, appHidden: false))
        XCTAssertFalse(BrowserPaneWatching.isWatching(occluded: false, miniaturized: false, appHidden: true))
    }

    func testSuggestionSelectionWrapsThroughNone() {
        typealias S = BrowserSuggestionSelection
        XCTAssertEqual(S.moved(-1, by: 1, count: 3), 0)
        XCTAssertEqual(S.moved(2, by: 1, count: 3), -1)
        XCTAssertEqual(S.moved(-1, by: -1, count: 3), 2)
        XCTAssertEqual(S.moved(0, by: 1, count: 0), -1)
    }

    func testZoomSteps() {
        XCTAssertEqual(BrowserPaneZoom.next(from: 1, direction: 1), 1.1)
        XCTAssertEqual(BrowserPaneZoom.next(from: 1, direction: -1), 0.9)
        XCTAssertEqual(BrowserPaneZoom.next(from: 3, direction: 1), 3)
        XCTAssertEqual(BrowserPaneZoom.label(1.25), "125 %")
    }

    func testStateDecodesTheNewFields() throws {
        let json = """
        {"url":"https://a.test/","title":"A","loading":false,"canGoBack":false,"canGoForward":false,
         "viewport":{"width":800,"height":600},"zoom":1.25,"agentActing":true,
         "loadError":{"url":"https://a.test/","message":"Offline","code":"ERR_INTERNET_DISCONNECTED"},
         "lastAction":{"actor":"agent","label":"Click","at":5,"ageMs":120},
         "tabs":[{"id":"t1","title":"A","url":"https://a.test/","active":true,"crashed":true}],
         "downloads":[{"id":"d1","name":"a.pdf","state":"running","bytes":2048},
                      {"id":"d2","name":"b.pdf","state":"failed","error":"Disk full"}],
         "prompt":{"id":"p1","kind":"auth","site":"a.test","realm":"Staff"}}
        """
        let state = try JSONDecoder().decode(BrowserPaneState.self, from: Data(json.utf8))
        XCTAssertEqual(state.zoom, 1.25)
        XCTAssertEqual(state.agentActing, true)
        XCTAssertEqual(state.loadError?.code, "ERR_INTERNET_DISCONNECTED")
        XCTAssertTrue(state.activeTabCrashed)
        XCTAssertEqual(state.downloads?.first?.isRunning, true)
        XCTAssertEqual(state.downloads?.last?.isFailed, true)
        XCTAssertEqual(state.prompt?.realm, "Staff")
        var later = state
        later.lastAction = BrowserPaneLastAction(actor: "agent", label: "Click", at: 5, ageMs: 900)
        XCTAssertTrue(later.equalsIgnoringActionAge(state))
    }
}
