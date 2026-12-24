import MokunGUIKit
import SwiftUI
import AppKit
import PDFKit
import WebKit

// MARK: - Fullscreen Window

/// Artifact preview windows. Lifetime is `AuxiliaryWindowRetention` — do not
/// keep a second `NSWindow` array here.
@MainActor
enum ArtifactWindowManager {
    /// Opens an artifact in its own window; an HTML page loads through the
    /// runtime's route (`ArtifactPageView`), so it needs the chat's `context`.
    static func open(artifact: InspectorArtifact, context: ArtifactPageContext?) {
        let chrome = ArtifactWindowChrome(
            title: artifact.displayName,
            subtitle: [artifact.kind.label, artifact.sizeLabel].filter { !$0.isEmpty }.joined(separator: " · "),
            systemImage: artifact.kind.icon,
            tint: artifact.kind.tileTint,
            fileURL: artifact.url
        )
        switch artifact.kind {
        case .html:
            guard let context else {
                NSWorkspace.shared.open(artifact.url)
                return
            }
            let reload = ArtifactPageReload()
            let content = pageContent(path: artifact.path, context: context, reload: reload)
            present(chrome, size: NSSize(width: 1100, height: 780), content: content) {
                reload.bump()
            }
        case .image:
            if let image = NSImage(contentsOf: artifact.url) {
                let imageView = NSImageView(frame: .zero)
                imageView.image = image
                imageView.imageScaling = .scaleProportionallyUpOrDown
                imageView.imageAlignment = .alignCenter
                present(chrome, size: NSSize(width: 1100, height: 780), content: imageView)
            }
        default:
            NSWorkspace.shared.open(artifact.url)
        }
    }

    /// A cited PDF page (`file:///…#page=N`): an in-app PDFKit window on that page.
    static func openPDF(at url: URL, page: Int) {
        guard let document = PDFDocument(url: url) else {
            NSWorkspace.shared.open(url)
            return
        }
        let view = PDFView(frame: .zero)
        view.autoScales = true
        view.displayMode = .singlePageContinuous
        view.displaysPageBreaks = true
        view.backgroundColor = .clear
        view.document = document
        if let target = document.page(at: max(0, min(document.pageCount - 1, page - 1))) {
            view.go(to: target)
        }
        let fileURL = URL(fileURLWithPath: url.path)
        let chrome = ArtifactWindowChrome(
            title: url.lastPathComponent,
            subtitle: "PDF · page \(page) of \(document.pageCount)",
            systemImage: "doc.richtext",
            tint: InspectorArtifact.Kind.pdf.tileTint,
            fileURL: fileURL
        )
        present(chrome, size: NSSize(width: 900, height: 1000), content: view)
    }

