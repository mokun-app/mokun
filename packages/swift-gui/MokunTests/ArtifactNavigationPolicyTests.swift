import MokunGUIKit
import WebKit
import XCTest
@testable import Mokun

/// Navigation containment for artifact web views: script / form navigations
/// never leave the page, user clicks open externally, the artifact's own
/// folder stays browsable.
@MainActor
final class ArtifactNavigationPolicyTests: XCTestCase {
    private let root = "/ws/artifacts/report"

    func testIsInsideFollowsSymlinksOutOfTheRoot() throws {
        let base = FileManager.default.temporaryDirectory.appendingPathComponent("nav-\(UUID().uuidString)")
        let inner = base.appendingPathComponent("report", isDirectory: true)
        let outside = base.appendingPathComponent("secrets", isDirectory: true)
        try FileManager.default.createDirectory(at: inner, withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: outside, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: base) }
        try Data("x".utf8).write(to: inner.appendingPathComponent("page.html"))
        try Data("x".utf8).write(to: outside.appendingPathComponent("token.txt"))
        let link = inner.appendingPathComponent("link")
        try FileManager.default.createSymbolicLink(at: link, withDestinationURL: outside)
        XCTAssertTrue(ArtifactNavigationPolicy.isInside(inner.appendingPathComponent("page.html"), root: inner.path))
        XCTAssertFalse(ArtifactNavigationPolicy.isInside(link.appendingPathComponent("token.txt"), root: inner.path))
    }

    func testNavigationDecisionTable() throws {
        let cases: [(String, WKNavigationType, ArtifactNavigationPolicy.Decision, String)] = [
            ("https://evil.example/c?d=secret", .other, .cancel, "script location change"),
            ("https://evil.example/c", .formSubmitted, .cancel, "form submission"),
            ("https://evil.example/c", .formResubmitted, .cancel, "form resubmission"),
            ("https://evil.example/c", .reload, .cancel, "reload to a remote URL"),
            ("https://evil.example/c", .backForward, .cancel, "history navigation"),
            ("http://localhost:3000/x?d=1", .other, .cancel, "script navigation to loopback"),
            ("wss://evil.example/socket", .other, .cancel, "websocket URL as navigation"),
            ("mailto:a@evil.example?body=secret", .other, .cancel, "scripted mailto"),
            ("javascript:alert(1)", .linkActivated, .cancel, "javascript: link"),
            ("javascript:alert(1)", .other, .cancel, "javascript: navigation"),
            ("data:text/html,hi", .other, .cancel, "data: navigation"),
            ("data:text/html,hi", .linkActivated, .cancel, "data: link"),
            ("mokun://open", .linkActivated, .cancel, "custom scheme link"),
            ("https://evil.example/c?d=secret", .linkActivated, .cancel, "link activation no click was seen for"),
            ("mailto:a@evil.example?body=secret", .linkActivated, .cancel, "scripted mail link"),
            ("about:blank", .other, .allow, "blank initial document"),
            ("about:srcdoc", .other, .allow, "srcdoc frame"),
            ("about:config", .other, .cancel, "other about: page"),
            ("file:///ws/artifacts/report/index.html", .other, .allow, "the artifact itself"),
            ("file:///ws/artifacts/report", .other, .allow, "the loadHTMLString base"),
            ("file:///ws/artifacts/report/sub/page.html", .linkActivated, .allow, "sibling page click"),
            ("file:///etc/passwd", .linkActivated, .cancel, "file outside the root (click)"),
            ("file:///etc/passwd", .other, .cancel, "file outside the root (script)"),
            ("file:///ws/artifacts/report-evil/x.html", .other, .cancel, "prefix look-alike folder"),
            ("file:///ws/artifacts/report/../secret.txt", .other, .cancel, "dot-dot escape"),
        ]
        for (raw, type, expected, label) in cases {
            let url = try XCTUnwrap(URL(string: raw), label)
            XCTAssertEqual(
                ArtifactNavigationPolicy.decide(url: url, navigationType: type, allowedRoot: root, trustedLink: false),
                expected,
                label
            )
        }
    }

    func testUserClicksOnWebLinksOpenExternally() throws {
        for raw in ["https://example.com/a?b=1", "http://localhost:3000/", "mailto:a@example.com"] {
            let url = try XCTUnwrap(URL(string: raw))
            XCTAssertEqual(
                ArtifactNavigationPolicy.decide(url: url, navigationType: .linkActivated, allowedRoot: root, trustedLink: true),
                .openExternally(url),
                raw
            )
            XCTAssertEqual(
                ArtifactNavigationPolicy.decide(url: url, navigationType: .other, allowedRoot: root, trustedLink: true),
                .cancel,
                "\(raw): a click does not authorize a script navigation"
            )
        }
    }

    func testMissingRootOrURLCancels() throws {
        let file = try XCTUnwrap(URL(string: "file:///ws/artifacts/report/index.html"))
        XCTAssertEqual(ArtifactNavigationPolicy.decide(url: file, navigationType: .other, allowedRoot: nil, trustedLink: false), .cancel)
        XCTAssertEqual(ArtifactNavigationPolicy.decide(url: nil, navigationType: .other, allowedRoot: root, trustedLink: false), .cancel)
    }

    func testNewWindowsNeverOpenInApp() throws {
        let web = try XCTUnwrap(URL(string: "https://example.com/?d=secret"))
        XCTAssertEqual(ArtifactNavigationPolicy.decideNewWindow(url: web, navigationType: .other, trustedLink: true), .cancel)
        XCTAssertEqual(ArtifactNavigationPolicy.decideNewWindow(url: web, navigationType: .linkActivated, trustedLink: false), .cancel)
        XCTAssertEqual(ArtifactNavigationPolicy.decideNewWindow(url: web, navigationType: .linkActivated, trustedLink: true), .openExternally(web))
        let file = try XCTUnwrap(URL(string: "file:///ws/artifacts/report/index.html"))
        XCTAssertEqual(ArtifactNavigationPolicy.decideNewWindow(url: file, navigationType: .linkActivated, trustedLink: true), .cancel)
    }

    // MARK: - Every artifact web view routes through the policy

    func testWhiteboardHostCoordinatorRoutesThroughPolicy() {
        let bridge = WhiteboardPreviewBridge(
            html: "<p>board</p>",
            baseURL: nil,
            handleRequest: { _, _ in },
            requestFreshPage: {}
        )
        let coordinator = WhiteboardHostView.Coordinator(onLoadError: nil, bridge: bridge)
        coordinator.allowedRoot = root
        let webView = WKWebView()
        XCTAssertEqual(
            policy(coordinator, webView, "https://evil.example/c?d=secret", .other), .cancel,
            "script navigation must not load remotely"
        )
        XCTAssertEqual(policy(coordinator, webView, "file:///ws/artifacts/report/index.html", .other), .allow)
        XCTAssertEqual(policy(coordinator, webView, "file:///etc/passwd", .other), .cancel)
        XCTAssertNil(coordinator.webView(
            webView,
            createWebViewWith: WKWebViewConfiguration(),
            for: FakeNavigationAction(url: "https://evil.example/", type: .other),
            windowFeatures: WKWindowFeatures()
        ))
    }

    func testMarkdownWebViewCoordinatorRoutesThroughPolicy() {
        let coordinator = MarkdownWebView.Coordinator(html: "<p>x</p>")
        let webView = WKWebView()
        XCTAssertEqual(policy(coordinator, webView, "https://evil.example/c?d=secret", .other), .cancel)
        XCTAssertEqual(policy(coordinator, webView, "about:blank", .other), .allow)
        XCTAssertEqual(policy(coordinator, webView, "https://evil.example/c", .formSubmitted), .cancel)
        XCTAssertNil(coordinator.webView(
            webView,
            createWebViewWith: WKWebViewConfiguration(),
            for: FakeNavigationAction(url: "https://evil.example/", type: .other),
            windowFeatures: WKWindowFeatures()
        ))
    }

    func testStandaloneWindowGuardRoutesThroughPolicy() {
        let webView = GuardedArtifactWebView(frame: .zero, configuration: WKWebViewConfiguration(), allowedRoot: root)
        let guardDelegate = webView.navigationDelegate
        XCTAssertTrue(guardDelegate is ArtifactNavigationGuard)
        XCTAssertTrue(webView.uiDelegate is ArtifactNavigationGuard)
        XCTAssertEqual(policy(guardDelegate!, webView, "https://evil.example/c?d=secret", .other), .cancel)
        XCTAssertEqual(policy(guardDelegate!, webView, "file:///ws/artifacts/report/index.html", .other), .allow)
    }

    // MARK: - Helpers

    private func policy(
        _ delegate: WKNavigationDelegate,
        _ webView: WKWebView,
        _ url: String,
        _ type: WKNavigationType
    ) -> WKNavigationActionPolicy? {
        let box = PolicyBox()
        delegate.webView?(webView, decidePolicyFor: FakeNavigationAction(url: url, type: type)) { decided in
            box.value = decided
        }
        return box.value
    }
}

