// MermaidSVGView.swift
// Shows one rendered Mermaid SVG. A static picture: no mermaid.js, JavaScript off,
// and the view ignores touches, so taps, pans and pinches reach the SwiftUI / UIKit
// scroll views around it (a WKWebView would swallow them).

import MokunGUIKit
import SwiftUI
import WebKit

final class MermaidSVGWebView: WKWebView, WKNavigationDelegate {
    private var loadedKey: String?

    /// Nil until a diagram has been drawn: the network rule list is compiled by the first render.
    @MainActor
    static func make(frame: CGRect = .zero) -> MermaidSVGWebView? {
        guard let rules = MermaidNetworkRule.compiled else { return nil }
        let configuration = WKWebViewConfiguration()
        configuration.defaultWebpagePreferences.allowsContentJavaScript = false
        configuration.userContentController.add(rules)
        return MermaidSVGWebView(frame: frame, configuration: configuration)
    }

    override init(frame: CGRect, configuration: WKWebViewConfiguration) {
        super.init(frame: frame, configuration: configuration)
        navigationDelegate = self
        isUserInteractionEnabled = false
        isOpaque = false
        backgroundColor = .clear
        scrollView.isScrollEnabled = false
        scrollView.bounces = false
        scrollView.contentInsetAdjustmentBehavior = .never
        scrollView.backgroundColor = .clear
        isAccessibilityElement = false
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not supported")
    }

    /// Loads the SVG once per (SVG, background).
    func load(_ svg: String, background: String) {
        let key = svg + background
        guard loadedKey != key else { return }
        loadedKey = key
        loadHTMLString(MermaidPage.display(svg: svg, background: background), baseURL: nil)
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void
    ) {
        decisionHandler(MermaidNavigation.policy(for: navigationAction))
    }
}

struct MermaidSVGView: UIViewRepresentable {
    let svg: String
    /// Painted by the page itself, so the drawing never depends on web view transparency.
    let background: String

    func makeUIView(context: Context) -> UIView {
        let container = UIView()
        container.clipsToBounds = true
        container.isUserInteractionEnabled = false
        guard let webView = MermaidSVGWebView.make() else { return container }
        webView.translatesAutoresizingMaskIntoConstraints = false
        container.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: container.trailingAnchor),
            webView.topAnchor.constraint(equalTo: container.topAnchor),
            webView.bottomAnchor.constraint(equalTo: container.bottomAnchor)
        ])
        webView.load(svg, background: background)
        return container
    }

    func updateUIView(_ container: UIView, context: Context) {
        (container.subviews.first as? MermaidSVGWebView)?.load(svg, background: background)
    }
}
