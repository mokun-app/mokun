import MokunGUIKit
import SwiftUI
import WebKit

/// The chat info sheet's Files slot: the chat's files (artifacts/, skill_output/, uploads/ and the files saved
/// to the project, library/), served by `GET /api/artifacts/<sessionId>` — the phone
/// cannot walk the Mac's filesystem the way the Mac GUI does. Saving a file to the project is the Mac's action.
struct ArtifactListView: View {
    let sessionId: String
    /// nil until the Mac answered; the info sheet owns the fetch so its Overview shares the count.
    @Binding var entries: [ArtifactEntry]?
    @EnvironmentObject var api: CompanionAPI
    @State private var selected: ArtifactEntry?
    @StateObject private var sharer = ArtifactSharer()

    var body: some View {
        Group {
            if let entries {
                if entries.isEmpty {
                    CompanionEmptyState(
                        title: Text("No files yet"),
                        systemImage: "doc.richtext",
                        message: Text("Files the assistant creates in this chat show up here.")
                    )
                } else {
                    list(entries)
                }
            } else {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .pageViewerCover(item: $selected) { entry in
            ArtifactDetailView(sessionId: sessionId, entry: entry)
        }
    }

    private func list(_ rows: [ArtifactEntry]) -> some View {
        List(rows) { entry in
            let facts = ChatFileRowFacts.make(entry, listedFor: sessionId) { id in
                api.sessions.first { $0.id == id }?.title
            }
            Button {
                selected = entry
            } label: {
                HStack(spacing: CompanionSpace.s8) {
                    Image(systemName: ArtifactFileKind.forPath(entry.path).icon)
                        .foregroundStyle(CompanionTheme.inkSecondary)
                    VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                        Text(entry.name)
                            .companionFont(CompanionTheme.chrome(CompanionIconSize.toolbar))
                            .foregroundStyle(CompanionTheme.ink)
                            .lineLimit(1)
                        Text(subtitle(for: entry, facts: facts))
                            .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                            .foregroundStyle(CompanionTheme.inkMuted)
                            .lineLimit(1)
                    }
                    Spacer(minLength: CompanionSpace.s4)
                    if facts.isKept { stateMark(savedStateTitle) }
                    if facts.isInContext { stateMark(String(localized: "In context")) }
                }
            }
            .buttonStyle(.plain)
            .listRowBackground(CompanionTheme.panelBackground)
            .contextMenu {
                ArtifactShareButtons(target: ArtifactShareTarget(sessionId: sessionId, path: entry.path), sharer: sharer)
            }
        }
        .artifactSharing(sharer)
        .scrollContentBackground(.hidden)
        .refreshable { entries = await api.listArtifacts(sessionId: sessionId) }
    }

    /// A saved file is "In project"; in a chat without a project it is in the Library (the Mac's wording).
    private var savedStateTitle: String {
        let chat = api.sessions.first { $0.id == sessionId }
        let hasNoProject = chat.map { ($0.projectId ?? ChatProjectCatalog.genericId) == ChatProjectCatalog.genericId } ?? false
        return hasNoProject ? String(localized: "In Library") : String(localized: "In project")
    }

    private func stateMark(_ text: String) -> some View {
        Text(text)
            .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .medium))
            .foregroundStyle(CompanionTheme.inkSecondary)
            .padding(.horizontal, CompanionSpace.s6)
            .padding(.vertical, CompanionSpace.s2)
            .background(CompanionTheme.borderSoft, in: Capsule())
    }

    private func subtitle(for entry: ArtifactEntry, facts: ChatFileRowFacts) -> String {
        var parts = [facts.kindText, facts.originText].compactMap { $0 }
        if let size = entry.size {
            parts.append(ByteCountFormatter.string(fromByteCount: Int64(size), countStyle: .file))
        }
        if let modifiedAt = entry.modifiedAt {
            let date = Date(timeIntervalSince1970: modifiedAt / 1000)
            parts.append(date.formatted(.relative(presentation: .named)))
        }
        return parts.joined(separator: " · ")
    }
}

