// Chat/MermaidSVGView.swift
// Shows one rendered Mermaid SVG. A static picture: no mermaid.js, JavaScript off,
// and the view is transparent to the pointer, so wheel, drag and click events reach
// the SwiftUI / AppKit scroll views around it (a WKWebView would swallow them).

import AppKit
import MokunGUIKit
import SwiftUI
import WebKit

final class MermaidSVGWebView: WKWebView {
    private let navigationGuard = ArtifactNavigationGuard(allowedRoot: nil)

    override init(frame: CGRect, configuration: WKWebViewConfiguration) {
        super.init(frame: frame, configuration: configuration)
        navigationDelegate = navigationGuard
        uiDelegate = navigationGuard
        underPageBackgroundColor = .clear
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not supported")
    }

    override func hitTest(_ point: NSPoint) -> NSView? { nil }

    override var acceptsFirstResponder: Bool { false }
}

/// Loads the SVG behind the artifact network rule list (fail closed), once per SVG.
@MainActor
final class MermaidSVGLoader {
    private let gate = ArtifactNetworkGate()
    private var loadedKey: String?

    func makeWebView(frame: CGRect = .zero) -> MermaidSVGWebView {
        let configuration = WKWebViewConfiguration()
        ArtifactLinkTrust.install(in: configuration)
        configuration.defaultWebpagePreferences.allowsContentJavaScript = false
        gate.prepare(configuration)
        return MermaidSVGWebView(frame: frame, configuration: configuration)
    }

    func load(_ svg: String, background: String? = nil, into webView: MermaidSVGWebView) {
        let key = svg + (background ?? "")
        guard loadedKey != key else { return }
        loadedKey = key
        gate.load(in: webView) { [weak webView] in
            webView?.loadHTMLString(MermaidPage.display(svg: svg, background: background), baseURL: nil)
        }
    }
}

struct MermaidSVGView: NSViewRepresentable {
    let svg: String
    /// Painted by the page itself, so the drawing never depends on web view transparency.
    let background: String

    func makeCoordinator() -> MermaidSVGLoader { MermaidSVGLoader() }

    func makeNSView(context: Context) -> MermaidSVGWebView {
        let webView = context.coordinator.makeWebView()
        context.coordinator.load(svg, background: background, into: webView)
        return webView
    }

    func updateNSView(_ webView: MermaidSVGWebView, context: Context) {
        context.coordinator.load(svg, background: background, into: webView)
    }
}
