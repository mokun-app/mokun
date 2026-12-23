import AppKit
import SwiftUI
import WebKit

// Whiteboard canvas on the Mac: the shared editor core (a web page rendered by
// the runtime) in a webview, plus its host side — save/load through the
// runtime, send comments to the chat, exports next to the board, and a disk
// watcher that tells the page when Mokun changed the board.

/// What turns a whiteboard into the design's board: the host of its `page`
/// elements and three tokens — the pages' pictures went stale, the runtime
/// rewrote the file (the editor pulls it), a page that covered the board has
/// gone (the editor takes the keys back).
struct WhiteboardPagesBinding {
    let host: any WhiteboardPageHost
    var pagesToken = 0
    var boardToken = 0
    var focusToken = 0
}

struct WhiteboardCanvasBody: View {
    let sessionId: String?
    let artifact: InspectorArtifact
    /// Set for the design's board; the chat Canvas leaves it nil.
    var pages: WhiteboardPagesBinding?

    @Environment(ChatCanvasStore.self) private var canvasStore
    @Environment(MokunAPIService.self) private var apiService

    @State private var page: String?
    @State private var loadError: String?
    @State private var reloadToken = 0
    @State private var notifyToken = 0
    /// Board the current `page` belongs to — another board starts from the spinner.
    @State private var pageKey: String?
    /// Page refreshes the board asked for itself (failed load, "reload me").
    @State private var localReloadToken = 0
    /// The page's `confirm` / `alert`, waiting for the user.
    @State private var dialog: DesignPreviewDialog?

    /// Which page to render: session + board + every reload request. Keys the
    /// one structured load task, so a superseded load is cancelled and dropped.
    private struct PageRequest: Hashable {
        let sessionId: String?
        let path: String
        let storeReload: Int
        let localReload: Int
    }

    private var pageRequest: PageRequest {
        PageRequest(
            sessionId: sessionId,
            path: artifact.path,
            storeReload: canvasStore.reloadToken(for: sessionId),
            localReload: localReloadToken
        )
    }

    var body: some View {
        ZStack {
            MokunTheme.panelMuted
            // A page of the previous board leaves before it can be handed this board's host: what it
            // still saves on the way out belongs to its own file.
            if let page, pageKey == Self.boardKey(sessionId: sessionId, path: artifact.path) {
                WhiteboardHostView(
                    bridge: WhiteboardPreviewBridge(
                        html: page,
                        baseURL: artifact.url.deletingLastPathComponent(),
                        reloadToken: reloadToken,
                        notifyToken: notifyToken,
                        pagesToken: pages?.pagesToken ?? 0,
                        focusToken: pages?.focusToken ?? 0,
                        handleRequest: handle,
                        requestFreshPage: { localReloadToken &+= 1 },
                        presentDialog: { next in
                            dialog?.dismiss()
                            dialog = next
                        }
                    ),
                    onLoadError: { loadError = $0 }
                )
            } else {
                CanvasLoadingState(text: String(localized: "Opening board"))
            }
            if let loadError {
                VStack(spacing: 12) {
                    MokunEmptyState(systemImage: "exclamationmark.triangle", title: "Board failed to load", text: .verbatim(loadError))
                    Button("Reload board") { localReloadToken &+= 1 }
                        .buttonStyle(MokunPrimaryButtonStyle())
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(MokunTheme.windowBackground.opacity(MokunOpacity.nearSolid))
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .pageDialog(dialog) {
            let closing = dialog
            dialog = nil
            // After the button's own answer; Esc counts as Cancel.
            Task { @MainActor in closing?.dismiss() }
        }
        .onChange(of: pages?.boardToken) { _, _ in notifyToken += 1 }
        .task(id: pageRequest) {
            let request = pageRequest
            await loadPage(request)
            // Structured: the watcher ends with this view, a new board or a reload.
            for await _ in ArtifactFileWatcher().events(for: request.path) {
                notifyToken += 1
            }
        }
    }

    static func boardKey(sessionId: String?, path: String) -> String { "\(sessionId ?? "")|\(path)" }

    private func loadPage(_ request: PageRequest) async {
        let key = Self.boardKey(sessionId: request.sessionId, path: request.path)
        if pageKey != key {
            // Never keep showing (and saving into) the previous board.
            page = nil
            loadError = nil
            pageKey = key
        }
        let result = await apiService.renderWhiteboardEditor(path: request.path, sessionId: request.sessionId)
        // A newer request (other board / session / reload) owns the view now.
        guard !Task.isCancelled, pageKey == key else { return }
        guard let result else {
            loadError = String(localized: "Mokun could not open this board.")
            return
        }
        loadError = nil
        page = result.html
        reloadToken += 1
    }

    /// Host side of one page request; `reply` goes back to the page.
    private func handle(_ request: WhiteboardHostRequest, reply: @escaping ([String: Any]) -> Void) {
        let payload = request.payload
        Task {
            switch request.type {
            case "load":
                reply(await apiService.whiteboardAction("loadWhiteboard", params: ["path": artifact.path], sessionId: sessionId))
            case "save":
                var params: [String: Any] = ["path": artifact.path, "spec": payload["spec"] ?? [String: Any]()]
                if let base = payload["baseRevision"] as? String { params["baseRevision"] = base }
                reply(await apiService.whiteboardAction("saveWhiteboard", params: params, sessionId: sessionId))
            case "sendToChat":
                let text = payload["text"] as? String ?? ""
                let result = text.isEmpty ? nil : try? await apiService.sendMessage(text, sessionId: sessionId)
                reply(["success": result?.success == true || result?.queued == true])
            case "export":
                reply(await export(payload["file"] as? [String: Any] ?? [:]))
            case "pageThumbnail":
                let url = await pages?.host.pageThumbnail(page: payload["page"] as? String ?? "", device: payload["device"] as? String)
                reply(WhiteboardHostPolicy.pictureReply(url: url))
            case "focusPage":
                if let rect = WhiteboardHostPolicy.tileRect(payload["rect"]) {
                    pages?.host.focusPage(page: payload["page"] as? String ?? "", device: payload["device"] as? String, rect: rect)
                }
            case "hidePage":
                pages?.host.hidePage(page: payload["page"] as? String ?? "")
            case "openExternal":
                if let raw = payload["url"] as? String, let url = URL(string: raw) {
                    _ = ChatLinkOpenPolicy.open(url)
                }
            default:
                reply(["success": false, "error": "unknown request \(request.type)"])
            }
        }
    }

    /// Exports land next to the board (`exports/`) and are shown in Finder.
    private func export(_ file: [String: Any]) async -> [String: Any] {
        let raw = await apiService.whiteboardAction(
            "exportWhiteboard",
            params: [
                "path": artifact.path,
                "name": file["name"] as? String ?? "",
                "data": file["data"] as? String ?? "",
                "encoding": file["encoding"] as? String ?? "utf8"
            ],
            sessionId: sessionId
        )
        guard raw["success"] as? Bool == true, let absolute = raw["absolutePath"] as? String else {
            return ["success": false, "message": raw["error"] as? String ?? String(localized: "Export failed")]
        }
        NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: absolute)])
        return ["success": true, "message": String(localized: "Saved \(URL(fileURLWithPath: absolute).lastPathComponent) next to the board")]
    }
}