    /// One window shape for every pop-out: the main window's chrome (themed
    /// background, transparent titlebar, traffic lights in the 42 pt band), a
    /// header in that band and the content in a paper card below it — never
    /// under the titlebar.
    private static func present(
        _ chrome: ArtifactWindowChrome,
        size: NSSize,
        content: NSView,
        reload: (() -> Void)? = nil
    ) {
        let window = NSWindow(
            contentRect: NSRect(origin: .zero, size: size),
            styleMask: [.titled, .closable, .resizable, .miniaturizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        // Window menu / Mission Control name; the header shows it in the band.
        window.title = chrome.title
        let host = NSHostingView(rootView: ArtifactWindowRoot(chrome: chrome, content: content, reload: reload))
        host.sizingOptions = [.minSize]
        window.contentView = host
        window.setContentSize(size)
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        AuxiliaryWindowRetention.shared.retain(window)
    }
}

/// What a pop-out window's header says about its file.
struct ArtifactWindowChrome {
    let title: String
    let subtitle: String
    let systemImage: String
    let tint: Color
    let fileURL: URL
}

private struct ArtifactWindowRoot: View {
    let chrome: ArtifactWindowChrome
    let content: NSView
    let reload: (() -> Void)?

    @AppStorage(MokunDefaultsKey.appearanceMode) private var appearanceModeRaw = MokunDefaultsKey.Default.appearanceMode

    private var appearanceMode: MokunAppearanceMode {
        MokunAppearanceMode(rawValue: appearanceModeRaw) ?? .system
    }

    var body: some View {
        VStack(spacing: 0) {
            header
            ArtifactWindowContentHost(view: content)
                .shellFloatingCard(.paper)
                .padding(.horizontal, ShellCardMetrics.inset)
                .padding(.bottom, ShellCardMetrics.inset)
        }
        .frame(minWidth: 420, minHeight: 320)
        .background(Color(nsColor: MokunTheme.windowChromeBackground))
        .ignoresSafeArea(.container, edges: .top)
        .preferredColorScheme(appearanceMode.preferredColorScheme)
        .background(WindowChromeConfigurator(appearanceMode: appearanceMode))
    }

    /// Lives in the titlebar band: the traffic lights sit on its leading edge
    /// (`WindowControlsPositioner`), the file's identity and actions after them.
    private var header: some View {
        HStack(spacing: 10) {
            MokunIconTile(systemImage: chrome.systemImage, size: 26, tint: chrome.tint)
            VStack(alignment: .leading, spacing: 0) {
                Text(chrome.title)
                    .font(MokunType.chrome(MokunType.body, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                    .truncationMode(.middle)
                Text(chrome.subtitle)
                    .font(MokunType.chrome(MokunType.caption, weight: .medium))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
            }
            .layoutPriority(1)
            Spacer(minLength: 8)
            HStack(spacing: 2) {
                if let reload {
                    MokunToolbarButton(systemImage: MokunAction.pageReload.symbol, help: MokunAction.pageReload.label, action: reload)
                }
                MokunToolbarButton(systemImage: "folder", help: "Reveal in Finder") {
                    NSWorkspace.shared.activateFileViewerSelecting([chrome.fileURL])
                }
                MokunToolbarButton(systemImage: "arrow.up.forward.app", help: "Open in Default App") {
                    NSWorkspace.shared.open(chrome.fileURL)
                }
            }
        }
        .padding(.leading, ShellTitlebarMetrics.sidebarToggleLeading)
        .padding(.trailing, 12)
        .frame(height: MainShellLayout.titlebarHeight)
        .background {
            Color.clear
                .contentShape(Rectangle())
                .gesture(WindowDragGesture())
        }
    }
}

/// Hosts the AppKit content view (web view, image view, PDF view) the
/// window manager built.
private struct ArtifactWindowContentHost: NSViewRepresentable {
    let view: NSView

    func makeNSView(context: Context) -> NSView { view }

    func updateNSView(_ nsView: NSView, context: Context) {}
}

struct ArtifactPreview: View {
    let artifact: InspectorArtifact

    @Environment(MokunAPIService.self) private var apiService
    @State private var textPreview: String?
    @State private var errorText: String?

    var body: some View {
        Group {
            switch artifact.kind {
            case .image:
                ArtifactImagePreview(url: artifact.url)
            case .pdf:
                PDFPreview(url: artifact.url)
                    .frame(height: 300)
                    .clipShape(RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous)
                            .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1)
                    )
            case .html:
                inlinePage
                    .frame(height: 300)
                    .clipShape(RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous)
                            .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1)
                    )
            case .text, .code:
                textPreviewView
            case .spreadsheet, .presentation, .document:
                OfficeDocumentPreview(artifact: artifact)
            case .folder, .unknown, .archive, .audio, .video, .data:
                MokunEmptyState(
                    systemImage: artifact.kind.icon,
                    title: .verbatim(artifact.displayName),
                    text: "Preview is not available for this file type."
                )
            }
        }
        .task(id: artifact.id) {
            await loadTextPreview()
        }
    }

    @ViewBuilder
    private var inlinePage: some View {
        if let context = ArtifactPageContext(api: apiService) {
            ArtifactPageView(path: artifact.path, context: context)
        } else {
            MokunEmptyState(systemImage: "macwindow", title: "Preview unavailable", text: "Mokun is not connected.")
        }
    }

