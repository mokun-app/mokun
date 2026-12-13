import Foundation

/// The two web pages every client uses for Mermaid, so Mac and Companion draw with one
/// script and one sizing rule. Clients own the web views; this owns the page text.
public enum MermaidPage {
    /// The hidden engine page. `libraryPath` is a script URL relative to the page's base URL;
    /// a client that injects the library itself passes nil and gets an empty page.
    public static func engine(libraryPath: String? = nil) -> String {
        let script = libraryPath.map { "<script src=\"\(attributeEscaped($0))\"></script>" } ?? ""
        return "<!doctype html><html><head><meta charset=\"utf-8\">\(script)</head><body></body></html>"
    }

    /// Body of a `callAsyncJavaScript` call with arguments `source` (diagram text) and
    /// `variables` (`MermaidTheme.json`); returns `{ ok, svg }` or `{ ok: false, error }`.
    /// Labels are SVG text, not HTML in `foreignObject`, so an exported file reads in any SVG viewer.
    /// Mermaid 12 defaults to the ELK layout and the `neo` look; `MermaidTheme` is built for the classic one.
    public static let renderScript = """
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'base',
      themeVariables: JSON.parse(variables),
      suppressErrorRendering: true,
      htmlLabels: false,
      flowchart: { htmlLabels: false },
      look: 'classic',
      layout: 'dagre'
    });
    window.__mokunRenderCount = (window.__mokunRenderCount || 0) + 1;
    const id = 'cdq' + window.__mokunRenderCount;
    try {
      const out = await mermaid.render(id, source);
      return { ok: true, svg: out.svg };
    } catch (error) {
      return { ok: false, error: String((error && error.message) || error) };
    } finally {
      document.querySelectorAll('#' + id + ', #d' + id).forEach((node) => node.remove());
    }
    """

    /// A static page that shows `svg` filling the web view whatever its frame: sizing is the
    /// owner's frame, so a zoom changes layout size and WebKit redraws the vectors at that size.
    /// The viewport meta tag keeps touch WebKit from laying out at its 980 px virtual width.
    /// `background` paints the page itself (a CSS color; anything else is dropped).
    public static func display(svg: String, background: String? = nil) -> String {
        let fill = background.flatMap(cssColor).map { "background: \($0);" } ?? ""
        return """
        <!doctype html><html><head><meta charset="utf-8">\
        <meta name="viewport" content="width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1">\
        <style>\
        html, body { margin: 0; padding: 0; overflow: hidden; \(fill) }\
        svg { position: fixed; left: 0; top: 0; display: block; \
        width: 100% !important; height: 100% !important; max-width: none !important; }\
        </style></head><body>\(svg)</body></html>
        """
    }

    /// A CSS color token (`#rrggbb`, `rgb(...)`, a keyword) or nil: only characters such a
    /// value needs survive, so a background can never close the rule or the style element.
    static func cssColor(_ raw: String) -> String? {
        let allowed = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "#(),.% "))
        let trimmed = raw.trimmingCharacters(in: .whitespaces)
        guard !trimmed.isEmpty, trimmed.unicodeScalars.allSatisfy(allowed.contains) else { return nil }
        return trimmed
    }

    private static func attributeEscaped(_ value: String) -> String {
        value.replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "\"", with: "&quot;")
            .replacingOccurrences(of: "<", with: "&lt;")
    }
}
