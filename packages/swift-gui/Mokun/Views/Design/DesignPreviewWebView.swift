import MokunGUIKit
import AppKit
import SwiftUI
import WebKit

/// The web view side of `DesignPreviewHost`: delivers agent messages, gives the page the keyboard.
@MainActor
protocol DesignPreviewTransport: AnyObject {
    func deliver(_ message: [String: Any])
    /// Gives the page the window's keyboard; false while the web view is not in a window yet.
    func focusPage() -> Bool
    /// What the page shows now; nil where it cannot be asked (counts as painted).
    func paintReport() async -> DesignPaintReport?
    /// A picture of the page as drawn; nil where there is none.
    func snapshot() async -> NSImage?
}

extension DesignPreviewTransport {
    func focusPage() -> Bool { false }
    func paintReport() async -> DesignPaintReport? { nil }
    func snapshot() async -> NSImage? { nil }
}

/// The Design preview's page: a native WKWebView (smooth scrolling and
/// motion, no screencast) that loads design pages only through the runtime's
/// `?view=design` route, proxied by `DesignPreviewSchemeHandler`, and carries
/// the page agent's messages to and from `DesignPreviewHost`. Containment is
/// the artifact viewers': the shared network rule list (installed before the
/// first load), navigation confined to the page's folder of the route, user
/// clicks on web links open in the default browser. The page scale is the
/// web view's page zoom, so layout width stays the device's. The page's
/// dialogs (`alert` / `confirm` / `prompt`) wait on the host as a
/// `DesignPreviewDialog` the hosting view shows with the shared alert card
/// (`designPreviewDialogs`, applied wherever this view is hosted); a file
/// input opens an open panel as a sheet on the preview's window.
struct DesignPreviewWebView: NSViewRepresentable {
    let host: DesignPreviewHost
    /// The runtime's base URL and token at request time.
    let endpoint: @MainActor () -> DesignPreviewEndpoint?
    /// The display this pass lays the view out at; nil follows the host's reported slot.
    /// The frame and the page zoom must come from the same value.
    var display: DesignPreviewDisplay?

    func makeCoordinator() -> Coordinator { Coordinator(host: host, endpoint: endpoint) }

    func makeNSView(context: Context) -> WKWebView {
        let coordinator = context.coordinator
        let configuration = WKWebViewConfiguration()
        ArtifactLinkTrust.install(in: configuration)
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        // No cookies, storage or cache outlive the view.
        configuration.websiteDataStore = .nonPersistent()
        configuration.setURLSchemeHandler(coordinator.schemeHandler, forURLScheme: DesignPreviewRoute.scheme)
        DesignPreviewAgentWorld.install(in: configuration, handler: DesignPreviewMessageProxy(coordinator))
        coordinator.networkGate.prepare(configuration)
        let webView = DesignPreviewWKWebView(frame: .zero, configuration: configuration)
        webView.host = host
        webView.underPageBackgroundColor = .white
        webView.allowsMagnification = false
        webView.allowsBackForwardNavigationGestures = false
        webView.navigationDelegate = coordinator
        webView.uiDelegate = coordinator
        webView.setAccessibilityLabel(String(localized: "Design preview"))
        coordinator.webView = webView
        host.transport = coordinator
        coordinator.display = display
        coordinator.sync(webView)
        return webView
    }

    func updateNSView(_ webView: WKWebView, context: Context) {
        (webView as? DesignPreviewWKWebView)?.host = host
        context.coordinator.host = host
        context.coordinator.endpoint = endpoint
        context.coordinator.display = display
        host.transport = context.coordinator
        context.coordinator.sync(webView)
    }

