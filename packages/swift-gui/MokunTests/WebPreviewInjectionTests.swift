import WebKit
import XCTest
@testable import Mokun

/// The math preview interpolates a `$$…$$` expression into a `<script>` block.
/// The old escaper handled `\`, `"` and `\n` only, so an expression containing
/// `</script>` broke out of the element and ran as page script — and assistant
/// markdown can quote a fetched web page verbatim.
@MainActor
final class WebPreviewInjectionTests: XCTestCase {

    private let breakout = "</script><script>window.__pwned = true;</script>"

    // MARK: - Encoding (pure)

    func testScriptLiteralCannotSpellAClosingTag() {
        let literal = WebPreviewHTML.javaScriptStringLiteral(breakout)
        XCTAssertFalse(literal.contains("</script>"), "the payload must not survive verbatim")
        XCTAssertFalse(literal.contains("<"), "no raw < may remain — a tag must be unspellable")
    }

    func testScriptLiteralNeutralisesJavaScriptLineTerminators() {
        // JSON leaves these raw; JavaScript treats them as line breaks, which
        // terminates a string literal.
        let literal = WebPreviewHTML.javaScriptStringLiteral("a\u{2028}b\u{2029}c")
        XCTAssertTrue(literal.contains("\\u2028"))
        XCTAssertTrue(literal.contains("\\u2029"))
    }

    func testScriptLiteralRoundTripsOrdinaryMath() {
        let literal = WebPreviewHTML.javaScriptStringLiteral("\\frac{a}{b} + \"q\"")
        XCTAssertTrue(literal.hasPrefix("\""))
        XCTAssertTrue(literal.hasSuffix("\""))
        XCTAssertTrue(literal.contains("\\\\frac"), "a TeX backslash must survive as an escape")
    }

    // MARK: - The real thing: does it execute in a WKWebView?

    /// Loads generated HTML and asks the page whether the payload ran.
    private func evaluatePwnedFlag(in html: String) async throws -> Bool {
        let webView = WKWebView(frame: .init(x: 0, y: 0, width: 400, height: 200))
        let delegate = LoadWaiter()
        webView.navigationDelegate = delegate
        webView.loadHTMLString(html, baseURL: WebPreviewAssets.baseURL)
        await delegate.waitForLoad()
        // Give inline scripts a beat to run.
        try? await Task.sleep(for: .milliseconds(300))
        let result = try? await webView.evaluateJavaScript("window.__pwned === true")
        return (result as? Bool) ?? false
    }

    func testInjectedScriptDoesNotExecuteInTheMathPreview() async throws {
        let html = WebPreviewHTML.math(breakout, theme: PreviewTheme(isDark: false))
        let pwned = try await evaluatePwnedFlag(in: html)
        XCTAssertFalse(pwned, "the injected script must not run in the preview")
    }

    func testMathPreviewStillRendersNormalExpressions() async throws {
        guard WebPreviewAssets.isBundled else {
            throw XCTSkip("KaTeX assets are not bundled in this build")
        }
        let html = WebPreviewHTML.math("x^2 + y^2 = z^2", theme: PreviewTheme(isDark: false))
        let webView = WKWebView(frame: .init(x: 0, y: 0, width: 400, height: 200))
        let delegate = LoadWaiter()
        webView.navigationDelegate = delegate
        webView.loadHTMLString(html, baseURL: WebPreviewAssets.baseURL)
        await delegate.waitForLoad()
        try? await Task.sleep(for: .milliseconds(500))

        let rendered = try? await webView.evaluateJavaScript(
            "document.querySelectorAll('#math .katex').length > 0"
        )
        XCTAssertEqual(rendered as? Bool, true, "the fix must not break actual math rendering")
    }

    // MARK: - Link schemes (3-16)

    func testOnlyWebAndMailSchemesAreHandedToTheOS() {
        for allowed in ["https://example.com", "http://example.com", "mailto:a@b.c"] {
            let url = URL(string: allowed)!
            XCTAssertEqual(
                ArtifactNavigationPolicy.decide(url: url, navigationType: .linkActivated, allowedRoot: nil, trustedLink: true),
                .openExternally(url),
                "\(allowed) should open"
            )
        }
        for blocked in [
            "javascript:alert(1)",
            "file:///etc/passwd",
            "x-apple-shortcuts://run-shortcut?name=Wipe",
            "ftp://example.com"
        ] {
            XCTAssertEqual(
                ArtifactNavigationPolicy.decide(url: URL(string: blocked)!, navigationType: .linkActivated, allowedRoot: nil, trustedLink: true),
                .cancel,
                "\(blocked) must not be handed to NSWorkspace"
            )
        }
    }

    func testSchemeCheckIsCaseInsensitive() {
        let upper = URL(string: "HTTPS://example.com")!
        XCTAssertEqual(
            ArtifactNavigationPolicy.decide(url: upper, navigationType: .linkActivated, allowedRoot: nil, trustedLink: true),
            .openExternally(upper)
        )
        XCTAssertEqual(
            ArtifactNavigationPolicy.decide(url: URL(string: "JavaScript:alert(1)")!, navigationType: .linkActivated, allowedRoot: nil, trustedLink: true),
            .cancel
        )
    }
}

private final class LoadWaiter: NSObject, WKNavigationDelegate {
    private var continuation: CheckedContinuation<Void, Never>?
    private var finished = false

    func waitForLoad() async {
        if finished { return }
        await withCheckedContinuation { continuation in
            self.continuation = continuation
        }
    }

    private func complete() {
        guard !finished else { return }
        finished = true
        continuation?.resume()
        continuation = nil
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { complete() }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { complete() }
    func webView(
        _ webView: WKWebView,
        didFailProvisionalNavigation navigation: WKNavigation!,
        withError error: Error
    ) { complete() }
}
