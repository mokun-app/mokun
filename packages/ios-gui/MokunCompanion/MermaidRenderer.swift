// MermaidRenderer.swift
// The one Mermaid engine of the Companion: a lazily created, hidden WKWebView that
// loads the bundled mermaid.min.js once and turns (source, theme) into an SVG string.
// Blocks never load the library themselves — they display what this renderer returns.
// Sizing, theme roles and the cache container live in MokunGUIKit.

import MokunGUIKit
import SwiftUI
import UIKit
import WebKit

struct MermaidDiagram: Equatable, Sendable {
    let svg: String
    /// The viewBox: the drawing's natural size in CSS pixels.
    let size: MermaidSize
}

enum MermaidRenderOutcome: Equatable, Sendable {
    case diagram(MermaidDiagram)
    /// Mermaid rejected the source; the same source fails the same way.
    case invalid(String)
    /// The engine is missing, failed to start or timed out; a retry may work.
    case unavailable(String)
}

@MainActor
final class MermaidRenderer {
    static let shared = MermaidRenderer()

    /// Cached outcomes. @provenance design — a long chat holds a handful of diagrams, and an
    /// SVG is tens of kilobytes; this keeps scrolling back free without growing with the chat.
    private static let cacheCapacity = 48

    /// Longest a single render may run on a started page. @provenance cap — only bounds a hung
    /// engine so the serialized queue behind it cannot stall; real renders take tens of milliseconds.
    static let renderDeadline: Duration = .seconds(20)

    /// Longest a page may take to start: the web content process launch plus the injected library.
    /// @provenance measured — a cold start takes 1.7 s on an Apple-silicon simulator and from 30 s
    /// to about a minute on a GitHub macos-26 runner whose simulator clones are still booting. A start
    /// that slow is busy, not hung, so the cap sits above the slowest one seen.
    static let startDeadline: Duration = .seconds(90)

    private struct Key: Hashable {
        let source: String
        let theme: String
    }

    private var cache = BoundedLRUCache<Key, MermaidRenderOutcome>(capacity: MermaidRenderer.cacheCapacity)
    private var inflight: [Key: Task<MermaidRenderOutcome, Never>] = [:]
    private var engine: MermaidEngine?
    private var isBusy = false
    /// When the last page start failed. Renders asked before it share that answer instead of each
    /// starting a page again, so a failed start stalls the queue once, not once per diagram.
    private var lastStartFailure: ContinuousClock.Instant?
    private var waiters: [CheckedContinuation<Void, Never>] = []
    private static var themes: [Bool: MermaidTheme] = [:]

    /// The block theme for an appearance, resolved once per appearance.
    static func theme(isDark: Bool) -> MermaidTheme {
        if let known = themes[isDark] { return known }
        let resolved = CompanionTheme.mermaidTheme(isDark: isDark)
        themes[isDark] = resolved
        return resolved
    }

    /// A finished outcome, without rendering. Reading keeps it in the cache.
    func cached(_ source: String, theme: MermaidTheme) -> MermaidRenderOutcome? {
        cache.value(for: Key(source: source, theme: theme.json))
    }

    /// Renders one diagram. Calls are serialized (`mermaid.render` is not re-entrant);
    /// the same (source, theme) asked twice shares one render.
    func render(_ source: String, theme: MermaidTheme) async -> MermaidRenderOutcome {
        let key = Key(source: source, theme: theme.json)
        if let hit = cache.value(for: key) { return hit }
        if let running = inflight[key] { return await running.value }
        let asked = ContinuousClock.now
        let task = Task { @MainActor [self] in
            await acquire()
            defer { release() }
            if let hit = cache.value(for: key) { return hit }
            let outcome = await run(source: source, theme: theme, asked: asked)
            switch outcome {
            case .diagram, .invalid: cache.insert(outcome, for: key)
            case .unavailable: break
            }
            return outcome
        }
        inflight[key] = task
        let outcome = await task.value
        inflight[key] = nil
        return outcome
    }

    // MARK: - Serialization

    private func acquire() async {
        guard isBusy else {
            isBusy = true
            return
        }
        await withCheckedContinuation { waiters.append($0) }
    }

    private func release() {
        if waiters.isEmpty {
            isBusy = false
        } else {
            waiters.removeFirst().resume()
        }
    }

    // MARK: - Engine

