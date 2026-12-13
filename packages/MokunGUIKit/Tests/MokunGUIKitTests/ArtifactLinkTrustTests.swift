#if canImport(AppKit)
import AppKit
#endif
import WebKit
import XCTest
@testable import MokunGUIKit

final class ArtifactLinkTrustTests: XCTestCase {
    func testOnlyATrustedLinkActivationOpensOutsideThePage() throws {
        let web = try XCTUnwrap(URL(string: "https://example.com/a?b=1"))
        let mail = try XCTUnwrap(URL(string: "mailto:a@example.com"))
        XCTAssertEqual(ArtifactLinkRule.externalTarget(web, navigationType: .linkActivated, trusted: true), web)
        XCTAssertEqual(ArtifactLinkRule.externalTarget(mail, navigationType: .linkActivated, trusted: true), mail)
        XCTAssertNil(ArtifactLinkRule.externalTarget(web, navigationType: .linkActivated, trusted: false), "script click")
        XCTAssertNil(ArtifactLinkRule.externalTarget(web, navigationType: .other, trusted: true), "script navigation")
        XCTAssertNil(ArtifactLinkRule.externalTarget(web, navigationType: .formSubmitted, trusted: true))
        for raw in ["javascript:alert(1)", "data:text/html,hi", "file:///etc/passwd", "mokun://open", "wss://evil.example/"] {
            let url = try XCTUnwrap(URL(string: raw))
            XCTAssertNil(ArtifactLinkRule.externalTarget(url, navigationType: .linkActivated, trusted: true), raw)
        }
        XCTAssertNil(ArtifactLinkRule.externalTarget(nil, navigationType: .linkActivated, trusted: true))
    }

    func testAClickAuthorizesExactlyItsAddressOnceAndBrieflyOnly() throws {
        let clicked = try XCTUnwrap(URL(string: "https://example.com/docs"))
        let other = try XCTUnwrap(URL(string: "https://evil.example/c?d=secret"))
        var clicks = ArtifactLinkClicks()
        clicks.record(clicked.absoluteString, at: 100)

        XCTAssertFalse(clicks.consume(other, at: 100.1), "a script re-targeting the click")
        XCTAssertTrue(clicks.consume(clicked, at: 100.1))
        XCTAssertFalse(clicks.consume(clicked, at: 100.2), "one click opens one navigation")

        clicks.record(clicked.absoluteString, at: 200)
        XCTAssertFalse(clicks.consume(clicked, at: 200 + ArtifactLinkClicks.lifetime + 0.1), "an old click")
    }

    func testOnlyTheLatestClicksAreKept() throws {
        var clicks = ArtifactLinkClicks()
        for index in 0..<10 { clicks.record("https://example.com/\(index)", at: 1) }
        XCTAssertEqual(clicks.count, 4)
    }

    @MainActor
    func testAWebViewWithoutTheReporterTrustsNothing() throws {
        let webView = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
        XCTAssertFalse(ArtifactLinkTrust.consume(try XCTUnwrap(URL(string: "https://example.com/")), in: webView))
        XCTAssertFalse(ArtifactLinkTrust.consume(try XCTUnwrap(URL(string: "https://example.com/")), in: nil))
    }

    @MainActor
    func testInstallingTwiceAddsOneReporter() {
        let configuration = WKWebViewConfiguration()
        ArtifactLinkTrust.install(in: configuration)
        ArtifactLinkTrust.install(in: configuration)
        XCTAssertEqual(configuration.userContentController.userScripts.count, 1)
    }

    func testAnActivationAuthorizesOneRequestAndBrieflyOnly() {
        var activation = ArtifactUserActivation()
        XCTAssertFalse(activation.consume(at: 5), "no input at all")
        activation.record(at: 10)
        XCTAssertTrue(activation.consume(at: 10.1))
        XCTAssertFalse(activation.consume(at: 10.2), "one gesture opens one request")
        activation.record(at: 20)
        XCTAssertFalse(activation.consume(at: 20 + ArtifactUserActivation.lifetime + 0.1), "an old input")
        activation.record(at: 30)
        activation.record(at: 31)
        XCTAssertTrue(activation.consume(at: 31.5), "pointer-down and click are one gesture")
        XCTAssertFalse(activation.consume(at: 31.6))
    }

    func testAPageRequestedOpenNeedsAnActivationOrTheUsersWord() throws {
        let url = try XCTUnwrap(URL(string: "https://example.com/a?b=1"))
        XCTAssertEqual(ArtifactLinkRule.pageRequestedOpen(url, activated: true), .open(url))
        XCTAssertEqual(ArtifactLinkRule.pageRequestedOpen(url, activated: false), .confirm(url))
    }

