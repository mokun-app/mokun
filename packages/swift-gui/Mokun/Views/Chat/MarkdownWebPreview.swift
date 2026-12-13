import MokunGUIKit
import AppKit
import SwiftUI
import WebKit

// MARK: - Browser-backed Markdown Blocks

struct BrowserRenderedBlock: View {
    let title: String
    let systemImage: String
    let html: String
    var minContentHeight: CGFloat = 220
    var maxContentHeight: CGFloat = 520
    /// Grow the frame to the rendered document height (clamped) instead of
    /// pinning `minContentHeight` — diagrams are content-sized.
    var autoHeight: Bool = false

    @State private var contentHeight: CGFloat = 0

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                Image(systemName: systemImage)
                    .font(MokunType.glyph(MokunIconSize.inline, weight: .semibold))
                    .accessibilityHidden(true)
                Text(title)
                    .font(MokunTheme.chromeFont(MokunType.caption, weight: .semibold))
                Spacer()
                Button {
                    MarkdownPreviewWindow.openHTML(html, title: title)
                } label: {
                    Image(systemName: "arrow.up.left.and.arrow.down.right")
                        .font(MokunType.glyph(MokunIconSize.tiny, weight: .medium))
                        .frame(width: MokunControlSize.miniIcon, height: MokunControlSize.miniIcon)
                        .contentShape(Rectangle())
                        .accessibilityHidden(true)
                }
                .buttonStyle(.plain)
                .help("Open in a separate window")
                .accessibilityLabel("Open in a separate window")
            }
            .foregroundStyle(MokunTheme.inkMuted)
            .padding(.horizontal, 10)
            .padding(.vertical, 8)
            .background(MokunTheme.panelMuted.opacity(MokunOpacity.strong))

            MarkdownWebView(
                html: html,
                autoHeight: autoHeight,
                minHeight: minContentHeight,
                maxHeight: maxContentHeight,
                onContentHeight: { contentHeight = $0 }
            )
            .background(MokunTheme.panelBackground.opacity(MokunOpacity.hitTarget))
            .frame(height: MarkdownWebView.resolvedAutoHeight(
                contentHeight: contentHeight,
                minHeight: minContentHeight,
                maxHeight: maxContentHeight
            ))
        }
        .clipShape(RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
                .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
        )
        .padding(.vertical, 6)
    }
}

struct MarkdownWebView: NSViewRepresentable {
    let html: String
    /// Opt-in: the hosting frame tracks the rendered document height, clamped
    /// to `[minHeight, maxHeight]`. Page height arrives via the
    /// `webViewContentHeightChannel` message (injected generic reporter, or a
    /// page-specific reporter for pages with fixed-height bodies like mermaid).
    var autoHeight: Bool = false
    var minHeight: CGFloat = 0
    var maxHeight: CGFloat = .greatestFiniteMagnitude
    var onContentHeight: ((CGFloat) -> Void)? = nil

    /// Auto-height frame policy: unseen content pins `minHeight`; otherwise
    /// clamp the natural height into the caller's bounds.
    nonisolated static func resolvedAutoHeight(
        contentHeight: CGFloat,
        minHeight: CGFloat,
        maxHeight: CGFloat
    ) -> CGFloat {
        WebViewAutoHeight.resolvedHeight(
            contentHeight: contentHeight,
            minHeight: minHeight,
            maxHeight: maxHeight
        )
    }

