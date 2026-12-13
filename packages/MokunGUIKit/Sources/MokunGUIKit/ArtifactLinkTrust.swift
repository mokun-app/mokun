import Foundation
import ObjectiveC
import WebKit

/// Which link activations a person really made, shared by every web view that
/// shows model-authored pages (Mac artifact viewers and the Companion).
///
/// WebKit reports a script's `link.click()` as `.linkActivated` exactly like a
/// real click, so the navigation type alone cannot tell them apart. A script
/// in a dedicated content world — whose globals the page cannot reach —
/// listens for CLICK events whose `isTrusted` flag is set (the browser sets it
/// only for input the user produced) and tells the host which address the
/// clicked link had. The host opens a link outside the page only when the
/// navigation names exactly such an address, once, right after the click.
///
/// A page that asks the host to open an address itself (an MCP app's
/// `ui/open-link`, a message instead of a navigation) is held to the same
/// rule through `ArtifactUserActivation`: the request is honored only right
/// after a trusted pointer or key event, once; any other request is shown to
/// the person, with the full address, before it opens.
public enum ArtifactLinkRule {
    public static let externalSchemes: Set<String> = ["http", "https", "mailto"]

    /// The address a navigation may open outside the page: a web or mail link
    /// the user activated. Nothing a page script navigates to leaves the page.
    public static func externalTarget(_ url: URL?, navigationType: WKNavigationType, trusted: Bool) -> URL? {
        guard trusted, navigationType == .linkActivated, let url,
              let scheme = url.scheme?.lowercased(), externalSchemes.contains(scheme) else { return nil }
        return url
    }
}

/// The addresses of links the user clicked a moment ago (pure; the clock is a parameter).
public struct ArtifactLinkClicks: Sendable {
    /// A navigation follows its click within milliseconds; anything older is not it.
    public static let lifetime: TimeInterval = 2
    /// Clicks remembered at once; a burst of more is not one user's clicks.
    /// @provenance cap
    private static let capacity = 4

    private var entries: [(href: String, at: TimeInterval)] = []

    public init() {}

    public mutating func record(_ href: String, at now: TimeInterval) {
        entries.removeAll { now - $0.at > Self.lifetime }
        entries.append((href, now))
        if entries.count > Self.capacity { entries.removeFirst(entries.count - Self.capacity) }
    }

    /// True once per recorded click whose address is `url`.
    public mutating func consume(_ url: URL, at now: TimeInterval) -> Bool {
        entries.removeAll { now - $0.at > Self.lifetime }
        guard let index = entries.firstIndex(where: { $0.href == url.absoluteString }) else { return false }
        entries.remove(at: index)
        return true
    }

    public var count: Int { entries.count }
}

/// How a page-requested open of an address is handled.
public enum ArtifactPageOpen: Equatable, Sendable {
    /// Right after the person's own input: opens.
    case open(URL)
    /// No input to point to: the person is asked first, seeing the whole address.
    case confirm(URL)
}

extension ArtifactLinkRule {
    /// `activated`: a trusted activation was consumed for this request.
    public static func pageRequestedOpen(_ url: URL, activated: Bool) -> ArtifactPageOpen {
        activated ? .open(url) : .confirm(url)
    }
}

/// When the person last used the page with a pointer or the keyboard (pure; the clock is a parameter).
public struct ArtifactUserActivation: Sendable {
    /// A request that follows an input comes within milliseconds; later ones are not tied to it.
    public static let lifetime: TimeInterval = ArtifactLinkClicks.lifetime

    private var last: TimeInterval?

    public init() {}

    public mutating func record(at now: TimeInterval) {
        last = now
    }

    /// True once per recorded activation: one gesture authorizes one request.
    public mutating func consume(at now: TimeInterval) -> Bool {
        defer { last = nil }
        guard let last else { return false }
        return now - last <= Self.lifetime
    }
}

public enum ArtifactLinkTrust {
    public static let messageName = "mokunArtifactLinkClick"
    public static let activationMessageName = "mokunArtifactActivation"
    static let worldName = "mokun.artifact-link-clicks"

    /// Runs in `world` at document start, in every frame.
    static let scriptSource = """
    (() => {
      const hrefOf = (node) => {
        const raw = node.href;
        if (typeof raw === 'string') return raw;
        try { return raw && raw.baseVal ? new URL(raw.baseVal, document.baseURI).href : ''; } catch (_) { return ''; }
      };
      const report = (event) => {
        if (!event.isTrusted) return;
        for (const node of event.composedPath()) {
          if (node instanceof Element && /^(a|area)$/i.test(node.localName)) {
            const href = hrefOf(node);
            if (href) window.webkit.messageHandlers.\(messageName).postMessage(href);
            return;
          }
        }
      };
      window.addEventListener('click', report, true);
      window.addEventListener('auxclick', report, true);
      const activate = (event) => {
        if (!event.isTrusted || event.key === 'Escape') return;
        window.webkit.messageHandlers.\(activationMessageName).postMessage(event.type);
      };
      for (const type of ['pointerdown', 'click', 'keydown']) window.addEventListener(type, activate, true);
    })();
    """