    @MainActor
    func testActivationMessagesReachTheHostOncePerGesture() throws {
        let configuration = WKWebViewConfiguration()
        ArtifactLinkTrust.install(in: configuration)
        let webView = WKWebView(frame: .zero, configuration: configuration)
        let handler = try XCTUnwrap(ArtifactLinkTrust.handler(of: configuration.userContentController))
        XCTAssertFalse(ArtifactLinkTrust.consumeActivation(in: webView))
        handler.receive(name: ArtifactLinkTrust.activationMessageName, body: "pointerdown", at: ProcessInfo.processInfo.systemUptime)
        XCTAssertTrue(ArtifactLinkTrust.consumeActivation(in: webView))
        XCTAssertFalse(ArtifactLinkTrust.consumeActivation(in: webView))
        handler.receive(name: ArtifactLinkTrust.messageName, body: "https://example.com/", at: ProcessInfo.processInfo.systemUptime)
        XCTAssertFalse(ArtifactLinkTrust.consumeActivation(in: webView), "a link click is not an activation")
        XCTAssertFalse(ArtifactLinkTrust.consumeActivation(in: nil))
    }

    /// A page's own script — in the page or in a srcdoc frame — can fabricate
    /// every event type, but never a trusted one.
    @MainActor
    func testScriptedEventsNeverCountAsAnActivation() async throws {
        let configuration = WKWebViewConfiguration()
        ArtifactLinkTrust.install(in: configuration)
        let webView = WKWebView(frame: CGRect(x: 0, y: 0, width: 300, height: 200), configuration: configuration)
        let page = """
        <button id="b">go</button>
        <iframe id="f" srcdoc="<button id='c'>inner</button>"></iframe>
        <script>
          const fire = (target) => {
            for (const type of ['pointerdown', 'click', 'keydown']) {
              target.dispatchEvent(new Event(type, { bubbles: true }));
            }
          };
          document.getElementById('b').click();
          fire(document.getElementById('b'));
          fire(document);
          document.getElementById('f').addEventListener('load', () => {
            const inner = document.getElementById('f').contentDocument;
            inner.getElementById('c').click();
            fire(inner.getElementById('c'));
            window.__done = true;
          });
        </script>
        """
        let loaded = expectation(description: "page loaded")
        let delegate = LoadDelegate { loaded.fulfill() }
        webView.navigationDelegate = delegate
        webView.loadHTMLString(page, baseURL: nil)
        await fulfillment(of: [loaded], timeout: 10)
        for _ in 0..<100 {
            if try await webView.evaluateJavaScript("window.__done === true") as? Bool == true { break }
            try await Task.sleep(for: .milliseconds(50))
        }
        try await Task.sleep(for: .milliseconds(200))
        XCTAssertFalse(ArtifactLinkTrust.consumeActivation(in: webView))
        XCTAssertFalse(ArtifactLinkTrust.consume(try XCTUnwrap(URL(string: "https://example.com/")), in: webView))
    }

#if canImport(AppKit)
    /// The person's real click inside a srcdoc frame (what an MCP app's view is)
    /// reaches the host, so the page's open request has an input to point to.
    @MainActor
    func testARealClickInASrcdocFrameIsAnActivation() async throws {
        let configuration = WKWebViewConfiguration()
        ArtifactLinkTrust.install(in: configuration)
        let frame = CGRect(x: 0, y: 0, width: 300, height: 200)
        let webView = WKWebView(frame: frame, configuration: configuration)
        let window = NSWindow(contentRect: frame, styleMask: [.borderless], backing: .buffered, defer: false)
        window.contentView = webView
        window.orderFrontRegardless()
        defer { window.orderOut(nil) }
        let page = """
        <body style="margin:0"><iframe style="border:0;width:300px;height:200px" \
        srcdoc="<body style='margin:0'><button style='width:300px;height:200px'>go</button></body>"></iframe></body>
        """
        let loaded = expectation(description: "page loaded")
        let delegate = LoadDelegate { loaded.fulfill() }
        webView.navigationDelegate = delegate
        webView.loadHTMLString(page, baseURL: nil)
        await fulfillment(of: [loaded], timeout: 10)
        try await Task.sleep(for: .milliseconds(300))
        let point = NSPoint(x: 150, y: 100)
        for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
            let event = try XCTUnwrap(NSEvent.mouseEvent(
                with: type, location: point, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
                windowNumber: window.windowNumber, context: nil, eventNumber: 1, clickCount: 1, pressure: 1
            ))
            window.sendEvent(event)
            try await Task.sleep(for: .milliseconds(100))
        }
        try await Task.sleep(for: .milliseconds(300))
        XCTAssertTrue(ArtifactLinkTrust.consumeActivation(in: webView))
        XCTAssertFalse(ArtifactLinkTrust.consumeActivation(in: webView), "one gesture, one request")
    }