    @ViewBuilder
    private var textPreviewView: some View {
        if let textPreview {
            ScrollView([.horizontal, .vertical], showsIndicators: true) {
                Text(textPreview)
                    .font(MokunType.mono(MokunType.badge))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .textSelection(.enabled)
                    .padding(10)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .frame(height: 260)
            .background(
                MokunTheme.panelMuted.opacity(MokunOpacity.dimmed),
                in: RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous)
            )
        } else if let errorText {
            MokunEmptyState(systemImage: "doc.text", title: "Preview unavailable", text: .verbatim(errorText))
        } else {
            InspectorLoadingState(text: String(localized: "Loading preview"))
        }
    }

    private func loadTextPreview() async {
        textPreview = nil
        errorText = nil
        guard artifact.kind == .text || artifact.kind == .code else { return }
        let url = artifact.url
        let result = await Task.detached(priority: .userInitiated) {
            Result { try ArtifactSourceText.preview(of: url, maxBytes: 60_000) }
        }.value
        guard !Task.isCancelled else { return }
        switch result {
        case .success(let text): textPreview = text
        case .failure(let error): errorText = error.localizedDescription
        }
    }
}

/// Word / Excel / PowerPoint: the runtime's paged PDF (the pages the model sees), inline.
private struct OfficeDocumentPreview: View {
    let artifact: InspectorArtifact

    @Environment(MokunAPIService.self) private var api
    @State private var loader = DocumentPreviewLoader()

    var body: some View {
        Group {
            switch loader.phase {
            case .idle, .loading:
                InspectorLoadingState(text: String(localized: "Rendering pages"))
            case .ready(let preview):
                VStack(alignment: .leading, spacing: 4) {
                    PDFPreview(url: preview.pdfURL)
                        .frame(height: 300)
                        .clipShape(RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous))
                        .overlay(
                            RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous)
                                .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1)
                        )
                    Text(DocumentPreviewLoader.caption(for: preview))
                        .font(MokunType.chrome(MokunType.badge, weight: .medium))
                        .foregroundStyle(MokunTheme.inkMuted)
                }
            case .failed(let message):
                MokunEmptyState(systemImage: artifact.kind.icon, title: .verbatim(artifact.displayName), text: .verbatim(message))
            }
        }
        .task(id: artifact.id) {
            loader.load(path: artifact.url.path, renderer: api)
        }
        .onDisappear { loader.cancelPendingWork() }
    }
}

private struct ArtifactImagePreview: View {
    let url: URL
    @State private var image: NSImage?
    @State private var failed = false

    var body: some View {
        Group {
            if let image {
                Image(nsImage: image)
                    .resizable()
                    .scaledToFit()
                    .frame(maxWidth: .infinity)
                    .frame(height: 260)
                    .background(
                        MokunTheme.panelMuted.opacity(MokunOpacity.dimmed),
                        in: RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous)
                    )
                    .clipShape(RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous)
                            .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1)
                    )
            } else if failed {
                MokunEmptyState(systemImage: "photo", title: "Image unavailable", text: "The preview could not be loaded.")
            } else {
                Color.clear.frame(height: 260)
            }
        }
        .task(id: url) {
            let loaded = NSImage(contentsOf: url)
            image = loaded
            failed = loaded == nil
        }
    }
}

private struct PDFPreview: NSViewRepresentable {
    let url: URL

    func makeNSView(context: Context) -> PDFView {
        let view = PDFView()
        view.autoScales = true
        view.displayMode = .singlePageContinuous
        view.displaysPageBreaks = true
        view.backgroundColor = .clear
        return view
    }

    func updateNSView(_ nsView: PDFView, context: Context) {
        if nsView.document?.documentURL != url {
            nsView.document = PDFDocument(url: url)
        }
    }
}

/// The whiteboard editor page in a web view: the runtime's editor page (not
/// the file) and the host side of the page's requests. Every other HTML page
/// is an `ArtifactPageView`.
struct WhiteboardHostView: NSViewRepresentable {
    let bridge: WhiteboardPreviewBridge
    var onLoadError: ((String?) -> Void)? = nil

    func makeCoordinator() -> Coordinator {
        Coordinator(onLoadError: onLoadError, bridge: bridge)
    }