/// Renders one page of a chat or a design in a WKWebView, loaded over the `mokun-design:` route like the
/// Mac's page views: `transport` fetches the page and every file of its folder from the runtime with the
/// token (WebKit cannot add it to a subresource request) over the pinned connection.
///
/// Egress containment: the transport forwards the runtime's `Content-Security-Policy` (and `nosniff`), so
/// WebKit enforces `contracts/artifact-network-policy.json` (no remote images/media/fetch, library CDNs only
/// for scripts/styles/fonts); a page is never loaded with `loadHTMLString` / `loadData` / a file URL, which
/// would drop the header. The web view itself never reaches the computer, so its own connections (library
/// CDNs) use the system's trust.
///
/// Navigation stays inside the page's folder; a link the user clicked elsewhere opens outside.
struct ArtifactWebView: View {
    let request: URLRequest?
    let transport: DesignPreviewSchemeHandler
    /// Lets a pinch zoom the page, whatever its viewport tag says (a design page is looked at, not used).
    var allowsZoom = false

    @EnvironmentObject private var api: CompanionAPI
    @State private var phase = ArtifactPagePhase.loading
    @State private var attempt = 0

    var body: some View {
        ArtifactWebSurface(
            request: request, transport: transport, allowsZoom: allowsZoom, attempt: attempt
        ) { phase = $0 }
            .overlay {
                switch phase {
                case .loading:
                    ProgressView()
                case .failed:
                    CompanionEmptyState(
                        title: Text("Couldn't load this page"), systemImage: "exclamationmark.triangle",
                        message: Text("Check the connection to your \(api.hostKind.name) and try again.")
                    ) {
                        Button("Retry") {
                            phase = .loading
                            attempt += 1
                        }
                        .buttonStyle(.companionProminent)
                    }
                    .background(CompanionTheme.chromeFill)
                case .unavailable:
                    CompanionEmptyState(
                        title: Text("Can't open this file"), systemImage: "doc.questionmark",
                        message: Text("It isn't in this chat on your \(api.hostKind.name) anymore.")
                    )
                    .background(CompanionTheme.chromeFill)
                case .shown:
                    EmptyView()
                }
            }
    }
}

/// Where a page web view stands, for the loading and failure overlay: `failed` may succeed on a retry
/// (connection, server error), `unavailable` is the runtime refusing the file (4xx).
enum ArtifactPagePhase: Equatable {
    case loading, shown, failed, unavailable

    /// The overlay for a main-frame answer: nil while it may show; the route's JSON error never renders.
    static func refusal(status: Int) -> ArtifactPagePhase? {
        switch status {
        case 400..<500: return .unavailable
        case 500...: return .failed
        default: return nil
        }
    }
}

