// MermaidNetworkRule.swift
// The content-rule lists every web view that shows model-authored text loads behind.

import WebKit

/// Every web view that touches model-authored diagram or math text loads behind a list: no
/// request leaves the page, whatever the SVG or a label asks for. Fails closed — without
/// the compiled list neither the engine nor a display view loads anything.
@MainActor
enum MermaidNetworkRule {
    private(set) static var compiled: WKContentRuleList?

    /// Content-rule regexes have no alternation, so each scheme is its own rule.
    private static let blockAll = #"{"trigger":{"url-filter":"^https?://"},"action":{"type":"block"}},{"trigger":{"url-filter":"^wss?://"},"action":{"type":"block"}},{"trigger":{"url-filter":"^ftp://"},"action":{"type":"block"}}"#
    private static let rules = "[" + blockAll + "]"

    static func resolve() async -> WKContentRuleList? {
        if let compiled { return compiled }
        compiled = try? await WKContentRuleListStore.default().compileContentRuleList(
            forIdentifier: "mokun.mermaid.no-network",
            encodedContentRuleList: rules
        )
        return compiled
    }
}
