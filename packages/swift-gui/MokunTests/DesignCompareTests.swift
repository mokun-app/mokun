import AppKit
import MokunGUIKit
import SwiftUI
import WebKit
import XCTest
@testable import Mokun

/// The rules that keep two compared pages together (the cases of Tauri
/// `design-compare-sync.test.ts`).
final class DesignCompareSyncTests: XCTestCase {
    private var sync = DesignCompareSync()

    private func readyDecks(_ a: Int, _ b: Int) {
        _ = sync.ready(.a)
        _ = sync.ready(.b)
        XCTAssertEqual(sync.deck(.a, index: 0, total: a), [])
        XCTAssertEqual(sync.deck(.b, index: 0, total: b), [])
    }

    func testAScrollMovesTheOtherPageOnly() {
        _ = sync.ready(.a)
        _ = sync.ready(.b)
        XCTAssertEqual(sync.scrolled(.a, share: 0.4), [.scroll(.b, share: 0.4)])
        XCTAssertEqual(sync.scrolled(.b, share: nil), [])
    }

    func testAReloadedPageIsSentTheCurrentShare() {
        XCTAssertEqual(sync.ready(.b), [.scroll(.b, share: 0)], "sent even at the top")
        _ = sync.scrolled(.a, share: 0.7)
        XCTAssertEqual(sync.ready(.b), [.scroll(.b, share: 0.7)])
    }

    func testASlideMovesBothAndTheAnswersMoveNothing() {
        readyDecks(7, 7)
        XCTAssertEqual(sync.deck(.a, index: 1, total: 7), [.slide(.b, index: 1)])
        XCTAssertEqual(sync.deck(.a, index: 2, total: 7), [.slide(.b, index: 2)])
        XCTAssertEqual(sync.deck(.b, index: 1, total: 7), [])
        XCTAssertEqual(sync.deck(.b, index: 2, total: 7), [])
        XCTAssertEqual(sync.deck(.b, index: 3, total: 7), [.slide(.a, index: 3)])
    }

    func testAShorterDeckStopsAtItsLastSlide() {
        readyDecks(7, 3)
        XCTAssertEqual(sync.deck(.a, index: 6, total: 7), [.slide(.b, index: 2)])
        XCTAssertEqual(sync.deck(.b, index: 2, total: 3), [])
    }

    func testAPageThatIsNoDeckIsSentNothing() {
        _ = sync.ready(.a)
        _ = sync.ready(.b)
        _ = sync.deck(.a, index: 0, total: 5)
        XCTAssertEqual(sync.deck(.a, index: 1, total: 5), [])
    }

    func testAReloadedDeckReturnsToTheSharedSlide() {
        readyDecks(5, 5)
        _ = sync.deck(.a, index: 3, total: 5)
        _ = sync.ready(.b)
        XCTAssertEqual(sync.deck(.b, index: 0, total: 5), [.slide(.b, index: 3)])
        XCTAssertEqual(sync.deck(.b, index: 3, total: 5), [])
    }
}

@MainActor
final class DesignCompareTests: XCTestCase {
    private let first = "s1/artifacts/kiln/poster.html"
    private let second = "s1/artifacts/kiln/poster-2.html"

    private func openedStore(_ client: DesignPreviewClient) async -> DesignTabStore {
        let pages = [("artifacts/kiln/poster.html", "Kiln poster", 5.0), ("artifacts/kiln/poster-2.html", "Kiln poster, second version", 9.0)]
        client.previews = [DesignPreviewUnit(
            sessionId: "s1", unit: "artifacts/kiln", modifiedAt: 9,
            pages: pages.map { DesignPreviewPage(sessionId: "s1", ref: $0.0, absolutePath: "/p/\($0.0)", title: $0.1, modifiedAt: $0.2) }
        )]
        let store = DesignTabStore(defaults: PreviewLogicDefaults())
        store.client = client
        store.open("p1")
        store.refreshPreviews(sessionId: "s1")
        await waitUntil("the listing") { !store.units.isEmpty }
        store.selectPage(first)
        return store
    }

    func testTheWordsOfAnEmptyFieldAreNotSent() {
        XCTAssertNil(DesignSecondVersion(differ: .layout, words: "  \n").message)
        XCTAssertEqual(DesignSecondVersion(differ: .free, words: " more air ").message, "more air")
    }