    private func run(source: String, theme: MermaidTheme, asked: ContinuousClock.Instant) async -> MermaidRenderOutcome {
        let unloadable = MermaidRenderOutcome.unavailable(String(localized: "The diagram engine could not be loaded."))
        if let failed = lastStartFailure, asked < failed { return unloadable }
        guard let rules = await MermaidNetworkRule.resolve() else { return unloadable }
        if engine?.isDead == true { discardEngine() }
        if engine == nil { engine = MermaidEngine(rules: rules) }
        guard let engine, await engine.start() else {
            discardEngine()
            lastStartFailure = .now
            return unloadable
        }
        let outcome = await Self.withDeadline { await engine.render(source: source, themeJSON: theme.json) }
        if case .unavailable = outcome { discardEngine() }
        return outcome
    }

    /// Drops the engine and its web view, so the next render starts a fresh page.
    private func discardEngine() {
        engine?.shutdown()
        engine = nil
    }

    private static func withDeadline(_ work: @escaping @MainActor () async -> MermaidRenderOutcome) async -> MermaidRenderOutcome {
        await withCheckedContinuation { continuation in
            let shot = OneShot(continuation)
            shot.timer = Task { @MainActor in
                guard (try? await Task.sleep(for: renderDeadline)) != nil else { return }
                shot.finish(.unavailable(String(localized: "The diagram took too long to draw.")))
            }
            Task { @MainActor in shot.finish(await work()) }
        }
    }

    @MainActor
    private final class OneShot {
        private var continuation: CheckedContinuation<MermaidRenderOutcome, Never>?
        var timer: Task<Void, Never>?

        init(_ continuation: CheckedContinuation<MermaidRenderOutcome, Never>) {
            self.continuation = continuation
        }

        func finish(_ outcome: MermaidRenderOutcome) {
            timer?.cancel()
            continuation?.resume(returning: outcome)
            continuation = nil
        }
    }
}

// MARK: - Offscreen host

extension WKWebView {
    /// Keeps a layout-only web view inside the key window, far outside the screen: a web view
    /// detached from every window may skip layout and snapshots, which `getBBox` and PNG export need.
    @MainActor
    func hostOffscreen() {
        guard superview == nil,
              let window = UIApplication.shared.connectedScenes
                .compactMap({ ($0 as? UIWindowScene)?.keyWindow }).first else { return }
        frame.origin = CGPoint(x: -20_000, y: -20_000)
        isUserInteractionEnabled = false
        isAccessibilityElement = false
        accessibilityElementsHidden = true
        window.insertSubview(self, at: 0)
    }
}

// MARK: - Hidden web view

/// Owns the hidden page that holds mermaid.js. The page is empty and static; the library
/// is injected from the app bundle and only the diagram source (model output) crosses in,
/// as a `callAsyncJavaScript` argument.
@MainActor
private final class MermaidEngine: NSObject, WKNavigationDelegate {
    private let webView: WKWebView
    private var loadWaiters: [CheckedContinuation<Bool, Never>] = []
    private var state: LoadState = .idle
    private var loadTimer: Task<Void, Never>?

    private enum LoadState { case idle, loading, ready, failed }

    /// A failed or terminated page is never reused.
    var isDead: Bool { state == .failed }

    /// Wide enough that diagram types which read their container width (Gantt) are not squeezed.
    private static let canvas = CGRect(x: 0, y: 0, width: 1_200, height: 900)

    init(rules: WKContentRuleList) {
        let configuration = WKWebViewConfiguration()
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        configuration.userContentController.add(rules)
        if let script = MermaidAssets.script() {
            configuration.userContentController.addUserScript(
                WKUserScript(source: script, injectionTime: .atDocumentEnd, forMainFrameOnly: true)
            )
        }
        webView = WKWebView(frame: Self.canvas, configuration: configuration)
        super.init()
        webView.navigationDelegate = self
    }

    /// Loads the library once; later calls return the first outcome.
    func start() async -> Bool {
        webView.hostOffscreen()
        switch state {
        case .ready: return true
        case .failed: return false
        case .loading: break
        case .idle:
            guard MermaidAssets.isBundled else {
                state = .failed
                return false
            }
            state = .loading
            loadTimer = Task { @MainActor [weak self] in
                guard (try? await Task.sleep(for: MermaidRenderer.startDeadline)) != nil else { return }
                self?.finishLoading(false)
            }
            webView.loadHTMLString(MermaidPage.engine(), baseURL: nil)
        }
        return await withCheckedContinuation { loadWaiters.append($0) }
    }

