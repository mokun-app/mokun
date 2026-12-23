import AppKit
import WebKit

// Mac host for the whiteboard editor. The editor itself is the one TypeScript
// core every client runs (packages/runtime/src/whiteboard-editor); this file
// only carries its host channel: requests from the page (save, load, send to
// chat, export, open link) go to the canvas body, replies come back as
// `window.mokunWhiteboardHostReply(id, result)`, and disk changes are
// announced with `window.mokunWhiteboardHostNotify()`. A board of design pages
// adds more: `pageThumbnail` (request, reply `{success, url}`), `focusPage` (the tile's rect
// on the board's screen) and `hidePage` (requests, no reply) and `window.mokunWhiteboardHostPagesChanged()` when the
// pages' pictures went stale.
//
// Reloads (⌘R, WebKit's own menu item, a crashed web content process) never
// reload the base URL — they ask the canvas for a freshly rendered page.

let whiteboardHostChannel = "mokunWhiteboardHost"

/// WKWebView for the board: the page owns its context menu; in text fields
/// WebKit's edit menu stays, minus anything that would navigate the page.
final class WhiteboardWebView: WKWebView {
    override func willOpenMenu(_ menu: NSMenu, with event: NSEvent) {
        super.willOpenMenu(menu, with: event)
        menu.items.removeAll { WhiteboardHostPolicy.isNavigationItem($0.identifier?.rawValue) }
        while menu.items.first?.isSeparatorItem == true { menu.removeItem(at: 0) }
        while menu.items.last?.isSeparatorItem == true { menu.removeItem(at: menu.items.count - 1) }
    }
}

/// One request from the board page.
struct WhiteboardHostRequest {
    let id: String
    let type: String
    let payload: [String: Any]

    init?(body: Any) {
        guard let text = body as? String,
              let data = text.data(using: .utf8),
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let type = object["type"] as? String else { return nil }
        self.id = object["id"] as? String ?? ""
        self.type = type
        self.payload = object
    }
}

enum WhiteboardHostPolicy {
    /// Requests that act outside the board (a chat message, a browser) need a
    /// real click in the page, not a script call.
    static func needsUserGesture(_ type: String) -> Bool {
        type == "sendToChat" || type == "openExternal"
    }

    /// WebKit items that navigate the page — never offered on the board.
    static func isNavigationItem(_ identifier: String?) -> Bool {
        guard let identifier else { return false }
        return ["WKMenuItemIdentifierReload", "GoBack", "GoForward", "OpenLink", "OpenFrame", "OpenImage", "DownloadLinked"]
            .contains { identifier.contains($0) }
    }

    /// A reload of the board asks for a fresh page instead of the base URL.
    static func interceptsReload(navigationType: WKNavigationType, hasBoard: Bool) -> Bool {
        hasBoard && navigationType == .reload
    }

    /// `window.mokunWhiteboardHostReply(id, result)` — JSON-encoded arguments.
    static func replyScript(id: String, result: [String: Any]) -> String? {
        guard JSONSerialization.isValidJSONObject(result),
              let data = try? JSONSerialization.data(withJSONObject: result),
              let json = String(data: data, encoding: .utf8),
              let idData = try? JSONEncoder().encode(id),
              let idJSON = String(data: idData, encoding: .utf8) else { return nil }
        return "window.mokunWhiteboardHostReply && mokunWhiteboardHostReply(\(idJSON), \(json))"
    }

    static let notifyScript = "window.mokunWhiteboardHostNotify && mokunWhiteboardHostNotify()"

    /// Run before the board goes away: commits an open text field and saves what the autosave still
    /// holds. An async function body, so it resolves once the save is done.
    static let flushScript = "await window.mokunWhiteboardHostFlush?.()"

    /// The design pages the board shows were written: the editor fetches their pictures again.
    /// The editor takes the keyboard back when the page that covered the board has gone.
    static let focusScript = "window.mokunWhiteboardHostFocus && mokunWhiteboardHostFocus()"

    /// The `rect` of a `focusPage` request: the tile on the board's screen; nil when it is not a rect.
    static func tileRect(_ raw: Any?) -> CGRect? {
        guard let rect = raw as? [String: Any],
              let x = (rect["x"] as? NSNumber)?.doubleValue, let y = (rect["y"] as? NSNumber)?.doubleValue,
              let width = (rect["width"] as? NSNumber)?.doubleValue, let height = (rect["height"] as? NSNumber)?.doubleValue,
              width > 0, height > 0 else { return nil }
        return CGRect(x: x, y: y, width: width, height: height)
    }

    static let pagesChangedScript = "window.mokunWhiteboardHostPagesChanged && mokunWhiteboardHostPagesChanged()"

    /// A `pageThumbnail` reply: the picture as a URL the board may paint, or none.
    static func pictureReply(url: String?) -> [String: Any] {
        url.map { ["success": true, "url": $0] } ?? ["success": false]
    }

    /// The words the editor takes from the app (its own are English), set before the page script runs.
    static func labelsScript(hidePage: String) -> String {
        guard let data = try? JSONEncoder().encode(hidePage), let json = String(data: data, encoding: .utf8) else {
            return ""
        }
        return "window.mokunWhiteboardLabels = { hidePage: \(json) };"
    }

    /// Accent for the editor chrome, set before the page script runs.
    static func themeScript(accent: String) -> String {
        let safe = accent.range(of: #"^#[0-9a-fA-F]{6}$"#, options: .regularExpression) != nil ? accent : "#c27a36"
        return "window.mokunWhiteboardTheme = { accent: \"\(safe)\" };"
    }
}

/// The host side of a board that holds design pages (`page` elements): what
/// the editor asks for beyond the file itself. A board without it (the chat
/// Canvas) shows page elements with their title strip only.
@MainActor
protocol WhiteboardPageHost: AnyObject {
    /// The page's picture as a `data:` URL; nil when it cannot be drawn.
    func pageThumbnail(page: String, device: String?) async -> String?
    /// The user went into a page element (double-click); `rect` is its tile in the board's own coordinates.
    func focusPage(page: String, device: String?, rect: CGRect)
    /// The user keeps a page element's page off the board ("Hide from board").
    func hidePage(page: String)
}

/// Whiteboard half of the preview coordinator.
@MainActor
final class WhiteboardHostSession {
    weak var webView: WKWebView?
    var html: String?
    var baseURL: URL?
    var reloadToken = 0
    var notifyToken = 0
    var pagesToken = 0
    var focusToken = 0

    func loadBoard() {
        guard let webView, let html else { return }
        webView.loadHTMLString(html, baseURL: baseURL)
    }

    func reply(_ id: String, _ result: [String: Any]) {
        guard !id.isEmpty, let script = WhiteboardHostPolicy.replyScript(id: id, result: result) else { return }
        webView?.evaluateJavaScript(script)
    }

    /// The saved board changed on disk: the editor pulls and merges.
    func notify(token: Int) {
        guard token != notifyToken else { return }
        notifyToken = token
        webView?.evaluateJavaScript(WhiteboardHostPolicy.notifyScript)
    }

    /// The pages' pictures are stale: the editor fetches them again.
    func notifyPages(token: Int) {
        guard token != pagesToken else { return }
        pagesToken = token
        webView?.evaluateJavaScript(WhiteboardHostPolicy.pagesChangedScript)
    }

    /// A page that covered the board has gone: the web view and the editor take the keys back.
    func focus(token: Int) {
        guard token != focusToken else { return }
        focusToken = token
        guard let webView else { return }
        webView.window?.makeFirstResponder(webView)
        webView.evaluateJavaScript(WhiteboardHostPolicy.focusScript)
    }
}