    func testAScrollReportCarriesItsShareAndFollowingSendsIt() {
        XCTAssertEqual(
            DesignPreviewAgentMessage.decode(#"{"type":"scroll","x":0,"y":90,"share":0.25}"#),
            .scroll(CGPoint(x: 0, y: 90), share: 0.25))
        let wire = DesignPreviewHostMessage.scrollShare(0.5).wireValue
        XCTAssertEqual(wire["type"] as? String, "scrollTo")
        XCTAssertEqual(wire["share"] as? Double, 0.5)
        XCTAssertNil(wire["y"])
    }

    func testASecondVersionKeepsThePageAndSendsWhatShouldDiffer() async {
        let client = DesignPreviewClient()
        let store = await openedStore(client)
        store.viewNewVersion()
        store.holdShownPage()
        store.request(.variant, second: DesignSecondVersion(differ: .colors, words: ""), shownChat: "s1")
        await waitUntil("the request") { !client.requested.isEmpty }
        XCTAssertEqual(client.requested.first?.kind, .variant)
        XCTAssertEqual(client.requested.first?.second?.differ, .colors)
        XCTAssertFalse(store.followNewest, "no draft of another page replaces it")
    }

    func testTheComparisonClosesWhenThePageOrTheDesignChanges() async {
        let store = await openedStore(DesignPreviewClient())
        let model = DesignCompareModel()
        model.open(with: second, store: store)
        await waitUntil("open") { model.isOpen }
        XCTAssertEqual(model.page(.a, in: store)?.id, first)
        XCTAssertEqual(model.page(.b, in: store)?.id, second)
        XCTAssertFalse(model.isStale(in: store))
        store.selectPage(second)
        XCTAssertTrue(model.isStale(in: store))
        store.selectPage(first)
        store.open("p2")
        XCTAssertTrue(model.isStale(in: store))
    }

    func testClosingReleasesBothPagesAndLeavesThePreviewsPageAlone() async throws {
        let store = await openedStore(DesignPreviewClient())
        store.preview.show(DesignPreviewTarget(
            sessionId: "s1", ref: "artifacts/kiln/poster.html", version: nil, modifiedAt: 5, runtimeInstance: nil))
        let loads = store.preview.loadRevision
        let model = DesignCompareModel()
        let root = Color.clear
            .modifier(DesignCompareCover(model: model, isShown: true, endpoint: { nil }))
            .environment(store)
            .environment(MokunAPIService.shared)
            .environment(DesignViewerFocus())
        let view = NSHostingView(rootView: root)
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 900, height: 500), styleMask: [.borderless], backing: .buffered, defer: false)
        window.contentView = view
        model.open(with: second, store: store)
        await waitUntil("both web views") { self.webViews(in: view).count == 2 }
        let pages = webViews(in: view).map { Weak($0) }
        let hosts = model.hosts.values.map { Weak($0) }
        model.close(restoring: store.preview)
        await waitUntil("web views released") { pages.allSatisfy { $0.value == nil } && hosts.allSatisfy { $0.value == nil } }
        XCTAssertEqual(store.preview.loadRevision, loads, "the preview's page is not loaded again")
        window.orderOut(nil)
    }

    private func webViews(in view: NSView) -> [DesignPreviewWKWebView] {
        ((view as? DesignPreviewWKWebView).map { [$0] } ?? []) + view.subviews.flatMap { webViews(in: $0) }
    }

    func testScrollingOnePageScrollsTheOther() async throws {
        let model = DesignCompareModel()
        let preview = DesignPreviewHost()
        let base = DesignPreviewPage(sessionId: "s1", ref: "a.html", absolutePath: "/p/a.html", title: "A", modifiedAt: 1)
        model.begin(DesignCompareModel.Pair(projectId: "p1", selectedId: base.id, base: base, otherId: "s1/b.html"), preview: preview)
        let a = ComparedWebPage(host: try XCTUnwrap(model.hosts[.a]), height: 2000)
        let b = ComparedWebPage(host: try XCTUnwrap(model.hosts[.b]), height: 3000)
        defer {
            a.close()
            b.close()
        }
        await waitUntil("both pages ready") { a.host.isReady && b.host.isReady }
        try await Task.sleep(for: .milliseconds(200))
        let visibility = try await a.webView.evaluateJavaScript("document.visibilityState") as? String
        try XCTSkipUnless(visibility == "visible", "No screen to draw on: the pages report no scroll")
        // Half of 2000 − 300 is half of 3000 − 300.
        _ = try await a.webView.evaluateJavaScript("window.scrollTo(0, 850); 0")
        try await assertScroll(of: b.webView, becomes: 1350)
        _ = try await b.webView.evaluateJavaScript("window.scrollTo(0, 2700); 0")
        try await assertScroll(of: a.webView, becomes: 1700)
    }

    private func assertScroll(of webView: WKWebView, becomes expected: Double) async throws {
        var y = -1.0
        for _ in 0..<300 {
            y = try await webView.evaluateJavaScript("window.scrollY") as? Double ?? -1
            if abs(y - expected) < 2 { return }
            try await Task.sleep(for: .milliseconds(10))
        }
        XCTFail("scrolled to \(y), expected \(expected)")
    }

    func testRenderCompare() async throws {
        let store = await openedStore(DesignPreviewClient())
        let model = DesignCompareModel()
        model.open(with: second, store: store)
        await waitUntil("open") { model.isOpen }
        func framed(_ view: some View) -> some View {
            view.environment(store).environment(MokunAPIService.shared).environment(model).environment(DesignViewerFocus())
        }
        let compare = DesignCompareView(model: model, endpoint: { nil })
        try await renderVisualSnapshot("compare-wide", size: CGSize(width: 900, height: 480), framed(compare))
        try await renderVisualSnapshot("compare-narrow", size: CGSize(width: 420, height: 480), framed(compare))
        let dialog = DesignSecondVersionDialog(onCreate: { _ in }, dismiss: {})
        try await renderVisualSnapshot("compare-dialog", size: CGSize(width: 440, height: 250), dialog)
        let rows = VStack(alignment: .leading, spacing: 0) { DesignVersionRows(onPick: { _ in }) }
            .buttonStyle(MokunMenuRowStyle())
            .environment(MokunMenuKeyboard())
        try await renderVisualSnapshot("compare-menu", size: CGSize(width: 300, height: 130), framed(rows))
        store.newVersionPageId = second
        try await renderVisualSnapshot("compare-chip", size: CGSize(width: 620, height: 70), framed(DesignNewVersionChip()))
    }
}