    func render(source: String, themeJSON: String) async -> MermaidRenderOutcome {
        do {
            let value = try await webView.callAsyncJavaScript(
                MermaidPage.renderScript,
                arguments: ["source": source, "variables": themeJSON],
                in: nil,
                contentWorld: .page
            )
            guard let reply = value as? [String: Any] else {
                return .unavailable(String(localized: "The diagram engine could not be loaded."))
            }
            guard reply["ok"] as? Bool == true, let svg = reply["svg"] as? String else {
                return .invalid((reply["error"] as? String) ?? "")
            }
            guard let size = MermaidSVG.naturalSize(of: svg) else { return .invalid("size") }
            return .diagram(MermaidDiagram(svg: svg, size: size))
        } catch {
            return .unavailable(String(localized: "The diagram engine could not be loaded."))
        }
    }

    /// Takes the page out of the window and cuts its delegate; pending loads fail.
    func shutdown() {
        finishLoading(false)
        webView.navigationDelegate = nil
        webView.removeFromSuperview()
    }

    private func finishLoading(_ success: Bool) {
        loadTimer?.cancel()
        loadTimer = nil
        state = success ? .ready : .failed
        let waiting = loadWaiters
        loadWaiters = []
        for waiter in waiting { waiter.resume(returning: success) }
    }

    // MARK: WKNavigationDelegate

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        webView.evaluateJavaScript("typeof mermaid === 'object' || typeof mermaid === 'function'") { [weak self] result, _ in
            MainActor.assumeIsolated { self?.finishLoading(result as? Bool == true) }
        }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) {
        finishLoading(false)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) {
        finishLoading(false)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        finishLoading(false)
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void
    ) {
        decisionHandler(MermaidNavigation.policy(for: navigationAction))
    }
}

// MARK: - Bundled library

/// `mermaid.min.js` as staged by `scripts/bundle-web-preview-assets.sh` into the gitignored
/// `WebAssets/` folder. The synchronized project group flattens it: the file sits at the root of the bundle.
enum MermaidAssets {
    private static let location = Bundle.main.url(forResource: "mermaid.min", withExtension: "js")

    static var isBundled: Bool { location != nil }

    static func script() -> String? {
        location.flatMap { try? String(contentsOf: $0, encoding: .utf8) }
    }
}

// MARK: - Navigation

enum MermaidNavigation {
    /// Only the page's own load is allowed; a diagram never navigates anywhere.
    static func policy(url: URL?, type: WKNavigationType) -> WKNavigationActionPolicy {
        let isOwnLoad = type == .other && (url == nil || url?.absoluteString == "about:blank")
        return isOwnLoad ? .allow : .cancel
    }

    @MainActor
    static func policy(for action: WKNavigationAction) -> WKNavigationActionPolicy {
        policy(url: action.request.url, type: action.navigationType)
    }
}

// MARK: - Theme

extension CompanionTheme {
    /// The chat's own palette in this appearance, as Mermaid roles. The block draws
    /// `panelBackground`, so the drawing's background and edge labels match it exactly.
    static func mermaidTheme(isDark: Bool) -> MermaidTheme {
        func hex(_ color: Color) -> String { Self.hex(of: color, dark: isDark) }
        return MermaidTheme(tokens: MermaidThemeTokens(
            isDark: isDark,
            background: hex(panelBackground),
            nodeFill: hex(chromeFill),
            border: hex(border),
            borderSoft: hex(borderSoft),
            ink: hex(ink),
            inkMuted: hex(inkMuted),
            panel: hex(chromeRaised),
            panelMuted: hex(panelMuted),
            accent: hex(accent)
        ))
    }

    /// `#rrggbb` of a dynamic token resolved under the given appearance.
    static func hex(of color: Color, dark: Bool) -> String {
        let traits = UITraitCollection(userInterfaceStyle: dark ? .dark : .light)
        let resolved = UIColor(color).resolvedColor(with: traits)
        var red: CGFloat = 0
        var green: CGFloat = 0
        var blue: CGFloat = 0
        resolved.getRed(&red, green: &green, blue: &blue, alpha: nil)
        func channel(_ value: CGFloat) -> String {
            let byte = Int((min(max(value, 0), 1) * 255).rounded())
            return byte < 16 ? "0" + String(byte, radix: 16) : String(byte, radix: 16)
        }
        return "#" + channel(red) + channel(green) + channel(blue)
    }
}