    func makeNSView(context: Context) -> WhiteboardWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        ArtifactLinkTrust.install(in: configuration)
        let preferences = WKWebpagePreferences()
        preferences.allowsContentJavaScript = true
        configuration.defaultWebpagePreferences = preferences
        context.coordinator.networkGate.prepare(configuration)
        configuration.userContentController.addUserScript(WKUserScript(
            source: WhiteboardHostPolicy.themeScript(accent: WhiteboardPreviewBridge.accentHex()),
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        ))
        configuration.userContentController.addUserScript(WKUserScript(
            source: WhiteboardHostPolicy.labelsScript(hidePage: String(localized: "Hide from board")),
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        ))
        configuration.userContentController.add(context.coordinator, name: whiteboardHostChannel)
        let board = WhiteboardWebView(frame: .zero, configuration: configuration)
        context.coordinator.whiteboard.webView = board
        PendingWrites.register(board)
        board.wantsLayer = true
        board.layer?.backgroundColor = NSColor.clear.cgColor
        board.allowsMagnification = false
        board.navigationDelegate = context.coordinator
        board.uiDelegate = context.coordinator
        return board
    }

    func updateNSView(_ nsView: WhiteboardWebView, context: Context) {
        context.coordinator.onLoadError = onLoadError
        context.coordinator.bridge = bridge
        let board = context.coordinator.whiteboard
        if board.html != bridge.html || board.reloadToken != bridge.reloadToken {
            board.html = bridge.html
            board.reloadToken = bridge.reloadToken
            board.baseURL = bridge.baseURL
            context.coordinator.allowedRoot = bridge.baseURL?.path
            context.coordinator.networkGate.load(in: nsView) { [weak board] in
                board?.loadBoard()
            }
        }
        board.notify(token: bridge.notifyToken)
        board.notifyPages(token: bridge.pagesToken)
        board.focus(token: bridge.focusToken)
    }

    static func dismantleNSView(_ webView: WhiteboardWebView, coordinator: Coordinator) {
        // The web view and its message handler stay until the page has handed over what it holds.
        webView.callAsyncJavaScript(WhiteboardHostPolicy.flushScript, in: nil, in: .page) { _ in
            webView.configuration.userContentController.removeScriptMessageHandler(forName: whiteboardHostChannel)
        }
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
        var onLoadError: ((String?) -> Void)?
        var bridge: WhiteboardPreviewBridge
        /// Model-authored HTML: no load before the network rule list is installed.
        let networkGate = ArtifactNetworkGate()
        /// Folder the board loads from — the only file tree it may navigate in.
        var allowedRoot: String?
        /// Board page + host channel.
        let whiteboard = WhiteboardHostSession()

        init(onLoadError: ((String?) -> Void)?, bridge: WhiteboardPreviewBridge) {
            self.onLoadError = onLoadError
            self.bridge = bridge
            super.init()
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void
        ) {
            if WhiteboardHostPolicy.interceptsReload(
                navigationType: navigationAction.navigationType,
                hasBoard: whiteboard.html != nil
            ) {
                decisionHandler(.cancel)
                bridge.requestFreshPage()
                return
            }
            decisionHandler(ArtifactNavigationRouting.policy(for: navigationAction, allowedRoot: allowedRoot))
        }

        /// A crashed web content process leaves a blank view — load it again.
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            bridge.requestFreshPage()
        }

        func webView(
            _ webView: WKWebView,
            createWebViewWith configuration: WKWebViewConfiguration,
            for navigationAction: WKNavigationAction,
            windowFeatures: WKWindowFeatures
        ) -> WKWebView? {
            ArtifactNavigationRouting.newWindow(for: navigationAction)
        }

        /// "Import board…" is a file input.
        func webView(
            _ webView: WKWebView,
            runOpenPanelWith parameters: WKOpenPanelParameters,
            initiatedByFrame frame: WKFrameInfo,
            completionHandler: @escaping @MainActor @Sendable ([URL]?) -> Void
        ) {
            WebFilePanel.open(parameters, message: webView.title ?? "", for: webView, completion: completionHandler)
        }

        /// The editor asks before an import replaces the board.
        func webView(
            _ webView: WKWebView,
            runJavaScriptConfirmPanelWithMessage message: String,
            initiatedByFrame frame: WKFrameInfo,
            completionHandler: @escaping @MainActor @Sendable (Bool) -> Void
        ) {
            guard let present = bridge.presentDialog else { return completionHandler(false) }
            present(DesignPreviewDialog(kind: .confirm, message: message, pageTitle: webView.title ?? "") { accepted, _ in
                completionHandler(accepted)
            })
        }

        func userContentController(
            _ userContentController: WKUserContentController,
            didReceive message: WKScriptMessage
        ) {
            guard message.name == whiteboardHostChannel,
                  message.frameInfo.isMainFrame,
                  let request = WhiteboardHostRequest(body: message.body) else {
                return
            }
            if WhiteboardHostPolicy.needsUserGesture(request.type),
               !ArtifactLinkTrust.consumeActivation(in: message.webView) {
                whiteboard.reply(request.id, ["success": false, "error": "needs a user click"])
                return
            }
            let session = whiteboard
            bridge.handleRequest(request) { [weak session] result in
                session?.reply(request.id, result)
            }
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            onLoadError?(nil)
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            onLoadError?(error.localizedDescription)
        }

        func webView(
            _ webView: WKWebView,
            didFailProvisionalNavigation navigation: WKNavigation!,
            withError error: Error
        ) {
            onLoadError?(error.localizedDescription)
        }
    }
}