    static func dismantleNSView(_ webView: WKWebView, coordinator: Coordinator) {
        DesignPreviewAgentWorld.remove(from: webView.configuration.userContentController)
        coordinator.schemeHandler.cancelAll()
        // A page waiting on a dialog must hear back exactly once.
        coordinator.host.dismissDialog()
        coordinator.cancelOpenPanel()
        webView.stopLoading()
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, DesignPreviewTransport {
        var host: DesignPreviewHost
        var endpoint: @MainActor () -> DesignPreviewEndpoint? {
            didSet { schemeHandler.endpoint = endpoint }
        }
        weak var webView: WKWebView?
        /// The file panel a page is waiting on; closing the preview cancels it so the page hears back.
        private var openPanel: NSOpenPanel?
        let schemeHandler: DesignPreviewSchemeHandler
        /// Model-authored HTML: no load before the network rule list is installed.
        let networkGate = ArtifactNetworkGate()
        var display: DesignPreviewDisplay?
        private var loadedRevision = -1

        init(host: DesignPreviewHost, endpoint: @escaping @MainActor () -> DesignPreviewEndpoint?) {
            self.host = host
            self.endpoint = endpoint
            schemeHandler = DesignPreviewSchemeHandler(endpoint: endpoint) { HostTimeZoneHeader.apply(to: &$0) }
        }

        /// Applies the display and starts the load the host asks for.
        func sync(_ webView: WKWebView) {
            let display = display ?? host.display
            let agent = display.mobile ? DesignPreviewDevice.mobileUserAgent : nil
            if webView.customUserAgent != agent { webView.customUserAgent = agent }
            if abs(webView.pageZoom - display.scale) > 0.0005 { webView.pageZoom = display.scale }
            guard loadedRevision != host.loadRevision else { return }
            loadedRevision = host.loadRevision
            guard let url = host.loadURL else {
                schemeHandler.allowedPrefix = nil
                schemeHandler.openedPage = nil
                webView.loadHTMLString("", baseURL: nil)
                return
            }
            // A link target stays in the opened page's folder; only the opened page keeps its version.
            schemeHandler.allowedPrefix = host.allowedFolder
            schemeHandler.openedPage = url
            networkGate.load(in: webView) { [weak webView] in
                webView?.load(DesignPreviewSchemeHandler.pageRequest(url))
            }
        }

        // MARK: DesignPreviewTransport

        func deliver(_ message: [String: Any]) {
            webView?.callAsyncJavaScript(
                "if (window.mokunDesignPreview) window.mokunDesignPreview.receive(msg);",
                arguments: ["msg": message],
                in: nil,
                in: DesignPreviewAgentWorld.world,
                completionHandler: nil
            )
        }

        func focusPage() -> Bool {
            guard let webView, let window = webView.window else { return false }
            return window.makeFirstResponder(webView)
        }

        func paintReport() async -> DesignPaintReport? {
            guard let webView, webView.window != nil else { return nil }
            let result = try? await webView.callAsyncJavaScript(
                DesignPaintProbe.script, arguments: [:], in: nil, contentWorld: DesignPreviewAgentWorld.world
            )
            // A page whose script cannot answer is not held back.
            return DesignPaintReport(result)
        }

        func snapshot() async -> NSImage? {
            guard let webView, webView.window != nil else { return nil }
            return try? await webView.takeSnapshot(configuration: nil)
        }

        // MARK: Agent messages

        func receive(_ message: WKScriptMessage) {
            // The page's own frame only; frames inside it never speak for the agent.
            guard message.frameInfo.isMainFrame, let decoded = DesignPreviewAgentMessage.decode(message.body) else { return }
            // `ready` names what is shown: only the address the web view really shows.
            if case .ready(let url, _, _, _) = decoded, !url.isEmpty,
               !DesignPreviewRoute.sameDocument(url, webView?.url) { return }
            // The agent sends no flag for a click that collects: the key that was down tells.
            host.receive(decoded)
        }

        // MARK: Navigation

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void
        ) {
            if let url = navigationAction.request.url, url.scheme?.lowercased() == DesignPreviewRoute.scheme {
                let inside = DesignPreviewRoute.isInside(url, prefix: schemeHandler.allowedPrefix)
                decisionHandler(inside ? .allow : .cancel)
                return
            }
            decisionHandler(ArtifactNavigationRouting.policy(for: navigationAction, allowedRoot: nil))
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationResponse: WKNavigationResponse,
            decisionHandler: @escaping @MainActor @Sendable (WKNavigationResponsePolicy) -> Void
        ) {
            let headers = (navigationResponse.response as? HTTPURLResponse)?.allHeaderFields ?? [:]
            let show = !navigationResponse.isForMainFrame
                || DesignPreviewLoadPolicy.mayShow(mimeType: navigationResponse.response.mimeType, headers: headers)
            decisionHandler(show ? .allow : .cancel)
        }

        func webView(
            _ webView: WKWebView,
            createWebViewWith configuration: WKWebViewConfiguration,
            for navigationAction: WKNavigationAction,
            windowFeatures: WKWindowFeatures
        ) -> WKWebView? {
            ArtifactNavigationRouting.newWindow(for: navigationAction)
        }

        // MARK: Page dialogs

        func webView(
            _ webView: WKWebView,
            runJavaScriptAlertPanelWithMessage message: String,
            initiatedByFrame frame: WKFrameInfo,
            completionHandler: @escaping @MainActor @Sendable () -> Void
        ) {
            host.present(DesignPreviewDialog(kind: .alert, message: message, pageTitle: pageTitle(webView)) { _, _ in
                completionHandler()
            })
        }

        func webView(
            _ webView: WKWebView,
            runJavaScriptConfirmPanelWithMessage message: String,
            initiatedByFrame frame: WKFrameInfo,
            completionHandler: @escaping @MainActor @Sendable (Bool) -> Void
        ) {
            host.present(DesignPreviewDialog(kind: .confirm, message: message, pageTitle: pageTitle(webView)) { accepted, _ in
                completionHandler(accepted)
            })
        }

        func webView(
            _ webView: WKWebView,
            runJavaScriptTextInputPanelWithPrompt prompt: String,
            defaultText: String?,
            initiatedByFrame frame: WKFrameInfo,
            completionHandler: @escaping @MainActor @Sendable (String?) -> Void
        ) {
            host.present(DesignPreviewDialog(
                kind: .prompt, message: prompt, defaultText: defaultText, pageTitle: pageTitle(webView)
            ) { _, text in
                completionHandler(text)
            })
        }

        /// A file input: an open panel as a sheet on the preview's window.
        func webView(
            _ webView: WKWebView,
            runOpenPanelWith parameters: WKOpenPanelParameters,
            initiatedByFrame frame: WKFrameInfo,
            completionHandler: @escaping @MainActor @Sendable ([URL]?) -> Void
        ) {
            openPanel = WebFilePanel.open(parameters, message: pageTitle(webView), for: webView) { [weak self] urls in
                self?.openPanel = nil
                completionHandler(urls)
            }
        }

        func cancelOpenPanel() {
            openPanel?.cancel(nil)
        }

        /// The dialog's subtitle: the page's title, else its file name.
        private func pageTitle(_ webView: WKWebView) -> String {
            if let title = webView.title, !title.isEmpty { return title }
            return host.shownTitle ?? host.shownRef.map(DesignPreviewPage.fileName) ?? ""
        }

        func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
            host.didCommitLoad()
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            host.didFinishLoad()
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            report(error)
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            report(error)
        }

