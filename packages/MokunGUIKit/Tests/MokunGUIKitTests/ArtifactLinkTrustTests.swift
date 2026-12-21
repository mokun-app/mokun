#if canImport(AppKit)
import AppKit
#endif
import WebKit
import XCTest
@testable import MokunGUIKit

final class ArtifactLinkTrustTests: XCTestCase {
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
