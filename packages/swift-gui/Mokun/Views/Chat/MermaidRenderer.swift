// Chat/MermaidRenderer.swift
// The one Mermaid engine of the Mac app: a lazily created, hidden WKWebView that
// loads mermaid.min.js once and turns (source, theme) into an SVG string. Blocks
// never load the library themselves — they display what this renderer returns.
// Sizing, theme roles and the cache container live in MokunGUIKit.

import AppKit
import MokunGUIKit
import SwiftUI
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

    /// Longest a single render may run. @provenance cap — only bounds a hung engine so the
    /// serialized queue behind it cannot stall. It covers a cold engine start too, which takes
    /// seconds on a loaded machine; a warm render takes tens of milliseconds.
    private static let renderDeadline: Duration = .seconds(45)

    private struct Key: Hashable {
        let source: String
        let theme: String
    }

    private var cache = BoundedLRUCache<Key, MermaidRenderOutcome>(capacity: MermaidRenderer.cacheCapacity)
    private var inflight: [Key: Task<MermaidRenderOutcome, Never>] = [:]
    private var engine: MermaidEngine?
    private var isBusy = false
    private var waiters: [CheckedContinuation<Void, Never>] = []

    private struct ThemeKey: Hashable {
        let isDark: Bool
        let increasedContrast: Bool
    }

    private static var themes: [ThemeKey: MermaidTheme] = [:]

    /// The block theme for an appearance, resolved once per (appearance, contrast setting).
    static func theme(for preview: PreviewTheme) -> MermaidTheme {
        let key = ThemeKey(isDark: preview.isDark, increasedContrast: MokunContrastPreference.shared.isIncreased)
        if let known = themes[key] { return known }
        let resolved = preview.mermaidTheme
        themes[key] = resolved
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
        let task = Task { @MainActor [self] in
            await acquire()
            defer { release() }
            if let hit = cache.value(for: key) { return hit }
            let outcome = await run(source: source, theme: theme)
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

    /// The engine is replaced whenever its page is gone or a render did not finish; the old page
    /// is shut down, so a render that is still running cannot overlap the next one.
    private func run(source: String, theme: MermaidTheme) async -> MermaidRenderOutcome {
        if engine?.isUsable != true { engine = MermaidEngine() }
        guard let engine else { return .unavailable("engine") }
        let outcome = await Self.withDeadline {
            guard await engine.start() else {
                return .unavailable(String(localized: "The diagram engine could not be loaded."))
            }
            return await engine.render(source: source, themeJSON: theme.json)
        }
        if case .unavailable = outcome {
            engine.shutdown()
            self.engine = nil
        }
        return outcome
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

// MARK: - Hidden web view

/// Owns the hidden page that holds mermaid.js. The page is local and static; only the
/// diagram source (model output) crosses in, as a `callAsyncJavaScript` argument.
@MainActor
private final class MermaidEngine: NSObject, WKNavigationDelegate, WKUIDelegate {
    private let webView: WKWebView
    private let gate = ArtifactNetworkGate()
    private let allowedRoot = WebPreviewAssets.baseURL?.path
    private var loadWaiters: [CheckedContinuation<Bool, Never>] = []
    private var state: LoadState = .idle

    /// False once the page failed to load, its web content process ended, or it was shut down.
    private(set) var isUsable = true

    private enum LoadState { case idle, loading, ready, failed }

    /// Wide enough that diagram types which read their container width (Gantt) are not squeezed.
    private static let canvas = CGRect(x: 0, y: 0, width: 1_200, height: 900)

    override init() {
        let configuration = WKWebViewConfiguration()
        ArtifactLinkTrust.install(in: configuration)
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        gate.prepare(configuration)
        webView = WKWebView(frame: Self.canvas, configuration: configuration)
        super.init()
        webView.navigationDelegate = self
        webView.uiDelegate = self
    }

    /// Loads the library once; later calls return the first outcome.
    func start() async -> Bool {
        switch state {
        case .ready: return true
        case .failed: return false
        case .loading: break
        case .idle:
            guard let base = WebPreviewAssets.baseURL, WebPreviewAssets.hasMermaid(at: base) else {
                state = .failed
                return false
            }
            state = .loading
            gate.load(in: webView) { [webView] in
                webView.loadHTMLString(MermaidPage.engine(libraryPath: "mermaid/mermaid.min.js"), baseURL: base)
            }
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
            guard let reply = value as? [String: Any] else { return .unavailable("reply") }
            guard reply["ok"] as? Bool == true, let svg = reply["svg"] as? String else {
                return .invalid((reply["error"] as? String) ?? "")
            }
            guard let size = MermaidSVG.naturalSize(of: svg) else { return .invalid("size") }
            return .diagram(MermaidDiagram(svg: svg, size: size))
        } catch {
            return .unavailable(error.localizedDescription)
        }
    }

    /// Abandons the page: pending loads resolve as failed and the web view stops working.
    func shutdown() {
        isUsable = false
        webView.navigationDelegate = nil
        webView.uiDelegate = nil
        webView.stopLoading()
        finishLoading(false)
    }

    private func finishLoading(_ success: Bool) {
        if !success { isUsable = false }
        state = success ? .ready : .failed
        let waiting = loadWaiters
        loadWaiters = []
        for waiter in waiting { waiter.resume(returning: success) }
    }

    // MARK: WKNavigationDelegate

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        finishLoading(true)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        finishLoading(false)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) {
        finishLoading(false)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) {
        finishLoading(false)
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

// MARK: - Theme

extension PreviewTheme {
    /// The chat's own palette in this appearance, as Mermaid roles. The block draws
    /// `panelBackground`, so the drawing's background and edge labels match it exactly.
    @MainActor
    var mermaidTheme: MermaidTheme {
        func hex(_ color: Color) -> String { MokunTheme.cssHex(color, dark: isDark) }
        return MermaidTheme(tokens: MermaidThemeTokens(
            isDark: isDark,
            background: hex(MokunTheme.panelBackground),
            nodeFill: hex(MokunTheme.chromeFill),
            border: hex(MokunTheme.border),
            borderSoft: hex(MokunTheme.borderSoft),
            ink: hex(MokunTheme.ink),
            inkMuted: hex(MokunTheme.inkMuted),
            panel: hex(MokunTheme.chromeFill),
            panelMuted: hex(MokunTheme.panelMuted),
            accent: hex(MokunTheme.accent)
        ))
    }
}
