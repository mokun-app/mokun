import AppKit
import WebKit
import XCTest
@testable import Mokun

/// The keys of the two design viewers on the Mac: the View menu's text-size commands (⌘+ ⌘− ⌘0), Fit (⌘9) and the
/// Edit menu's Undo / Redo act on the viewer in focus, and an Esc typed into the page closes the same layers the
/// pane's own Escape does. Tauri pins the same rules in `use-companion-zoom.test.tsx` and `design-preview-escape.test.ts`.
@MainActor
final class DesignViewerFocusTests: XCTestCase {
    /// A host that shows a page, has its agent ready and a slot to draw in.
    private func readyHost() -> DesignPreviewHost {
        let host = DesignPreviewHost()
        host.show(DesignPreviewTarget(sessionId: "s1", ref: "artifacts/landing/index.html", version: nil, modifiedAt: 1, runtimeInstance: "r1"))
        host.didCommitLoad()
        host.receive(.ready(url: "", title: "Landing", scroll: .zero, viewport: .zero))
        host.slotSize = CGSize(width: 1_000, height: 800)
        return host
    }

    /// A window with one pane of 200 × 100 at the bottom-left, claimed by `host`.
    private func claimedPane(
        _ host: DesignPreviewHost, isShown: Bool = true, in focus: DesignViewerFocus
    ) -> (window: NSWindow, claim: DesignViewerFocus.Claim) {
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 400, height: 300), styleMask: [.titled], backing: .buffered, defer: true)
        let pane = NSView(frame: NSRect(x: 0, y: 0, width: 200, height: 100))
        window.contentView?.addSubview(pane)
        let claim = DesignViewerFocus.Claim()
        claim.host = host
        claim.view = pane
        claim.isShown = isShown
        focus.add(claim)
        return (window, claim)
    }

    private let inside = NSPoint(x: 50, y: 50)
    private let outside = NSPoint(x: 300, y: 250)

    // MARK: Who has the keys

    func testAPressOnThePaneGivesItsPageTheKeysAndAPressElsewhereTakesThemBack() {
        let focus = DesignViewerFocus()
        let host = readyHost()
        let (window, claim) = claimedPane(host, in: focus)
        defer { focus.remove(claim) }

        XCTAssertNil(focus.viewer(for: window), "nobody pressed yet")
        focus.press(in: window, at: inside)
        XCTAssertTrue(focus.viewer(for: window) === host)
        focus.press(in: window, at: outside)
        XCTAssertNil(focus.viewer(for: window))
    }

    func testATextBeingEditedKeepsItsKeysAndSoDoesACoveredPane() {
        let focus = DesignViewerFocus()
        let host = readyHost()
        let (window, claim) = claimedPane(host, in: focus)
        defer { focus.remove(claim) }
        focus.press(in: window, at: inside)

        let field = NSTextView(frame: .zero)
        field.isEditable = true
        XCTAssertNil(focus.viewer(for: field), "the composer or a field: the chat text size and the text undo")
        field.isEditable = false
        XCTAssertTrue(focus.viewer(for: field) === host, "selectable text in the pane is not typing")

        claim.isShown = false
        XCTAssertNil(focus.viewer(for: window), "mounted under the Canvas: not reachable")
        XCTAssertFalse(focus.offersKeys)
    }

    func testThePageWithTheFirstResponderIsTheViewerWithoutAPress() throws {
        let focus = DesignViewerFocus()
        let host = readyHost()
        let (window, claim) = claimedPane(host, in: focus)
        defer { focus.remove(claim) }
        let web = DesignPreviewWKWebView(frame: NSRect(x: 0, y: 0, width: 100, height: 50), configuration: WKWebViewConfiguration())
        web.host = host
        window.contentView?.addSubview(web)

        XCTAssertTrue(focus.viewer(for: web) === host)
        let other = DesignPreviewHost()
        web.host = other
        XCTAssertNil(focus.viewer(for: web), "a page no viewer claimed (Present, a pop-out) keeps the menu's own commands")
    }

    // MARK: Zoom and history

    func testTheTextSizeChordsZoomThePageOfTheViewerInFocus() {
        let focus = DesignViewerFocus()
        let host = readyHost()
        let (window, claim) = claimedPane(host, in: focus)
        defer { focus.remove(claim) }

        XCTAssertFalse(focus.zoom(.in, in: window), "no viewer in focus: the chat text size")
        XCTAssertEqual(host.zoom, .fit)

        focus.press(in: window, at: inside)
        XCTAssertTrue(focus.zoom(.in, in: window))
        guard case .scale(let larger) = host.zoom else { return XCTFail("a fixed scale after zooming in") }
        XCTAssertEqual(larger, 1.5, "a fit page is drawn at 100 % on the window device: the next step up")
        XCTAssertTrue(focus.zoom(.out, in: window))
        XCTAssertTrue(focus.zoom(.reset, in: window))
        XCTAssertEqual(host.zoom, .fit, "⌘0 and ⌘9 both go back to fit, as the page agent's keys do")
        XCTAssertTrue(focus.zoom(.in, in: window))
        XCTAssertTrue(focus.zoom(.fit, in: window))
        XCTAssertEqual(host.zoom, .fit)
    }

    func testUndoAndRedoStepThePageHistoryOfTheViewerInFocus() {
        let focus = DesignViewerFocus()
        let host = readyHost()
        var steps: [DesignHistoryStep] = []
        host.onHistoryStep = { steps.append($0) }
        let (window, claim) = claimedPane(host, in: focus)
        defer { focus.remove(claim) }

        XCTAssertFalse(focus.step(.undo, in: window), "no viewer in focus: the responder chain")
        focus.press(in: window, at: inside)
        XCTAssertTrue(focus.step(.undo, in: window))
        XCTAssertTrue(focus.step(.redo, in: window))
        XCTAssertEqual(steps, [.undo, .redo])

        host.onHistoryStep = nil
        XCTAssertFalse(focus.step(.undo, in: window), "no history wired: the page's own undo")
    }

    func testAnInPlaceTextEditKeepsItsOwnUndo() {
        let focus = DesignViewerFocus()
        let host = readyHost()
        host.onHistoryStep = { _ in XCTFail("the typed text's undo, not the page's") }
        host.setTextEditing(DesignTextEditing(selector: "#title", text: "Hello"))
        host.receive(.textTyping(selector: "#title"))
        let (window, claim) = claimedPane(host, in: focus)
        defer { focus.remove(claim) }
        focus.press(in: window, at: inside)

        XCTAssertFalse(focus.step(.undo, in: window))
    }

    // MARK: Esc typed in the page

    func testAnEscTheMessageReportsWithNoModeGoesToThePaneNotTheSelectMode() {
        let host = readyHost()
        var layers: [String] = []
        host.onEscape = { layers.append("mode") }
        host.onPageEscape = { layers.append("layer") }

        host.receive(.escape)
        XCTAssertEqual(layers, ["layer"])

        host.setMode(.edit)
        host.receive(.escape)
        XCTAssertEqual(layers, ["layer", "mode"], "a select mode ends first; the page's Esc is one key, one layer")
        XCTAssertEqual(host.mode, DesignPreviewMode.none)
    }

    func testThePanesEscapeStaysOutWhileThePageReportsItsOwn() {
        let focus = DesignViewerFocus()
        let host = readyHost()
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 400, height: 300), styleMask: [.titled], backing: .buffered, defer: true)
        let web = DesignPreviewWKWebView(frame: NSRect(x: 0, y: 0, width: 100, height: 50), configuration: WKWebViewConfiguration())
        web.host = host
        window.contentView?.addSubview(web)
        XCTAssertTrue(window.makeFirstResponder(web))

        XCTAssertFalse(focus.pageOwnsEscape(of: host, in: window), "nothing listens for the page's Esc")
        host.onPageEscape = {}
        XCTAssertTrue(focus.pageOwnsEscape(of: host, in: window))
        XCTAssertFalse(focus.pageOwnsEscape(of: DesignPreviewHost(), in: window), "another pane's page")
        XCTAssertTrue(window.makeFirstResponder(nil))
        XCTAssertFalse(focus.pageOwnsEscape(of: host, in: window), "chrome has the focus: the pane's Escape")
    }

    func testThePreviewClosesOneLayerPerEscInnermostFirst() {
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.isBoardOpen = true
        store.select.start()
        store.pagePanel.show(.comments)
        XCTAssertTrue(store.showsPagePanel)

        XCTAssertTrue(store.closeInnermostLayer())
        XCTAssertFalse(store.isBoardOpen)
        XCTAssertTrue(store.select.isPicking)
        XCTAssertTrue(store.closeInnermostLayer())
        XCTAssertFalse(store.select.isPicking, "the select mode before the panel")
        XCTAssertTrue(store.showsPagePanel)
        XCTAssertTrue(store.closeInnermostLayer())
        XCTAssertEqual(store.pagePanel.tab, .change, "Comments go back to Change")
        XCTAssertTrue(store.showsPagePanel)
        store.preview.isExpanded = true
        XCTAssertTrue(store.closeInnermostLayer())
        XCTAssertFalse(store.preview.isExpanded, "the expanded state last")
        XCTAssertFalse(store.closeInnermostLayer(), "nothing open: the key belongs to the window")
    }

    func testTheCanvasClosesLayersThenTheExpandedStateAndOnlyTheChromeClosesTheCanvas() {
        let canvas = ChatCanvasStore()
        let design = ChatCanvasDesign()
        canvas.open(path: "/p/page.html", sessionId: "s1")
        canvas.setExpanded(true, sessionId: "s1")
        design.panel = .comments

        canvas.escape(sessionId: "s1", design: design, closesCanvas: false)
        XCTAssertNil(design.panel)
        XCTAssertTrue(canvas.isExpanded(for: "s1"))
        canvas.escape(sessionId: "s1", design: design, closesCanvas: false)
        XCTAssertFalse(canvas.isExpanded(for: "s1"))
        canvas.escape(sessionId: "s1", design: design, closesCanvas: false)
        XCTAssertTrue(canvas.isOpen(for: "s1"), "typed into the page, which may use the key: the Canvas stays")
        canvas.escape(sessionId: "s1", design: design, closesCanvas: true)
        XCTAssertFalse(canvas.isOpen(for: "s1"))
    }
}