#endif

    func testEmbeddedPageLoadsItselfAndNothingElseWithoutAClick() throws {
        let document = try XCTUnwrap(URL(string: "http://100.64.0.1:8787/api/artifacts/s1/index.html"))
        let jump = try XCTUnwrap(URL(string: "http://100.64.0.1:8787/api/artifacts/s1/index.html#pricing"))
        let evil = try XCTUnwrap(URL(string: "https://evil.example/c?d=secret"))
        func decide(_ url: URL?, _ type: WKNavigationType, trusted: Bool = false) -> ArtifactEmbeddedNavigation.Decision {
            ArtifactEmbeddedNavigation.decide(url: url, navigationType: type, document: document, trusted: trusted)
        }
        XCTAssertEqual(decide(document, .other), .allow)
        XCTAssertEqual(decide(jump, .linkActivated), .allow)
        XCTAssertEqual(decide(try XCTUnwrap(URL(string: "about:blank")), .other), .allow)
        XCTAssertEqual(decide(evil, .other), .cancel)
        XCTAssertEqual(decide(evil, .linkActivated), .cancel, "a scripted click")
        XCTAssertEqual(decide(evil, .formSubmitted, trusted: true), .cancel)
        XCTAssertEqual(decide(evil, .linkActivated, trusted: true), .openExternally(evil))
        XCTAssertEqual(decide(try XCTUnwrap(URL(string: "http://100.64.0.1:8787/api/artifacts/s1/other.html")), .other), .cancel)
        XCTAssertEqual(decide(nil, .other), .cancel)
    }

    func testEmbeddedPageKeepsItsOwnFolderAndItsSrcdocFramesInPlace() throws {
        let document = try XCTUnwrap(URL(string: "http://100.64.0.1:8787/api/artifacts/s1/site/index.html"))
        func decide(_ raw: String, _ type: WKNavigationType = .linkActivated, mainFrame: Bool = true) throws -> ArtifactEmbeddedNavigation.Decision {
            ArtifactEmbeddedNavigation.decide(
                url: try XCTUnwrap(URL(string: raw)), navigationType: type, document: document, trusted: false, isMainFrame: mainFrame
            )
        }
        for raw in ["about:srcdoc", "about:blank", "about:srcdoc#x"] {
            XCTAssertEqual(try decide(raw, .other, mainFrame: false), .allow, raw)
        }
        for raw in [
            "http://100.64.0.1:8787/api/artifacts/s1/site/about.html",
            "http://100.64.0.1:8787/api/artifacts/s1/other/page.html?x=1#top",
            "http://100.64.0.1:8787/api/artifacts/s1/img/a%20b.png",
        ] {
            let url = try XCTUnwrap(URL(string: raw))
            XCTAssertEqual(try decide(raw), .loadAuthorized(url), "a click on a sibling file stays in the view: \(raw)")
        }
        let sibling = "http://100.64.0.1:8787/api/artifacts/s1/site/about.html"
        XCTAssertEqual(try decide(sibling, .other), .cancel, "a script does not navigate on its own")
        XCTAssertEqual(try decide(sibling, mainFrame: false), .cancel, "a frame navigation would carry no token")
        for raw in [
            "http://100.64.0.1:8787/api/artifacts/s2/index.html",
            "http://100.64.0.1:8787/api/artifacts/s1/../s2/index.html",
            "http://100.64.0.1:8787/api/artifacts/s1/%2e%2e/s2/index.html",
            "http://100.64.0.1:8787/api/state",
            "http://100.64.0.1:9999/api/artifacts/s1/site/about.html",
            "http://evil.example:8787/api/artifacts/s1/site/about.html",
            "https://100.64.0.1:8787/api/artifacts/s1/site/about.html",
        ] {
            XCTAssertNotEqual(try decide(raw), .loadAuthorized(try XCTUnwrap(URL(string: raw))), "outside the artifact folder: \(raw)")
        }
        XCTAssertEqual(try decide("https://example.com/docs"), .cancel, "an untrusted click on the web goes nowhere")
    }
}

@MainActor
private final class LoadDelegate: NSObject, WKNavigationDelegate {
    private let done: () -> Void

    init(done: @escaping () -> Void) {
        self.done = done
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        done()
    }
}
