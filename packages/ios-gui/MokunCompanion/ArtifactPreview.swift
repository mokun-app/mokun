import QuickLook
import MokunGUIKit
import SwiftUI
import UIKit

/// How the phone previews one deliverable, by the renderer table every client shares (`CanvasRenderer`).
///
/// Pages and SVG — anything that can carry script or remote references — stay in `ArtifactWebView`, which
/// loads over the HTTP route so WebKit enforces the runtime's artifact CSP. Markdown renders natively like an
/// answer in the chat, text and source in a monospaced text view. Everything else goes to QuickLook: documents,
/// pictures, tables, recordings (native paging, zoom, playback), and a file it cannot show as a file card
/// beside the share button — the phone's stand-in for the Mac's system app.
enum ArtifactPreviewKind: Equatable {
    case web
    case quickLook
    case markdown
    case text

    static func forPath(_ path: String) -> ArtifactPreviewKind {
        switch CanvasRenderer.resolve(path: path) {
        case .html: return .web
        case .image: return (path as NSString).pathExtension.lowercased() == "svg" ? .web : .quickLook
        case .markdown: return .markdown
        case .source, .notebook: return .text
        case .pdf, .office, .table, .audio, .video, nil: return .quickLook
        }
    }

    /// Every kind but a page reads a downloaded copy; the web view streams the page route.
    var readsLocalCopy: Bool { self != .web }

    /// Markdown and text show the copy's characters.
    var readsText: Bool { self == .markdown || self == .text }
}

/// Fetches a deliverable over the authorized artifacts route into a private
/// temp folder, so it can be shared or handed to QuickLook.
enum ArtifactFileDownloader {
    enum Failure: LocalizedError {
        case badRequest
        case http(Int)
        /// The runtime's own text for why it could not make the file.
        case refused(String)

        var errorDescription: String? {
            switch self {
            case .badRequest: return String(localized: "Not connected to your \(HostKind.current.name).")
            case .http(let status): return String(localized: "Your \(HostKind.current.name) answered with HTTP \(status).")
            case .refused(let text): return text
            }
        }

        /// The failure of a non-200 answer: the route's `{ "error": "…" }` text when it gave one, else the status.
        static func of(status: Int, body: Data?) -> Failure {
            struct Reply: Decodable { let error: String? }
            let text = body.flatMap { try? JSONDecoder().decode(Reply.self, from: $0) }?.error?
                .trimmingCharacters(in: .whitespacesAndNewlines)
            return text.flatMap { $0.isEmpty ? nil : Failure.refused($0) } ?? .http(status)
        }
    }

    static func download(request: URLRequest?, session: URLSession, fileName: String) async throws -> URL {
        guard let request else { throw Failure.badRequest }
        let (tempURL, response) = try await session.download(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200 else {
            let body = try? Data(contentsOf: tempURL, options: .mappedIfSafe)
            try? FileManager.default.removeItem(at: tempURL)
            let head: Data? = body.map { $0.prefix(4_096) }
            throw Failure.of(status: status, body: head)
        }
        let destination = try destination(for: fileName)
        try FileManager.default.moveItem(at: tempURL, to: destination)
        return destination
    }

    /// Bytes that came another way (a repo file of a code chat), as the same kind of local copy.
    static func store(_ data: Data, fileName: String) throws -> URL {
        let destination = try destination(for: fileName)
        try data.write(to: destination)
        return destination
    }

    /// A fresh folder per copy, the file under its real name: the share sheet and QuickLook key off it.
    private static func destination(for fileName: String) throws -> URL {
        let folder = FileManager.default.temporaryDirectory
            .appendingPathComponent("artifact-preview", isDirectory: true)
            .appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let safeName = fileName.replacingOccurrences(of: "/", with: "_")
        return folder.appendingPathComponent(safeName.isEmpty ? "artifact" : safeName)
    }

    static func discard(_ url: URL?) {
        guard let url else { return }
        try? FileManager.default.removeItem(at: url.deletingLastPathComponent())
    }
}

/// One deliverable: QuickLook, native markdown or text, or the CSP-bound web view, plus a share button.
/// A link inside a markdown file opens the file it names on top, resolved against that file's folder.
struct ArtifactDetailView: View {
    let sessionId: String
    let entry: ArtifactEntry
    @EnvironmentObject var api: CompanionAPI
    @AppStorage(CompanionPreferenceKey.chatTextSize) private var chatProseSize: Double = ChatTextSize.standard
    @State private var localURL: URL?
    @State private var text: String?
    @State private var linked: ArtifactEntry?
    @State private var loadError: String?
    @StateObject private var sharer = ArtifactSharer()