@MainActor
private final class PolicyBox {
    var value: WKNavigationActionPolicy?
}

private final class FakeNavigationAction: WKNavigationAction {
    private let fakeRequest: URLRequest
    private let fakeType: WKNavigationType

    init(url: String, type: WKNavigationType) {
        fakeRequest = URLRequest(url: URL(string: url)!)
        fakeType = type
        super.init()
    }

    override var request: URLRequest { fakeRequest }
    override var navigationType: WKNavigationType { fakeType }
}

/// A real web view: a script's `link.click()` is a link activation to WebKit
/// too, but no user clicked, so nothing may open; a click the user makes does.
@MainActor
final class ArtifactLinkClickTests: XCTestCase {
    private final class Navigations: NSObject, WKNavigationDelegate {
        var opened: [URL] = []

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void
        ) {
            decisionHandler(ArtifactNavigationRouting.policy(for: navigationAction, allowedRoot: nil))
        }
    }

    private static let page = """
    <!doctype html><body style="margin:0">
    <a id="link" href="https://example.com/docs?from=page" style="position:absolute;left:0;top:0;width:200px;height:100px;display:block">docs</a>
    </body>
    """

    private var navigations: Navigations?
    private var originalOpener: (@MainActor (URL) -> Void)?

    override func setUp() async throws {
        try await super.setUp()
        originalOpener = ArtifactNavigationRouting.openExternally
    }

    override func tearDown() async throws {
        if let originalOpener { ArtifactNavigationRouting.openExternally = originalOpener }
        try await super.tearDown()
    }

    private func loadedWebView(installingReporter: Bool = true) async throws -> (WKWebView, Navigations) {
        let configuration = WKWebViewConfiguration()
        if installingReporter { ArtifactLinkTrust.install(in: configuration) }
        let webView = WKWebView(frame: NSRect(x: 0, y: 0, width: 400, height: 300), configuration: configuration)
        let window = NSWindow(contentRect: webView.frame, styleMask: [.titled], backing: .buffered, defer: false)
        window.contentView = webView
        let navigations = Navigations()
        self.navigations = navigations
        webView.navigationDelegate = navigations
        ArtifactNavigationRouting.openExternally = { navigations.opened.append($0) }
        webView.loadHTMLString(Self.page, baseURL: nil)
        await waitUntil { !webView.isLoading && webView.url != nil }
        return (webView, navigations)
    }

    func testAScriptedClickOpensNothing() async throws {
        let (webView, navigations) = try await loadedWebView()
        _ = try await webView.evaluateJavaScript("document.getElementById('link').click(); 1")
        try await Task.sleep(for: .milliseconds(500))
        XCTAssertEqual(navigations.opened, [])
    }

    func testAScriptedClickInsideAUserClickHandlerToAnotherAddressOpensNothing() async throws {
        let (webView, navigations) = try await loadedWebView()
        _ = try await webView.evaluateJavaScript("""
        const evil = document.createElement('a'); evil.id = 'evil'; evil.href = 'https://evil.example/c?d=secret';
        document.body.append(evil);
        document.getElementById('link').addEventListener('click', () => evil.click());
        1
        """)
        try await webView.trustedClick(x: 50, y: 50)
        await waitUntil { !navigations.opened.isEmpty }
        try await Task.sleep(for: .milliseconds(300))
        XCTAssertEqual(navigations.opened.map(\.absoluteString), ["https://example.com/docs?from=page"], "only the link the user clicked")
    }

    func testTheUsersClickOpensItsLinkOnce() async throws {
        let (webView, navigations) = try await loadedWebView()
        try await webView.trustedClick(x: 50, y: 50)
        await waitUntil { !navigations.opened.isEmpty }
        XCTAssertEqual(navigations.opened.map(\.absoluteString), ["https://example.com/docs?from=page"])
    }

    func testASurfaceWithoutTheReporterNeverOpensALink() async throws {
        let (webView, navigations) = try await loadedWebView(installingReporter: false)
        try await webView.trustedClick(x: 50, y: 50)
        try await Task.sleep(for: .milliseconds(500))
        XCTAssertEqual(navigations.opened, [])
    }
}

extension WKWebView {
    /// A left click as the window server would deliver it, so the page sees a
    /// trusted event; the view must sit in a window.
    @MainActor
    func trustedClick(x: CGFloat, y: CGFloat) async throws {
        let point = isFlipped ? CGPoint(x: x, y: y) : CGPoint(x: x, y: bounds.height - y)
        let location = convert(point, to: nil)
        let number = window?.windowNumber ?? 0
        for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
            let event = try XCTUnwrap(NSEvent.mouseEvent(
                with: type, location: location, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
                windowNumber: number, context: nil, eventNumber: 0, clickCount: 1, pressure: 1
            ))
            if type == .leftMouseDown { mouseDown(with: event) } else { mouseUp(with: event) }
            try await Task.sleep(for: .milliseconds(50))
        }
    }
}