    func makeNSView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        ArtifactLinkTrust.install(in: configuration)
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        context.coordinator.networkGate.prepare(configuration)
        if autoHeight {
            WebViewAutoHeight.installHeightReporting(into: configuration)
            configuration.userContentController.add(
                context.coordinator,
                name: webKitAutoHeightChannel
            )
            context.coordinator.onContentHeight = onContentHeight
            context.coordinator.heightBounds = (minHeight, maxHeight)
        }
        let webView = WKWebView(frame: .zero, configuration: configuration)
        // Public alternative to the private `drawsBackground` KVC:
        // that key is undocumented, can break on any macOS update, and is an
        // App Store review risk. `underPageBackgroundColor` is macOS 12+; the
        // deployment target is Tahoe 26 so it is always available.
        webView.underPageBackgroundColor = .clear
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        context.coordinator.load(html: html, in: webView)
        return webView
    }

    func updateNSView(_ webView: WKWebView, context: Context) {
        if autoHeight {
            context.coordinator.onContentHeight = onContentHeight
            context.coordinator.heightBounds = (minHeight, maxHeight)
        }
        guard context.coordinator.lastHTML != html else { return }
        context.coordinator.lastHTML = html
        if autoHeight { context.coordinator.resetContentHeight() }
        context.coordinator.load(html: html, in: webView)
    }

    /// The user-content controller strongly retains the message handler —
    /// without this teardown every dismissed preview leaks its coordinator.
    static func dismantleNSView(_ webView: WKWebView, coordinator: Coordinator) {
        webView.configuration.userContentController.removeScriptMessageHandler(
            forName: webKitAutoHeightChannel
        )
    }

    func makeCoordinator() -> Coordinator {
        Coordinator(html: html)
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        var lastHTML: String
        var onContentHeight: ((CGFloat) -> Void)?
        var heightBounds: (minHeight: CGFloat, maxHeight: CGFloat) = (0, .greatestFiniteMagnitude)
        private var reportedContentHeight: CGFloat = 0
        private let allowedRoot: String?
        /// Rendered markdown is model output: no load before the network rule list is installed.
        let networkGate = ArtifactNetworkGate()

        init(html: String) {
            lastHTML = html
            allowedRoot = WebPreviewAssets.baseURL?.path
        }

        func deliverContentHeight(_ raw: CGFloat) {
            // Clamp on arrival: a page reporter can post a natural height above
            // the frame cap; clamping here keeps repeated reports from
            // oscillating the SwiftUI state around the cap.
            let clamped = min(max(raw, heightBounds.minHeight), heightBounds.maxHeight)
            guard clamped != reportedContentHeight else { return }
            reportedContentHeight = clamped
            onContentHeight?(clamped)
        }

        /// Called while SwiftUI updates the representable: the state behind
        /// `onContentHeight` is written on the next turn, never inside the update.
        @MainActor
        func resetContentHeight() {
            reportedContentHeight = 0
            Task { [weak self] in self?.onContentHeight?(0) }
        }

        private var reloadsAfterTermination = 0

        /// A killed web content process leaves a blank view; the page is loaded again, a
        /// bounded number of times so a page that crashes the process cannot loop.
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            guard reloadsAfterTermination < 2 else { return }
            reloadsAfterTermination += 1
            reportedContentHeight = 0
            load(html: lastHTML, in: webView)
        }

        func load(html: String, in webView: WKWebView) {
            networkGate.load(in: webView) { [weak webView] in
                webView?.loadHTMLString(html, baseURL: WebPreviewAssets.baseURL)
            }
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void
        ) {
            // The href / script target is model output (it may quote a fetched
            // page): one policy for every artifact web view.
            decisionHandler(ArtifactNavigationRouting.policy(for: navigationAction, allowedRoot: allowedRoot))
        }

        func webView(
            _ webView: WKWebView,
            createWebViewWith configuration: WKWebViewConfiguration,
            for navigationAction: WKNavigationAction,
            windowFeatures: WKWindowFeatures
        ) -> WKWebView? {
            ArtifactNavigationRouting.newWindow(for: navigationAction)
        }
    }
}

@MainActor
enum MarkdownPreviewWindow {
    static func openHTML(_ html: String, title: String) {
        let rect = NSRect(x: 0, y: 0, width: 1280, height: 860)
        let window = NSWindow(
            contentRect: rect,
            styleMask: [.titled, .closable, .resizable, .miniaturizable],
            backing: .buffered,
            defer: false
        )
        window.title = title
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        ArtifactLinkTrust.install(in: configuration)
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        let gate = ArtifactNetworkGate()
        gate.prepare(configuration)
        let webView = GuardedArtifactWebView(
            frame: rect,
            configuration: configuration,
            allowedRoot: WebPreviewAssets.baseURL?.path
        )
        // Public alternative to the private `drawsBackground` KVC:
        // that key is undocumented, can break on any macOS update, and is an
        // App Store review risk. `underPageBackgroundColor` is macOS 12+; the
        // deployment target is Tahoe 26 so it is always available.
        webView.underPageBackgroundColor = .clear
        webView.autoresizingMask = [.width, .height]
        gate.load(in: webView) { [weak webView] in
            webView?.loadHTMLString(html, baseURL: WebPreviewAssets.baseURL)
        }
        window.contentView = webView
        window.setContentSize(NSSize(width: 1280, height: 860))
        window.center()
        window.makeKeyAndOrderFront(nil)
        AuxiliaryWindowRetention.shared.retain(window)
    }
}