/// What the canvas wires into `WhiteboardHostView`: the editor page from the
/// runtime and the host side of the page's requests.
struct WhiteboardPreviewBridge {
    var html: String
    var baseURL: URL?
    /// Bumped to reload the page even when the HTML is unchanged.
    var reloadToken: Int = 0
    /// Bumped when the saved board changed on disk (the editor pulls + merges).
    var notifyToken: Int = 0
    /// Bumped when the pictures of the board's design pages went stale.
    var pagesToken: Int = 0
    /// Bumped when a page that covered the board has gone: the editor takes the keys back.
    var focusToken: Int = 0
    var handleRequest: (WhiteboardHostRequest, @escaping ([String: Any]) -> Void) -> Void
    /// Reload / crash: fetch a freshly rendered editor page.
    var requestFreshPage: () -> Void
    /// Shows the page's `confirm`; without a presenter it answers no.
    var presentDialog: ((DesignPreviewDialog) -> Void)? = nil

    /// Mokun's accent as `#rrggbb` for the editor chrome.
    @MainActor
    static func accentHex() -> String {
        guard let color = MokunTheme.nsAccent.usingColorSpace(.sRGB) else { return "#c27a36" }
        return String(
            format: "#%02x%02x%02x",
            Int((color.redComponent * 255).rounded()),
            Int((color.greenComponent * 255).rounded()),
            Int((color.blueComponent * 255).rounded())
        )
    }
}

enum ArtifactSourceText {
    static let maxBytes = 200_000

    static func load(from url: URL) -> String {
        guard let text = try? preview(of: url, maxBytes: maxBytes) else {
            return String(localized: "Could not read file.")
        }
        return text
    }

    /// The first `maxBytes` of the file as text, marked when cut.
    static func preview(of url: URL, maxBytes: Int) throws -> String {
        let data = try Data(contentsOf: url, options: .mappedIfSafe)
        return text(from: data, maxBytes: maxBytes)
    }

    /// The cut never lands inside a multibyte character: it backs up to the
    /// character's first byte, so a long UTF-8 file does not read as binary.
    static func text(from data: Data, maxBytes: Int) -> String {
        var cut = min(data.count, maxBytes)
        while cut > 0, cut < data.count, data[data.startIndex + cut] & 0xC0 == 0x80 { cut -= 1 }
        let sliced = data.prefix(cut)
        let raw = String(data: sliced, encoding: .utf8)
            ?? String(data: sliced, encoding: .ascii)
            ?? String(localized: "Binary file — cannot display as text.")
        return data.count > cut ? raw + "\n\n" + String(localized: "… truncated …") : raw
    }
}
