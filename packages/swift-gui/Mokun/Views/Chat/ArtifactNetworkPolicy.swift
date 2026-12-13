// Chat/ArtifactNetworkPolicy.swift
// Network containment for model-authored HTML / SVG / markdown in WKWebView.
//
// A rendered artifact is model output, and model output can carry a prompt
// injection from any page or file the model read. Containment: the page may
// not load remote images/media or talk to the network (fetch / XHR /
// WebSocket / beacon / child frames) — only library scripts, styles and fonts
// from `libraryHosts` load, plus local files and localhost / 127.0.0.1.
// Enforced by one compiled `WKContentRuleList`, installed on the web view's
// user-content controller BEFORE its first load (`ArtifactNetworkGate`).
// Navigation (link clicks, script `location` changes, `window.open`) is the
// other exfil channel — one decision for every surface in
// `ArtifactNavigationPolicy.swift`.
//
// Surfaces: `DesignPreviewWebView` (every HTML page: the Design preview and,
// through `ArtifactPageView`, the chat Canvas, inspector, windows and
// Present — loaded over the runtime route, which adds the same policy as its
// CSP), `WhiteboardHostView` (the board editor's `WhiteboardWebView`),
// `MarkdownWebView` (math / mermaid / HTML blocks, incl. auto-height) and
// `MarkdownPreviewWindow`. Not gated: `PDFRenderer` (ChatExporter) — it
// renders Mokun's own template with every message HTML-escaped, so no
// model-authored element can issue a request.
//
// The host list is shared with the runtime `/api/artifacts` header and the
// Tauri preview CSP through `contracts/artifact-network-policy.json`
// (pinned by ArtifactNetworkPolicyTests).

import Foundation
import WebKit

enum ArtifactNetworkPolicy {
    /// Mirrors `libraryHosts` in `contracts/artifact-network-policy.json`.
    static let libraryHosts: [String] = [
        "cdn.jsdelivr.net",
        "cdnjs.cloudflare.com",
        "unpkg.com",
        "esm.sh",
        "fonts.googleapis.com",
        "fonts.gstatic.com",
    ]

    static let ruleListIdentifier = "mokun-artifact-network-policy"

    /// Subresource classes blocked for every remote host.
    static let blockedResourceTypes = [
        "image", "media", "font", "script", "style-sheet", "raw",
        "fetch", "websocket", "ping", "other",
    ]

    /// What a library host may serve — matches the contract CSP
    /// (`script-src` / `style-src` / `font-src`; `img-src` / `connect-src` stay closed).
    static let libraryResourceTypes = ["script", "style-sheet", "font"]

    static let loopbackHosts = ["localhost", "127.0.0.1"]

    struct Rule: Codable, Equatable {
        struct Trigger: Codable, Equatable {
            var urlFilter: String
            var resourceType: [String]?
            var loadContext: [String]?

            enum CodingKeys: String, CodingKey {
                case urlFilter = "url-filter"
                case resourceType = "resource-type"
                case loadContext = "load-context"
            }
        }

        struct Action: Codable, Equatable {
            var type: String
        }

        var trigger: Trigger
        var action: Action
    }

    /// Ordered rules: block first, then `ignore-previous-rules` exemptions.
    /// Content-rule regexes have no alternation, so each host/scheme is its
    /// own rule. The optional port is digits only so userinfo tricks
    /// (`https://cdn.jsdelivr.net:x@evil.example/`) never match an exemption.
    static func rules(libraryHosts: [String] = libraryHosts) -> [Rule] {
        var rules: [Rule] = [
            Rule(
                trigger: .init(urlFilter: "^https?://", resourceType: blockedResourceTypes),
                action: .init(type: "block")
            ),
            Rule(
                trigger: .init(urlFilter: "^wss?://", resourceType: blockedResourceTypes),
                action: .init(type: "block")
            ),
            // Remote child frames are a request channel too (CSP `frame-src 'none'`).
            Rule(
                trigger: .init(urlFilter: "^https?://", resourceType: ["document"], loadContext: ["child-frame"]),
                action: .init(type: "block")
            ),
        ]
        for host in libraryHosts {
            rules.append(Rule(
                trigger: .init(
                    urlFilter: "^https://\(escapeRegex(host))(:[0-9]+)?/",
                    resourceType: libraryResourceTypes
                ),
                action: .init(type: "ignore-previous-rules")
            ))
        }
        for host in loopbackHosts {
            for scheme in ["https?", "wss?"] {
                rules.append(Rule(
                    trigger: .init(urlFilter: "^\(scheme)://\(escapeRegex(host))(:[0-9]+)?/"),
                    action: .init(type: "ignore-previous-rules")
                ))
            }
        }
        return rules
    }