        /// A crashed web content process leaves a blank view: load the page again.
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            host.reload()
        }

        private func report(_ error: Error) {
            guard !DesignPreviewLoadPolicy.isSuperseded(error) else { return }
            host.loadFailed(error.localizedDescription)
        }
    }
}

/// The page's web view. ⌘Z and ⇧⌘Z reach it through the responder chain (the app's Edit menu sends
/// `undo:` / `redo:`): they step the design page's history, unless the user is typing in the page —
/// then the page's own text undo runs, as it always did.
@MainActor
final class DesignPreviewWKWebView: WKWebView {
    weak var host: DesignPreviewHost?

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        if window != nil { host?.claimFocus() }
    }

    /// Whether the last move was over a native control drawn above the page (the selection bar).
    private var pointerCovered = false

    /// The web view's tracking area sees the pointer through the controls drawn over it, so the page
    /// would hover the element under the bar. Over such a control the page gets no moves, and is told
    /// once that the pointer left.
    override func mouseMoved(with event: NSEvent) {
        let covered = isCovered(at: event.locationInWindow)
        defer { pointerCovered = covered }
        guard covered else { return super.mouseMoved(with: event) }
        if !pointerCovered {
            host?.send(.pointerLeft)
            NSCursor.arrow.set()
        }
    }

    /// Leaving the web view always clears the page's hover outline.
    override func mouseExited(with event: NSEvent) {
        super.mouseExited(with: event)
        pointerCovered = false
        host?.send(.pointerLeft)
    }

    private func isCovered(at windowPoint: NSPoint) -> Bool {
        guard let content = window?.contentView else { return false }
        let point = content.superview?.convert(windowPoint, from: nil) ?? windowPoint
        guard let hit = content.hitTest(point) else { return false }
        return !hit.isDescendant(of: self)
    }

    @objc func undo(_ sender: Any?) { route(.undo, pageCommand: "undo") }

    @objc func redo(_ sender: Any?) { route(.redo, pageCommand: "redo") }

    private func route(_ step: DesignHistoryStep, pageCommand: String) {
        if host?.historyKey(step) == true { return }
        callAsyncJavaScript(
            "document.execCommand(command)", arguments: ["command": pageCommand],
            in: nil, in: .page, completionHandler: nil
        )
    }
}

