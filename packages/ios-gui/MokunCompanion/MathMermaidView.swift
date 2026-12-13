import SwiftUI
import WebKit

/// Renders a self-contained HTML snippet (math) in a transparent, self-sizing
/// WKWebView. KaTeX ships inside the app (`MathAssetSchemeHandler` serves it from the bundle) and the
/// page loads behind the no-network rule list (`MermaidNetworkRule.resolve`). Without the rule list or
/// the bundled library the page shows the raw source. Mermaid diagrams have their own bundled
/// engine (`MermaidRenderer`).
struct WebRenderView: UIViewRepresentable {
    let html: String
    /// Shown instead of `html` when the network rule could not be compiled.
    let fallbackHTML: String
    @Binding var height: CGFloat

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.userContentController.add(context.coordinator, name: "height")
        config.setURLSchemeHandler(MathAssetSchemeHandler(), forURLScheme: MathAssetSchemeHandler.scheme)
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = context.coordinator
        web.scrollView.isScrollEnabled = false
        web.scrollView.bounces = false
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.backgroundColor = .clear
        context.coordinator.load(html: html, fallback: fallbackHTML, into: web)
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {
        context.coordinator.load(html: html, fallback: fallbackHTML, into: web)
    }

    func makeCoordinator() -> Coordinator { Coordinator(height: $height) }

    @MainActor
    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
        @Binding var height: CGFloat
        private var lastHTML: String?
        private var lastFallback = ""
        private var rulesAttached = false

        init(height: Binding<CGFloat>) { _height = height }

        /// The rule list goes on before the first load; a page never starts without it.
        func load(html: String, fallback: String, into web: WKWebView) {
            guard lastHTML != html else { return }
            lastHTML = html
            lastFallback = fallback
            Task { @MainActor in
                if !rulesAttached {
                    if let rules = await MermaidNetworkRule.resolve() {
                        web.configuration.userContentController.add(rules)
                        rulesAttached = true
                    }
                }
                guard lastHTML == html else { return }
                let usable = rulesAttached && MathAssets.isBundled
                web.loadHTMLString(usable ? html : fallback, baseURL: usable ? MathAssetSchemeHandler.baseURL : nil)
            }
        }

        func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let h = message.body as? Double, h > 0 else { return }
            height = CGFloat(h)
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void
        ) {
            let url = navigationAction.request.url
            let ownLoad = navigationAction.navigationType == .other && url == MathAssetSchemeHandler.baseURL
            decisionHandler(ownLoad ? .allow : MermaidNavigation.policy(for: navigationAction))
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            guard let html = lastHTML else { return }
            lastHTML = nil
            load(html: html, fallback: lastFallback, into: webView)
        }
    }
}

/// A block that renders math, sizing itself to the reported height.
struct WebRenderBlock: View {
    let latex: String
    @State private var height: CGFloat = 44

    var body: some View {
        WebRenderView(html: MathMermaidHTML.math(latex), fallbackHTML: MathMermaidHTML.source(latex), height: $height)
            .frame(height: height)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

enum MathMermaidHTML {
    private static var head: String {
        let light = CompanionTheme.hex(of: CompanionTheme.ink, dark: false)
        let dark = CompanionTheme.hex(of: CompanionTheme.ink, dark: true)
        return """
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <style>
      html,body{margin:0;padding:0;background:transparent;
        -webkit-text-size-adjust:100%;}
      body{padding:2px 0;color:\(light);font:16px -apple-system,BlinkMacSystemFont,sans-serif;}
      @media (prefers-color-scheme: dark){ body{color:\(dark);} }
      .src{white-space:pre-wrap;font:13px ui-monospace,Menlo,monospace;opacity:.75;}
      svg{max-width:100%;height:auto;}
      .katex-display{margin:0;overflow-x:auto;overflow-y:hidden;}
    </style>
    """
    }

    private static let reportHeight = """
    function report(){
      var h = document.body.scrollHeight;
      window.webkit.messageHandlers.height.postMessage(h);
    }
    """

    /// A JSON string literal that is safe inside an inline `<script>`: model text reaches the page
    /// as data, never as script text (`${…}` and quotes stay inert, `</script>` cannot close the tag).
    static func scriptLiteral(_ text: String) -> String {
        let data = (try? JSONEncoder().encode(text)) ?? Data("\"\"".utf8)
        return String(decoding: data, as: UTF8.self)
            .replacingOccurrences(of: "<", with: "\\u003c")
            .replacingOccurrences(of: "\u{2028}", with: "\\u2028")
            .replacingOccurrences(of: "\u{2029}", with: "\\u2029")
    }

    /// The raw source on a muted page, for when KaTeX cannot be reached. No script runs.
    static func source(_ latex: String) -> String {
        let escaped = latex.replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")
        return """
        <!doctype html><html><head>\(head)</head><body><div class="src">\(escaped)</div>
        <script>window.webkit.messageHandlers.height.postMessage(document.body.scrollHeight);</script></body></html>
        """
    }

    static func math(_ latex: String) -> String {
        """
        <!doctype html><html><head>\(head)
        <link rel="stylesheet" href="katex.min.css">
        <script defer src="katex.min.js"></script>
        </head><body><div id="m"></div>
        <script>
        \(reportHeight)
        var source = \(scriptLiteral(latex));
        window.addEventListener('load', function(){
          try {
            katex.render(source, document.getElementById('m'),
              {displayMode:true, throwOnError:false});
          } catch(e){
            var box = document.createElement('div');
            box.className = 'src';
            box.textContent = source;
            document.getElementById('m').appendChild(box);
          }
          setTimeout(report, 60); setTimeout(report, 400);
        });
        </script></body></html>
        """
    }
}

// MARK: - Bundled library

/// KaTeX as staged by `scripts/bundle-web-preview-assets.sh` into the gitignored `WebAssets/` folder
/// (script, stylesheet and woff2 fonts, flat at the root of the bundle).
enum MathAssets {
    static var isBundled: Bool { Bundle.main.url(forResource: "katex.min", withExtension: "js") != nil }
}

/// Serves the bundled KaTeX files to the math page under its own scheme, so the stylesheet's relative
/// font urls resolve without the web view reading from the file system. Nothing outside the bundle root.
final class MathAssetSchemeHandler: NSObject, WKURLSchemeHandler {
    static let scheme = "mokun-math"
    static let baseURL = URL(string: "\(scheme)://katex/")

    private static let mimeTypes = [
        "js": "text/javascript", "css": "text/css", "woff2": "font/woff2",
    ]

    func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
        let name = task.request.url?.lastPathComponent ?? ""
        let ext = (name as NSString).pathExtension
        guard let mime = Self.mimeTypes[ext],
              let file = Bundle.main.url(forResource: (name as NSString).deletingPathExtension, withExtension: ext),
              let data = try? Data(contentsOf: file),
              let url = task.request.url
        else {
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        let headers = ["Content-Type": mime, "Content-Length": String(data.count)]
        if let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers) {
            task.didReceive(response)
        }
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) {}
}