    /// The encoded rule list handed to `WKContentRuleListStore`.
    static func ruleListJSON(libraryHosts: [String] = libraryHosts) -> String {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
        guard let data = try? encoder.encode(rules(libraryHosts: libraryHosts)),
              let json = String(data: data, encoding: .utf8) else {
            return "[]"
        }
        return json
    }

    static func escapeRegex(_ literal: String) -> String {
        var out = ""
        for character in literal {
            if "\\^$.|?*+()[]{}".contains(character) { out.append("\\") }
            out.append(character)
        }
        return out
    }
}

/// Compiles the rule list once per process and hands it to every waiter. A
/// failed compile is not latched: the next `resolve` retries, and the loads
/// waiting on the failed attempt stay blocked (fail closed).
@MainActor
final class ArtifactNetworkRuleList {
    static let shared = ArtifactNetworkRuleList()

    private(set) var compiled: WKContentRuleList?
    private var isCompiling = false
    private var waiters: [(WKContentRuleList?) -> Void] = []

    /// Fire-and-forget compile at launch so the first preview never waits.
    func warmUp() {
        resolve { _ in }
    }

    func resolve(_ completion: @escaping (WKContentRuleList?) -> Void) {
        if let compiled { return completion(compiled) }
        waiters.append(completion)
        guard !isCompiling else { return }
        isCompiling = true
        Task { @MainActor in
            let list = await Self.compile(store: WKContentRuleListStore.default())
            self.isCompiling = false
            self.compiled = list
            let pending = self.waiters
            self.waiters.removeAll()
            for waiter in pending { waiter(list) }
        }
    }

    static func compile(store: WKContentRuleListStore?) async -> WKContentRuleList? {
        guard let store else { return nil }
        do {
            return try await store.compileContentRuleList(
                forIdentifier: ArtifactNetworkPolicy.ruleListIdentifier,
                encodedContentRuleList: ArtifactNetworkPolicy.ruleListJSON()
            )
        } catch {
            NSLog("[artifact-network-policy] rule list failed to compile: %@", error.localizedDescription)
            return nil
        }
    }
}

/// Per-web-view gate: no load runs until the rule list is on the view's
/// user-content controller. Fails closed — if the list cannot compile the
/// page is not loaded.
@MainActor
final class ArtifactNetworkGate {
    private(set) var isInstalled = false
    private var pendingLoad: (() -> Void)?

    /// Installs synchronously when the list is already compiled. Call before
    /// the `WKWebView` is created from `configuration`.
    func prepare(_ configuration: WKWebViewConfiguration) {
        guard !isInstalled, let list = ArtifactNetworkRuleList.shared.compiled else { return }
        configuration.userContentController.add(list)
        isInstalled = true
    }

    /// Runs `load` now when protected, otherwise once the list is installed.
    /// Loads requested while compiling coalesce to the latest one.
    func load(in webView: WKWebView, _ load: @escaping () -> Void) {
        if isInstalled { return load() }
        let alreadyWaiting = pendingLoad != nil
        pendingLoad = load
        guard !alreadyWaiting else { return }
        // Strong `self`: a window-scoped gate has no other owner until this lands.
        ArtifactNetworkRuleList.shared.resolve { [weak webView] list in
            let pending = self.pendingLoad
            self.pendingLoad = nil
            guard let webView else { return }
            guard let list else {
                webView.loadHTMLString(Self.blockedNotice, baseURL: nil)
                return
            }
            webView.configuration.userContentController.add(list)
            self.isInstalled = true
            pending?()
        }
    }

    private static let blockedNotice = """
    <!doctype html><meta charset="utf-8"><body style="font:13px -apple-system;color:#8d806e;padding:16px">\
    Preview unavailable: the artifact network policy could not be loaded.</body>
    """
}
