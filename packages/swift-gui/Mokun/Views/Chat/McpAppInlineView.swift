// Chat/McpAppInlineView.swift
// MCP Apps: the interactive view a completed MCP tool step carries
// (`presentation.mcpApp`, runtime `mcp/mcp-app-view.ts`).
//
// The runtime owns the whole host page — the MCP Apps view protocol, the CSP
// (deny-by-default, from the resource's declared origins) and the opaque
// sandboxed iframe the view runs in. This file is a transport only: it loads
// that page in a non-persistent WKWebView and answers the page's four
// messages (`ready`, `size`, `callTool`, `openLink`, plus `error`).
// The artifact WKContentRuleList is not installed here: it would block the
// origins a view declares; the runtime CSP is the network boundary.
// Retry reloads the page (a fresh `getMcpAppView`); it never re-runs the tool.

import AppKit
import MokunGUIKit
import SwiftUI
import WebKit

/// `getMcpAppView` result the card renders.
struct McpAppViewPayload: Equatable {
    let html: String
    let prefersBorder: Bool
}

/// Host page → native handler name (runtime `MCP_APP_NATIVE_HANDLER`).
let mcpAppNativeChannel = "mokunMcpApp"

enum McpAppInlinePolicy {
    static let minHeight: CGFloat = 48
    static let maxHeight: CGFloat = 1_200
    static let initialHeight: CGFloat = 160

    static func clampedHeight(_ raw: Double) -> CGFloat {
        guard raw.isFinite, raw > 0 else { return initialHeight }
        return min(max(CGFloat(raw), minHeight), maxHeight)
    }

    /// `ui/open-link` targets the system browser only for http(s) at public
    /// hosts; local-network targets are refused (`McpAppOpenLink`).
    static func externalLink(_ raw: String) -> URL? {
        switch McpAppOpenLink.decide(raw, activated: false) {
        case .refuse: nil
        case .open(let url), .confirm(let url): url
        }
    }
}

struct McpAppInlineCard: View {
    let toolCallId: String
    let binding: McpAppBinding
    @Environment(\.chatTranscriptHydrator) private var hydrator
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.chatFontSize) private var fontSize
    @State private var payload: McpAppViewPayload?
    @State private var failure: String?
    @State private var height: CGFloat = McpAppInlinePolicy.initialHeight
    @State private var reloadToken = 0

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let failure {
                failureRow(failure)
            } else if let payload {
                McpAppWebView(
                    html: payload.html,
                    reloadToken: reloadToken,
                    onHeight: { height = $0 },
                    onFailure: { failure = $0 },
                    callTool: { name, arguments in
                        guard let sessionId = hydrator.sessionId, let call = hydrator.callMcpAppTool else {
                            return ["error": ["message": String(localized: "This view is not connected to a chat.")]]
                        }
                        return await call(sessionId, toolCallId, name, arguments)
                    }
                )
                .frame(height: height)
                .frame(maxWidth: .infinity)
                .clipShape(RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                        .stroke(MokunTheme.borderSoft.opacity(payload.prefersBorder ? 0.85 : 0), lineWidth: 1)
                )
            } else {
                Text("Loading \(binding.toolName) view…")
                    .font(MokunType.chatCaption(fontSize))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
        }
        .padding(.top, 2)
        .task(id: "\(toolCallId)|\(reloadToken)|\(colorScheme == .dark)") { await load() }
    }

    private func failureRow(_ message: String) -> some View {
        HStack(spacing: 8) {
            Text("View unavailable: \(message)")
                .font(MokunType.chatCaption(fontSize))
                .foregroundStyle(MokunTheme.inkMuted)
                .lineLimit(2)
            Button("Retry") { retry() }
                .buttonStyle(.plain)
                .font(MokunType.chatCaption(fontSize, weight: .medium))
                .foregroundStyle(MokunTheme.accent)
        }
    }

    private func retry() {
        failure = nil
        payload = nil
        height = McpAppInlinePolicy.initialHeight
        reloadToken += 1
    }

    private func load() async {
        guard let sessionId = hydrator.sessionId, let getView = hydrator.getMcpAppView else {
            failure = String(localized: "not connected to a chat")
            return
        }
        do {
            payload = try await getView(sessionId, toolCallId, colorScheme == .dark)
        } catch {
            failure = error.localizedDescription
        }
    }
}