    /// Installs the click reporter on `configuration`. Call before the web
    /// view is created; a surface that skips it can never open a link outside the page.
    @MainActor
    public static func install(in configuration: WKWebViewConfiguration) {
        let controller = configuration.userContentController
        guard handler(of: controller) == nil else { return }
        let world = WKContentWorld.world(name: worldName)
        let handler = ClickHandler()
        controller.add(handler, contentWorld: world, name: messageName)
        controller.add(handler, contentWorld: world, name: activationMessageName)
        controller.addUserScript(WKUserScript(
            source: scriptSource, injectionTime: .atDocumentStart, forMainFrameOnly: false, in: world
        ))
        objc_setAssociatedObject(controller, &handlerKey, handler, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
    }

    /// True once when the user clicked a link with this address in `webView`.
    @MainActor
    public static func consume(_ url: URL, in webView: WKWebView?) -> Bool {
        guard let controller = webView?.configuration.userContentController,
              let handler = handler(of: controller) else { return false }
        return handler.clicks.consume(url, at: ProcessInfo.processInfo.systemUptime)
    }

    /// True once when the person used the page (pointer or key, trusted) a moment ago,
    /// in any of its frames — what a page-requested open must point to.
    @MainActor
    public static func consumeActivation(in webView: WKWebView?) -> Bool {
        guard let controller = webView?.configuration.userContentController,
              let handler = handler(of: controller) else { return false }
        return handler.activation.consume(at: ProcessInfo.processInfo.systemUptime)
    }

    @MainActor
    static func handler(of controller: WKUserContentController) -> ClickHandler? {
        objc_getAssociatedObject(controller, &handlerKey) as? ClickHandler
    }
}

nonisolated(unsafe) private var handlerKey: UInt8 = 0

@MainActor
final class ClickHandler: NSObject, WKScriptMessageHandler {
    var clicks = ArtifactLinkClicks()
    var activation = ArtifactUserActivation()

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        receive(name: message.name, body: message.body, at: ProcessInfo.processInfo.systemUptime)
    }

    func receive(name: String, body: Any, at now: TimeInterval) {
        switch name {
        case ArtifactLinkTrust.messageName:
            guard let href = body as? String, !href.isEmpty else { return }
            clicks.record(href, at: now)
        case ArtifactLinkTrust.activationMessageName:
            activation.record(at: now)
        default:
            break
        }
    }
}

/// Navigation of a page loaded over HTTP from the runtime (the Companion's artifact view).
public enum ArtifactEmbeddedNavigation {
    public enum Decision: Equatable {
        case allow
        case openExternally(URL)
        /// A link to another file of the same artifact folder: the host loads
        /// it in the same web view with the runtime's token (a plain
        /// navigation would carry none), never hands it to the system browser.
        case loadAuthorized(URL)
        case cancel
    }

    /// The page itself (and a jump within it) loads, as does a frame the page
    /// builds from its own markup. A link to a sibling file of the artifact
    /// folder stays in the view. A link the user clicked elsewhere opens
    /// outside; every other navigation — script, form, redirect — is cancelled.
    public static func decide(
        url: URL?, navigationType: WKNavigationType, document: URL?, trusted: Bool, isMainFrame: Bool = true
    ) -> Decision {
        guard let url else { return .cancel }
        if isDocument(url, document) || isInertPage(url) { return .allow }
        if isMainFrame, navigationType == .linkActivated, isSibling(url, of: document) { return .loadAuthorized(url) }
        return ArtifactLinkRule.externalTarget(url, navigationType: navigationType, trusted: trusted)
            .map(Decision.openExternally) ?? .cancel
    }

    /// The artifact folder a document lives in: `/api/artifacts/<session>/`.
    static func folder(of document: URL?) -> (origin: String, path: String)? {
        guard let document, let scheme = document.scheme?.lowercased(), let host = document.host?.lowercased() else { return nil }
        let parts = document.path.split(separator: "/", omittingEmptySubsequences: true)
        guard parts.count >= 3, parts[0] == "api", parts[1] == "artifacts" else { return nil }
        return ("\(scheme)://\(host):\(document.port ?? 0)", "/api/artifacts/\(parts[2])/")
    }

    private static func isSibling(_ url: URL, of document: URL?) -> Bool {
        guard let folder = folder(of: document), let scheme = url.scheme?.lowercased(), let host = url.host?.lowercased(),
              folder.origin == "\(scheme)://\(host):\(url.port ?? 0)" else { return false }
        let path = url.standardized.path
        return path.hasPrefix(folder.path) && !path.contains("/../") && !path.hasSuffix("/..")
    }

    private static func isDocument(_ url: URL, _ document: URL?) -> Bool {
        guard let document else { return false }
        return withoutFragment(url) == withoutFragment(document)
    }

    private static func isInertPage(_ url: URL) -> Bool {
        let raw = url.absoluteString.lowercased()
        let page = raw.split(whereSeparator: { $0 == "#" || $0 == "?" }).first.map(String.init) ?? raw
        return page == "about:blank" || page == "about:srcdoc"
    }

    private static func withoutFragment(_ url: URL) -> String {
        guard var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return url.absoluteString }
        parts.fragment = nil
        return parts.string ?? url.absoluteString
    }
}