private final class Weak<Value: AnyObject> {
    weak var value: Value?
    init(_ value: Value) { self.value = value }
}

/// A real web view running the page agent, wired to a compared page's host.
@MainActor
private final class ComparedWebPage: NSObject, WKScriptMessageHandler, DesignPreviewTransport {
    let host: DesignPreviewHost
    let webView: WKWebView
    private let window: NSWindow

    init(host: DesignPreviewHost, height: Int) {
        self.host = host
        let configuration = WKWebViewConfiguration()
        let frame = NSRect(x: 0, y: 0, width: 400, height: 300)
        webView = WKWebView(frame: frame, configuration: configuration)
        window = NSWindow(contentRect: frame, styleMask: [.borderless], backing: .buffered, defer: false)
        super.init()
        DesignPreviewAgentWorld.install(in: webView.configuration, handler: self)
        host.transport = self
        // A page draws frames only in a window on screen: nearly transparent, never key.
        window.alphaValue = 0.01
        window.ignoresMouseEvents = true
        window.contentView = webView
        window.orderFrontRegardless()
        webView.loadHTMLString(
            "<!doctype html><html><body style=\"margin:0\"><div style=\"height:\(height)px\">Kiln workshop</div></body></html>", baseURL: nil)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        if let decoded = DesignPreviewAgentMessage.decode(message.body) { host.receive(decoded) }
    }

    func deliver(_ message: [String: Any]) {
        webView.callAsyncJavaScript(
            "if (window.mokunDesignPreview) window.mokunDesignPreview.receive(msg);",
            arguments: ["msg": message], in: nil, in: DesignPreviewAgentWorld.world, completionHandler: nil)
    }

    func close() {
        DesignPreviewAgentWorld.remove(from: webView.configuration.userContentController)
        window.orderOut(nil)
    }
}