private struct ArtifactWebSurface: UIViewRepresentable {
    let request: URLRequest?
    let transport: DesignPreviewSchemeHandler
    let allowsZoom: Bool
    /// Bumped by Retry: a new value loads the request again.
    let attempt: Int
    let onPhase: (ArtifactPagePhase) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(document: request?.url, pageFolder: transport.allowedPrefix, request: request, onPhase: onPhase)
    }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.setURLSchemeHandler(transport, forURLScheme: DesignPreviewRoute.scheme)
        ArtifactLinkTrust.install(in: configuration)
        if allowsZoom {
            configuration.userContentController.addUserScript(WKUserScript(
                source: Self.zoomableViewport, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        }
        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.isOpaque = false
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        context.coordinator.load(in: webView)
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {
        context.coordinator.onPhase = onPhase
        if context.coordinator.attempt != attempt {
            context.coordinator.attempt = attempt
            context.coordinator.load(in: webView)
        }
    }

    static let zoomableViewport = """
    (function () {
      var tag = document.querySelector('meta[name=viewport]');
      if (!tag) { tag = document.createElement('meta'); tag.name = 'viewport'; document.head.appendChild(tag); }
      tag.content = 'width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=5, user-scalable=yes';
    })();
    """

    /// Navigation containment, the Mac viewers' rule (`ArtifactLinkTrust`): the
    /// page stays in its folder; only a link the user clicked opens outside, and
    /// a script — click, `location`, form, `window.open` — never does.
    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        let document: URL?
        /// The shown page's folder on the `mokun-design:` route.
        let pageFolder: String?
        private let request: URLRequest?
        var onPhase: (ArtifactPagePhase) -> Void
        var attempt = 0
        private var hasShownPage = false
        private var reloadedAfterTermination = false
        /// The main frame's answer was an error this view turned into its overlay; the cancelled load's
        /// failure callback must not replace it.
        private var refused = false

        init(document: URL?, pageFolder: String?, request: URLRequest?, onPhase: @escaping (ArtifactPagePhase) -> Void) {
            self.document = document
            self.pageFolder = pageFolder
            self.request = request
            self.onPhase = onPhase
        }

        func load(in webView: WKWebView) {
            guard let request else { return }
            hasShownPage = false
            refused = false
            onPhase(.loading)
            webView.load(request)
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            hasShownPage = true
            reloadedAfterTermination = false
            onPhase(.shown)
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) {
            failed(error)
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) {
            failed(error)
        }

        /// A navigation this view cancelled itself (a link kept out of the page) leaves a shown page as it is.
        private func failed(_ error: any Error) {
            if refused || ((error as NSError).code == NSURLErrorCancelled && hasShownPage) { return }
            onPhase(.failed)
        }

        /// A page whose process was killed (memory pressure) comes back once on its own; a second death shows Retry.
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            guard !reloadedAfterTermination else {
                onPhase(.failed)
                return
            }
            reloadedAfterTermination = true
            load(in: webView)
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void
        ) {
            decisionHandler(apply(navigationAction, in: webView))
        }

        func webView(
            _ webView: WKWebView,
            createWebViewWith configuration: WKWebViewConfiguration,
            for navigationAction: WKNavigationAction,
            windowFeatures: WKWindowFeatures
        ) -> WKWebView? {
            _ = apply(navigationAction, in: webView)
            return nil
        }

        /// A page-route response the main frame may show (a page, or a file under the runtime's sandbox CSP;
        /// never a download), the Mac design view's rule.
        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationResponse: WKNavigationResponse,
            decisionHandler: @escaping @MainActor @Sendable (WKNavigationResponsePolicy) -> Void
        ) {
            guard navigationResponse.isForMainFrame,
                  let http = navigationResponse.response as? HTTPURLResponse else {
                decisionHandler(.allow)
                return
            }
            if let phase = ArtifactPagePhase.refusal(status: http.statusCode) {
                refused = true
                onPhase(phase)
                decisionHandler(.cancel)
                return
            }
            let show = DesignPreviewLoadPolicy.mayShow(mimeType: http.mimeType, headers: http.allHeaderFields)
            decisionHandler(show ? .allow : .cancel)
        }

        private func apply(_ action: WKNavigationAction, in webView: WKWebView) -> WKNavigationActionPolicy {
            let url = action.request.url
            // On the page route the folder is the boundary, as in the Mac design view: a file of the page's
            // folder loads through the transport, anything else of the route never does.
            if let url, url.scheme?.lowercased() == DesignPreviewRoute.scheme {
                return DesignPreviewRoute.isInside(url, prefix: pageFolder) ? .allow : .cancel
            }
            let clicked = action.navigationType == .linkActivated && url.map {
                ArtifactLinkTrust.consume($0, in: action.sourceFrame.webView)
            } == true
            switch ArtifactEmbeddedNavigation.decide(
                url: url, navigationType: action.navigationType, document: document, trusted: clicked,
                isMainFrame: action.targetFrame?.isMainFrame ?? true
            ) {
            case .allow:
                return .allow
            case .loadAuthorized:
                // Only for a page served over HTTPS; every page here comes through the route above.
                return .cancel
            case .openExternally(let target):
                UIApplication.shared.open(target)
                return .cancel
            case .cancel:
                return .cancel
            }
        }
    }
}