/// The page agent's content world. The DOM is shared with the page, its
/// JavaScript globals and message handlers are not: page script can neither
/// reach the agent nor post as it (pick, ready, escape …). The agent is the
/// embedded copy of the runtime's bundle; the copy the route injects into the
/// page's own world finds no handler there and does nothing.
@MainActor
enum DesignPreviewAgentWorld {
    static let world = WKContentWorld.world(name: "mokun.design-preview-agent")

    static func install(in configuration: WKWebViewConfiguration, handler: WKScriptMessageHandler) {
        let controller = configuration.userContentController
        controller.add(handler, contentWorld: world, name: designPreviewAgentChannel)
        controller.addUserScript(WKUserScript(
            source: designPreviewAgentSource, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: world
        ))
    }

    static func remove(from controller: WKUserContentController) {
        controller.removeScriptMessageHandler(forName: designPreviewAgentChannel, contentWorld: world)
    }
}

/// A web page's file input: the open panel, as a sheet on the web view's window. WebKit shows none
/// of its own, so every page with a file input needs this from its UI delegate.
@MainActor
enum WebFilePanel {
    @discardableResult
    static func open(
        _ parameters: WKOpenPanelParameters,
        message: String,
        for webView: WKWebView,
        completion: @escaping @MainActor @Sendable ([URL]?) -> Void
    ) -> NSOpenPanel {
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.message = message
        let finish: @MainActor (NSApplication.ModalResponse) -> Void = { response in
            completion(response == .OK ? panel.urls : nil)
        }
        if let window = webView.window {
            panel.beginSheetModal(for: window) { response in MainActor.assumeIsolated { finish(response) } }
        } else {
            panel.begin { response in MainActor.assumeIsolated { finish(response) } }
        }
        return panel
    }
}

/// `WKUserContentController` keeps its handlers strongly: this keeps the coordinator weak.
@MainActor
private final class DesignPreviewMessageProxy: NSObject, WKScriptMessageHandler {
    weak var coordinator: DesignPreviewWebView.Coordinator?

    init(_ coordinator: DesignPreviewWebView.Coordinator) {
        self.coordinator = coordinator
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == designPreviewAgentChannel else { return }
        coordinator?.receive(message)
    }
}
