// Chat/ArtifactNavigationPolicy.swift
// Navigation containment for model-authored HTML / SVG / markdown in WKWebView.
//
// `ArtifactNetworkPolicy` stops subresource requests; this stops the other
// exfil channel — navigating the page (or a new window) to a URL that carries
// data. One pure decision serves every artifact web view:
//
// - the artifact itself (file inside `allowedRoot`, the `loadHTMLString`
//   base, `about:blank` / `about:srcdoc`) loads;
// - a link the USER clicked on an http(s) / mailto address opens in the
//   default handler via `ChatLinkOpenPolicy` — never inside the web view. A
//   click counts only when the page's trusted-click reporter saw it
//   (`ArtifactLinkTrust`): WebKit reports a script's `link.click()` as a link
//   activation too;
// - every other navigation (script `location`, scripted click, form submit,
//   reload, redirect, back/forward) to anything else is cancelled, with NO
//   external open: a script must not be able to launch a browser with data in
//   the URL. localhost is not special here — only user clicks leave the page.
// - `window.open` / `target=_blank` never creates a web view; a user-clicked
//   web link opens externally.
// Every surface installs `ArtifactLinkTrust` on its configuration; one that
// does not can never open a link outside its page.

import MokunGUIKit
import Foundation
import WebKit

enum ArtifactNavigationPolicy {
    enum Decision: Equatable {
        case allow
        case openExternally(URL)
        case cancel
    }

    /// `trustedLink`: the user's click on exactly this address was seen (`ArtifactLinkTrust`).
    static func decide(url: URL?, navigationType: WKNavigationType, allowedRoot: String?, trustedLink: Bool) -> Decision {
        guard let url, let scheme = url.scheme?.lowercased() else { return .cancel }
        switch scheme {
        case "about":
            return isInertAboutPage(url) ? .allow : .cancel
        case "file":
            return isInside(url, root: allowedRoot) ? .allow : .cancel
        default:
            return external(url, navigationType, trustedLink)
        }
    }

    /// `window.open` / `target=_blank`: never a new web view.
    static func decideNewWindow(url: URL?, navigationType: WKNavigationType, trustedLink: Bool) -> Decision {
        external(url, navigationType, trustedLink)
    }

    static func isInside(_ url: URL, root: String?) -> Bool {
        guard url.isFileURL, let root, !root.isEmpty else { return false }
        let rootPath = ChatDeliverablePolicy.standardizedAbsolutePath(root)
        let path = ChatDeliverablePolicy.standardizedAbsolutePath(url.path)
        if path == rootPath { return true }
        return path.hasPrefix(rootPath.hasSuffix("/") ? rootPath : rootPath + "/")
    }

    private static func external(_ url: URL?, _ navigationType: WKNavigationType, _ trusted: Bool) -> Decision {
        ArtifactLinkRule.externalTarget(url, navigationType: navigationType, trusted: trusted).map(Decision.openExternally) ?? .cancel
    }

    private static func isInertAboutPage(_ url: URL) -> Bool {
        let raw = url.absoluteString.lowercased()
        let page = raw.split(whereSeparator: { $0 == "#" || $0 == "?" }).first.map(String.init) ?? raw
        return page == "about:blank" || page == "about:srcdoc"
    }
}

/// The one executor every artifact web view delegates to — coordinators call
/// these from `decidePolicyFor` / `createWebViewWith`; standalone windows use
/// `ArtifactNavigationGuard` directly.
@MainActor
enum ArtifactNavigationRouting {
    /// Opens a link the user clicked (tests replace it).
    static var openExternally: @MainActor (URL) -> Void = { _ = ChatLinkOpenPolicy.open($0) }

    static func policy(for action: WKNavigationAction, allowedRoot: String?) -> WKNavigationActionPolicy {
        apply(ArtifactNavigationPolicy.decide(
            url: action.request.url,
            navigationType: action.navigationType,
            allowedRoot: allowedRoot,
            trustedLink: userClicked(action)
        ))
    }

    /// Always returns nil (no child web view); may open a user-clicked link externally.
    static func newWindow(for action: WKNavigationAction) -> WKWebView? {
        _ = apply(ArtifactNavigationPolicy.decideNewWindow(
            url: action.request.url,
            navigationType: action.navigationType,
            trustedLink: userClicked(action)
        ))
        return nil
    }

    /// The user's click on this very address, seen by the page's trusted-click reporter.
    private static func userClicked(_ action: WKNavigationAction) -> Bool {
        guard action.navigationType == .linkActivated, let url = action.request.url else { return false }
        return ArtifactLinkTrust.consume(url, in: action.sourceFrame.webView)
    }

    private static func apply(_ decision: ArtifactNavigationPolicy.Decision) -> WKNavigationActionPolicy {
        switch decision {
        case .allow:
            return .allow
        case .openExternally(let url):
            openExternally(url)
            return .cancel
        case .cancel:
            return .cancel
        }
    }
}

/// Navigation + UI delegate for standalone artifact windows, which have no
/// SwiftUI coordinator. WebKit holds delegates weakly, so the web view owns it.
@MainActor
final class ArtifactNavigationGuard: NSObject, WKNavigationDelegate, WKUIDelegate {
    let allowedRoot: String?

    init(allowedRoot: String?) {
        self.allowedRoot = allowedRoot
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void
    ) {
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

/// A standalone artifact web view that owns its `ArtifactNavigationGuard`.
final class GuardedArtifactWebView: WKWebView {
    private let navigationGuard: ArtifactNavigationGuard

    init(frame: CGRect, configuration: WKWebViewConfiguration, allowedRoot: String?) {
        navigationGuard = ArtifactNavigationGuard(allowedRoot: allowedRoot)
        super.init(frame: frame, configuration: configuration)
        navigationDelegate = navigationGuard
        uiDelegate = navigationGuard
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not supported")
    }
}