enum WebPreviewAssets {
    /// Folder-reference bundling nests `Mokun/Resources` under `Contents/Resources/Resources/`.
    static func resolveBaseURL(in resources: URL?, fileManager: FileManager = .default) -> URL? {
        guard let resources else { return nil }
        for relative in ["Resources/web-preview", "web-preview"] {
            let candidate = resources.appendingPathComponent(relative, isDirectory: true)
            if fileManager.fileExists(atPath: candidate.path) {
                return candidate
            }
        }
        return nil
    }

    static var baseURL: URL? {
        resolveBaseURL(in: Bundle.main.resourceURL)
    }

    static func hasMermaid(at baseURL: URL, fileManager: FileManager = .default) -> Bool {
        fileManager.fileExists(atPath: baseURL.appendingPathComponent("mermaid/mermaid.min.js").path)
    }

    static func isBundled(at baseURL: URL?, fileManager: FileManager = .default) -> Bool {
        guard let baseURL else { return false }
        let katex = baseURL.appendingPathComponent("katex/katex.min.js")
        return hasMermaid(at: baseURL, fileManager: fileManager)
            && fileManager.fileExists(atPath: katex.path)
    }

    static var isBundled: Bool {
        isBundled(at: baseURL)
    }
}

struct PreviewTheme {
    let isDark: Bool

    static func current(_ scheme: ColorScheme) -> PreviewTheme {
        PreviewTheme(isDark: scheme == .dark)
    }

    private func css(_ color: Color) -> String { MokunTheme.cssHex(color, dark: isDark) }

    var pageBackground: String { css(MokunTheme.windowBackground) }
    var textColor: String { css(MokunTheme.ink) }
    var mutedTextColor: String { css(MokunTheme.inkMuted) }
    var borderColor: String { css(MokunTheme.border) }
    var accentColor: String { css(MokunTheme.accent) }
    var panelBackground: String { css(MokunTheme.panelBackground) }
    var panelMuted: String { css(MokunTheme.panelMuted) }
}

enum WebPreviewHTML {
    static func document(_ body: String, theme: PreviewTheme) -> String {
        """
        <!doctype html>
        <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1">
          <style>
            html, body { margin: 0; padding: 0; background: \(theme.pageBackground); color: \(theme.textColor); font: 15px -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif; }
            body { padding: 18px; box-sizing: border-box; }
            img, video, canvas, svg { max-width: 100%; height: auto; }
            table { border-collapse: collapse; width: 100%; }
            th, td { border: 1px solid \(theme.borderColor); padding: 8px 10px; }
            a { color: \(theme.accentColor); }
            code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
          </style>
        </head>
        <body>\(body)</body>
        </html>
        """
    }

    static func math(_ expression: String, theme: PreviewTheme, embedded: Bool = false) -> String {
        if WebPreviewAssets.isBundled {
            let literal = javaScriptStringLiteral(expression)
            let bodyCSS = embedded
                ? "body { padding: 18px; box-sizing: border-box; }"
                : "body { padding: 18px; box-sizing: border-box; min-height: 96px; display: flex; align-items: center; justify-content: center; overflow: auto; }"
            return """
            <!doctype html>
            <html>
            <head>
              <meta charset="utf-8">
              <meta name="viewport" content="width=device-width, initial-scale=1">
              <link rel="stylesheet" href="katex/katex.min.css">
              <style>
                html, body { margin: 0; padding: 0; background: \(theme.pageBackground); color: \(theme.textColor); }
                \(bodyCSS)
                .katex { font-size: 1.15em; }
              </style>
              <script src="katex/katex.min.js"></script>
            </head>
            <body>
              <div id="math"></div>
              <script>
                katex.render(\(literal), document.getElementById("math"), { displayMode: true, throwOnError: false });
              </script>
            </body>
            </html>
            """
        }
        return offlineFallbackPage(title: String(localized: "Math expression"), code: expression, theme: theme)
    }