    private var kind: ArtifactPreviewKind { ArtifactPreviewKind.forPath(entry.path) }

    var body: some View {
        content
            .navigationTitle(entry.name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .primaryAction) { shareButton }
            }
            .artifactSharing(sharer)
            .pageViewerCover(item: $linked) { ArtifactDetailView(sessionId: sessionId, entry: $0) }
            .task { await load() }
            .onDisappear {
                // The share sheet may still hold this copy; it closes first. `.task` re-downloads if the view comes back.
                sharer.cancel()
                ArtifactFileDownloader.discard(localURL)
                localURL = nil
            }
    }

    @ViewBuilder
    private var content: some View {
        switch kind {
        case .web:
            // Through the page route like the Mac's inspector: the page's own styles, scripts and images
            // need the token too.
            if let page = DesignPreviewRoute.pageURL(sessionId: sessionId, ref: entry.path) {
                ArtifactWebView(
                    request: DesignPreviewSchemeHandler.pageRequest(page),
                    transport: api.pageTransport(for: page)
                )
                    .ignoresSafeArea(edges: .bottom)
            }
        case .quickLook, .markdown, .text:
            if kind == .markdown, let text {
                markdownPage(text)
            } else if kind == .text, let text {
                ArtifactTextView(text: text)
                    .ignoresSafeArea(edges: .bottom)
            } else if kind == .quickLook, let localURL {
                QuickLookPreview(url: localURL)
                    .ignoresSafeArea(edges: .bottom)
            } else if let loadError {
                CompanionEmptyState(
                    title: Text("Couldn't load \(entry.name)"), systemImage: "exclamationmark.triangle",
                    message: Text(loadError)
                ) {
                    Button("Retry") { Task { await load() } }
                        .buttonStyle(.companionProminent)
                }
            } else {
                ProgressView()
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
    }

    private func markdownPage(_ source: String) -> some View {
        let folder = ChatFileLink.folder(of: entry.path)
        return ScrollView {
            MarkdownView(text: source, proseSize: CGFloat(chatProseSize))
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(CompanionSpace.s20)
        }
        .background(CompanionTheme.windowBackground)
        .environment(\.chatFileContext, api.chatFileContext(sessionId: sessionId, base: folder))
        .environment(\.openURL, OpenURLAction { url in
            guard let ref = ChatFileLink.ref(for: url, base: folder) else { return .systemAction }
            linked = ArtifactEntry(ref: ref)
            return .handled
        })
    }

    /// A page shares as the runtime's export; a file shares as the copy this view already downloaded.
    @ViewBuilder
    private var shareButton: some View {
        let target = ArtifactShareTarget(sessionId: sessionId, path: entry.path)
        if kind.readsLocalCopy && localURL == nil && loadError == nil {
            ProgressView().controlSize(.small)
        } else if kind.readsLocalCopy && localURL == nil {
            EmptyView()
        } else {
            ArtifactShareMenu(target: target, sharer: sharer, ready: localURL)
        }
    }

    private func load() async {
        guard kind.readsLocalCopy else { return }
        loadError = nil
        do {
            let url = try await api.chatFileCopy(sessionId: sessionId, ref: entry.path, fileName: entry.name)
            guard !Task.isCancelled else {
                ArtifactFileDownloader.discard(url)
                return
            }
            if kind.readsText {
                // Lossy decode: one stray byte must not blank the whole document.
                let data = try Data(contentsOf: url)
                text = String(decoding: data, as: UTF8.self)
            }
            ArtifactFileDownloader.discard(localURL)
            localURL = url
        } catch is CancellationError {
            return
        } catch {
            loadError = error.localizedDescription
        }
    }
}

/// `QLPreviewController` for one local file.
struct QuickLookPreview: UIViewControllerRepresentable {
    let url: URL

    func makeCoordinator() -> Coordinator { Coordinator(url: url) }

    func makeUIViewController(context: Context) -> QLPreviewController {
        let controller = QLPreviewController()
        controller.dataSource = context.coordinator
        return controller
    }

    func updateUIViewController(_ controller: QLPreviewController, context: Context) {
        guard context.coordinator.url != url else { return }
        context.coordinator.url = url
        controller.reloadData()
    }

    @MainActor
    final class Coordinator: NSObject, QLPreviewControllerDataSource {
        var url: URL

        init(url: URL) { self.url = url }

        func numberOfPreviewItems(in controller: QLPreviewController) -> Int { 1 }

        func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> any QLPreviewItem {
            url as NSURL
        }
    }
}
