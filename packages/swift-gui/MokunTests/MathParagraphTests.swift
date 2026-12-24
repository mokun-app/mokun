import SwiftUI
import WebKit
import XCTest
@testable import Mokun

/// A paragraph with a formula is a web view: its frame follows the rendered text.
@MainActor
final class MathParagraphTests: XCTestCase {
    private let text = "The area of a circle is $A = \\pi r^2$, " + String(repeating: "and the harbor wall is long ", count: 12)

    func testTheFrameHoldsTheWholeParagraphAtAnyWidth() async throws {
        try XCTSkipUnless(WebPreviewAssets.isBundled)
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 700, height: 600), styleMask: [.borderless], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.contentView = NSHostingView(rootView: VStack { MarkdownProseView(text); Spacer() })
        window.orderBack(nil)
        defer { window.close() }

        let wide = try await settledHeight(in: window)
        window.setContentSize(NSSize(width: 260, height: 600))
        let narrow = try await settledHeight(in: window)
        XCTAssertGreaterThan(narrow, wide)
        window.setContentSize(NSSize(width: 700, height: 600))
        let again = try await settledHeight(in: window)
        XCTAssertEqual(again, wide, accuracy: 1)
    }

    func testThePageBringsTheGroundItStandsOn() {
        for isDark in [false, true] {
            let theme = PreviewTheme(isDark: isDark)
            let page = WebPreviewHTML.proseWithMath(text, theme: theme, fontSize: 15)
            XCTAssertTrue(page.contains("background: \(theme.pageBackground)"))
        }
    }

    /// The view's height once it equals the rendered text's.
    private func settledHeight(in window: NSWindow) async throws -> CGFloat {
        for _ in 0..<100 {
            try await Task.sleep(for: .milliseconds(50))
            guard let web = webView(in: window.contentView),
                  let rendered = try? await web.evaluateJavaScript(
                      "document.querySelector('.katex') ? Math.ceil(document.documentElement.getBoundingClientRect().height) : 0"
                  ) as? NSNumber, rendered.doubleValue > 0
            else { continue }
            if abs(web.frame.height - rendered.doubleValue) < 1, web.frame.width <= window.frame.width { return web.frame.height }
        }
        XCTFail("the frame never matched the rendered text")
        return 0
    }

    private func webView(in view: NSView?) -> WKWebView? {
        guard let view else { return nil }
        if let web = view as? WKWebView { return web }
        return view.subviews.lazy.compactMap { self.webView(in: $0) }.first
    }
}