    static func proseWithMath(
        _ markdown: String,
        theme: PreviewTheme,
        fontSize: CGFloat,
        preferUiFont: Bool = false
    ) -> String {
        let body = basicInlineMarkdownHTML(markdown)
        let fontStack = preferUiFont
            ? "-apple-system, BlinkMacSystemFont, \"SF Pro Text\", sans-serif"
            : "-apple-system, BlinkMacSystemFont, \"SF Pro Text\", serif"
        if WebPreviewAssets.isBundled {
            return """
            <!doctype html>
            <html>
            <head>
              <meta charset="utf-8">
              <meta name="viewport" content="width=device-width, initial-scale=1">
              <link rel="stylesheet" href="katex/katex.min.css">
              <style>
                html, body { margin: 0; padding: 0; background: transparent; color: \(theme.textColor); font: \(fontSize)px \(fontStack); }
                body { padding: 0; box-sizing: border-box; line-height: 1.45; }
                a { color: \(theme.accentColor); text-decoration: underline; }
                code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: \(MokunType.proseMatchedMonoSize(Double(fontSize)))px; color: \(theme.accentColor); }
                strong { font-weight: 600; }
              </style>
              <script src="katex/katex.min.js"></script>
              <script src="katex/contrib/auto-render.min.js"></script>
            </head>
            <body>
              <div id="content">\(body)</div>
              <script>
                renderMathInElement(document.getElementById("content"), {
                  delimiters: [
                    {left: '$$', right: '$$', display: true},
                    {left: '$', right: '$', display: false},
                    {left: '\\\\(', right: '\\\\)', display: false},
                    {left: '\\\\[', right: '\\\\]', display: true}
                  ],
                  throwOnError: false
                });
              </script>
            </body>
            </html>
            """
        }
        return offlineFallbackPage(title: String(localized: "Math prose"), code: markdown, theme: theme)
    }

    static func basicInlineMarkdownHTML(_ text: String) -> String {
        var html = escapeHTML(text)
        html = html.replacingOccurrences(
            of: #"\[([^\]]+)\]\(([^)]+)\)"#,
            with: #"<a href="$2">$1</a>"#,
            options: .regularExpression
        )
        html = html.replacingOccurrences(
            of: #"\*\*([^*]+)\*\*"#,
            with: "<strong>$1</strong>",
            options: .regularExpression
        )
        html = html.replacingOccurrences(
            of: #"(?<!\*)\*([^*]+)\*(?!\*)"#,
            with: "<em>$1</em>",
            options: .regularExpression
        )
        html = html.replacingOccurrences(
            of: #"`([^`]+)`"#,
            with: "<code>$1</code>",
            options: .regularExpression
        )
        return html.replacingOccurrences(of: "\n", with: "<br>")
    }

    private static func offlineFallbackPage(title: String, code: String, theme: PreviewTheme) -> String {
        """
        <!doctype html>
        <html>
        <head>
          <meta charset="utf-8">
          <style>
            html, body { margin: 0; padding: 16px; background: \(theme.pageBackground); color: \(theme.textColor); font: 13px ui-monospace, Menlo, monospace; }
            h1 { font: 600 12px -apple-system, BlinkMacSystemFont, sans-serif; color: \(theme.mutedTextColor); }
            pre { white-space: pre-wrap; margin: 0; }
          </style>
        </head>
        <body>
          <h1>\(escapeHTML(title)) — offline assets missing</h1>
          <pre>\(escapeHTML(code))</pre>
        </body>
        </html>
        """
    }

    private static func escapeHTML(_ value: String) -> String {
        value
            .replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")
            .replacingOccurrences(of: "\"", with: "&quot;")
    }

    /// Encodes a string as a JavaScript string **literal** (surrounding quotes
    /// included) that is safe to interpolate into a `<script>` block.
    ///
    /// The previous hand-rolled escaper handled `\`, `"` and `\n` only. That is
    /// not enough, and not because of an exotic edge case: the HTML parser ends a
    /// `<script>` element at the first `</script>` **regardless of JavaScript
    /// string context**, so a `$$…$$` expression containing that literal broke out
    /// and ran as page script. Assistant markdown can quote a web-search result
    /// verbatim, which makes that a full injection path into the preview.
    ///
    /// JSON encoding handles quoting and control characters; `<` is then escaped
    /// so no tag can be spelled at all, and U+2028/U+2029 because JSON leaves them
    /// raw while JavaScript treats them as line terminators.
    static func javaScriptStringLiteral(_ value: String) -> String {
        let encoded = (try? JSONEncoder().encode(value))
            .flatMap { String(data: $0, encoding: .utf8) } ?? "\"\""
        return encoded
            .replacingOccurrences(of: "<", with: "\\u003c")
            .replacingOccurrences(of: "\u{2028}", with: "\\u2028")
            .replacingOccurrences(of: "\u{2029}", with: "\\u2029")
    }
}