struct McpAppWebView: NSViewRepresentable {
    let html: String
    let reloadToken: Int
    let onHeight: (CGFloat) -> Void
    let onFailure: (String) -> Void
    let callTool: @MainActor (_ name: String, _ arguments: [String: Any]) async -> [String: Any]

    func makeNSView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        ArtifactLinkTrust.install(in: configuration)
        // No cookies, storage or cache outlive the view.
        configuration.websiteDataStore = .nonPersistent()
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        configuration.userContentController.add(context.coordinator, name: mcpAppNativeChannel)
        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.underPageBackgroundColor = .clear
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        context.coordinator.parent = self
        context.coordinator.webView = webView
        context.coordinator.load(html: html, token: reloadToken)
        return webView
    }

    func updateNSView(_ webView: WKWebView, context: Context) {
        context.coordinator.parent = self
        context.coordinator.load(html: html, token: reloadToken)
    }

    static func dismantleNSView(_ webView: WKWebView, coordinator: Coordinator) {
        webView.configuration.userContentController.removeScriptMessageHandler(forName: mcpAppNativeChannel)
    }

    func makeCoordinator() -> Coordinator { Coordinator(parent: self) }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
        var parent: McpAppWebView
        weak var webView: WKWebView?
        private var loaded: (html: String, token: Int)?
        /// One question at a time: a view cannot stack prompts.
        private var isConfirming = false

        init(parent: McpAppWebView) {
            self.parent = parent
        }

        func load(html: String, token: Int) {
            if let loaded, loaded.html == html, loaded.token == token { return }
            loaded = (html, token)
            webView?.loadHTMLString(html, baseURL: nil)
        }

        func userContentController(
            _ userContentController: WKUserContentController,
            didReceive message: WKScriptMessage
        ) {
            guard message.name == mcpAppNativeChannel,
                  let body = message.body as? [String: Any],
                  let kind = body["kind"] as? String else { return }
            switch kind {
            case "size":
                if let height = body["height"] as? Double {
                    parent.onHeight(McpAppInlinePolicy.clampedHeight(height))
                }
            case "openLink":
                if let raw = body["url"] as? String, let url = McpAppInlinePolicy.externalLink(raw) {
                    openRequested(url)
                }
            case "callTool":
                guard let callId = body["callId"] as? String, let name = body["name"] as? String else { return }
                let arguments = body["arguments"] as? [String: Any] ?? [:]
                let callTool = parent.callTool
                Task { @MainActor [weak self] in
                    var reply = await callTool(name, arguments)
                    reply["callId"] = callId
                    self?.deliver(reply: reply)
                }
            case "error":
                parent.onFailure(body["message"] as? String ?? String(localized: "the view failed to start"))
            default:
                break
            }
        }

        /// A view asks for a link to open: right after the person's own input
        /// it opens; otherwise they are asked first, seeing the whole address.
        private func openRequested(_ url: URL) {
            switch ArtifactLinkRule.pageRequestedOpen(url, activated: ArtifactLinkTrust.consumeActivation(in: webView)) {
            case .open(let url):
                ChatLinkOpenPolicy.open(url)
            case .confirm(let url):
                confirmOpen(url)
            }
        }

        private func confirmOpen(_ url: URL) {
            guard !isConfirming else { return }
            isConfirming = true
            let alert = NSAlert()
            alert.messageText = String(localized: "This view wants to open a link")
            alert.informativeText = url.absoluteString
            alert.addButton(withTitle: String(localized: "Open"))
            alert.addButton(withTitle: String(localized: "Cancel"))
            let finish: @MainActor (NSApplication.ModalResponse) -> Void = { [weak self] response in
                self?.isConfirming = false
                if response == .alertFirstButtonReturn { ChatLinkOpenPolicy.open(url) }
            }
            if let window = webView?.window {
                alert.beginSheetModal(for: window) { response in MainActor.assumeIsolated { finish(response) } }
            } else {
                finish(alert.runModal())
            }
        }

        private func deliver(reply: [String: Any]) {
            webView?.callAsyncJavaScript(
                "window.__mokunMcpAppReply(reply)",
                arguments: ["reply": reply],
                in: nil,
                in: .page,
                completionHandler: nil
            )
        }

        /// A killed web process leaves a blank view; the card's failure row offers Retry.
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            parent.onFailure(String(localized: "the view's web process stopped"))
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void
        ) {
            decisionHandler(ArtifactNavigationRouting.policy(for: navigationAction, allowedRoot: nil))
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
}
