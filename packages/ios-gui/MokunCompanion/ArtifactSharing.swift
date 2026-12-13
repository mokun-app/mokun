import SwiftUI
import UIKit

/// What an artefact can be shared as. The runtime renders an HTML page into a self-contained file on the Mac
/// (`GET /api/artifacts/<chat>/<ref>?export=<format>`), so a page is shared as that export, never as a bare HTML
/// file whose styles and images the receiver would not have. Any other file is shared as it is.
enum ArtifactShareFormat: Hashable {
    case file, page, pdf, image, slides

    /// The runtime's `export` query value; nil for the file as it is.
    var export: String? {
        switch self {
        case .file: return nil
        case .page: return "html"
        case .pdf: return "pdf"
        case .image: return "png"
        case .slides: return "pptx"
        }
    }

    var title: String {
        switch self {
        case .file: return String(localized: "Share file")
        case .page: return String(localized: "Share as web page")
        case .pdf: return String(localized: "Share as PDF")
        case .image: return String(localized: "Share as image")
        case .slides: return String(localized: "Share as slides")
        }
    }
}

/// Which formats an artefact offers, and what the shared file is called.
enum ArtifactSharePolicy {
    /// An export renders a page on the Mac; give it longer than a file download. @provenance design
    static let exportTimeout: TimeInterval = 180

    /// A page's formats: the self-contained page, PDF and a picture always, slides when the runtime lists them for
    /// the unit (`offered`, the unit's `exports`; nil for a chat file, whose listing carries none). Any other file
    /// is one item, as it is.
    static func formats(path: String, offered: [String]? = nil) -> [ArtifactShareFormat] {
        guard isPage(path) else { return [.file] }
        let slides = offered?.contains("pptx") == true
        return [.page, .pdf, .image] + (slides ? [.slides] : [])
    }

    static func isPage(_ path: String) -> Bool {
        ["html", "htm"].contains((path as NSString).pathExtension.lowercased())
    }

    /// The real name with the export's extension, so the share sheet shows what it is.
    static func fileName(for format: ArtifactShareFormat, original: String) -> String {
        let name = original.replacingOccurrences(of: "/", with: "_")
        guard let ext = format.fileExtension else { return name }
        let stem = (name as NSString).deletingPathExtension
        return (stem.isEmpty ? "artifact" : stem) + "." + ext
    }
}

extension ArtifactShareFormat {
    fileprivate var fileExtension: String? {
        switch self {
        case .file: return nil
        case .page: return "html"
        case .pdf: return "pdf"
        case .image: return "png"
        case .slides: return "pptx"
        }
    }
}

/// The artefact to share: a file of a chat (a design page is one, addressed through the chat that owns it).
struct ArtifactShareTarget: Equatable {
    let sessionId: String
    /// The chat-relative ref (`artifacts/…`, `library/…`).
    let path: String
    var offeredExports: [String]?

    var name: String { path.components(separatedBy: "/").last ?? path }
    var formats: [ArtifactShareFormat] { ArtifactSharePolicy.formats(path: path, offered: offeredExports) }
}

/// The one owner of "a shareable local file for this artefact": fetches it (or its export) through
/// `ArtifactFileDownloader`, then hands it to the system share sheet.
@MainActor
final class ArtifactSharer: ObservableObject {
    struct Item: Identifiable {
        let id = UUID()
        let url: URL
        /// The folder is ours (a fresh download), not a copy the viewer still shows.
        let ownsFolder: Bool
    }

    @Published private(set) var isPreparing = false
    @Published var item: Item?
    /// The runtime's own text when the file could not be made.
    @Published var failure: String?

    private var task: Task<Void, Never>?

    /// The viewer is going away: stop a download in flight and remove a fresh copy the sheet still holds.
    func cancel() {
        task?.cancel()
        task = nil
        if let item, item.ownsFolder { ArtifactFileDownloader.discard(item.url) }
        item = nil
    }

    /// `ready` is a local copy of the file as it is that the viewer already holds.
    func share(_ format: ArtifactShareFormat, of target: ArtifactShareTarget, api: CompanionAPI, ready: URL? = nil) {
        guard !isPreparing else { return }
        if format == .file, let ready {
            item = Item(url: ready, ownsFolder: false)
            return
        }
        isPreparing = true
        task = Task {
            defer { isPreparing = false }
            let request = format.export.map {
                api.artifactExportRequest(sessionId: target.sessionId, path: target.path, export: $0)
            } ?? api.artifactRequest(sessionId: target.sessionId, path: target.path)
            do {
                let url = try await ArtifactFileDownloader.download(
                    request: request, session: api.pinnedSession,
                    fileName: ArtifactSharePolicy.fileName(for: format, original: target.name))
                // The viewer went away while the file arrived: nobody will show it, so nobody would delete it.
                guard !Task.isCancelled else {
                    ArtifactFileDownloader.discard(url)
                    return
                }
                item = Item(url: url, ownsFolder: true)
            } catch is CancellationError {
                return
            } catch {
                failure = error.localizedDescription
            }
        }
    }
}

/// The share entries of one artefact: one "Share…" for a single format, else one item per format.
struct ArtifactShareButtons: View {
    let target: ArtifactShareTarget
    @ObservedObject var sharer: ArtifactSharer
    var ready: URL?
    @EnvironmentObject private var api: CompanionAPI

    var body: some View {
        let formats = target.formats
        ForEach(formats, id: \.self) { format in
            Button {
                Haptics.selection()
                sharer.share(format, of: target, api: api, ready: ready)
            } label: {
                Label(formats.count == 1 ? String(localized: "Share…") : format.title, systemImage: "square.and.arrow.up")
            }
        }
    }
}

/// The toolbar control: the share icon (a progress indicator while the file is made) opening those entries.
struct ArtifactShareMenu: View {
    let target: ArtifactShareTarget
    @ObservedObject var sharer: ArtifactSharer
    var ready: URL?

    var body: some View {
        if sharer.isPreparing {
            ProgressView().controlSize(.small)
        } else {
            Menu {
                ArtifactShareButtons(target: target, sharer: sharer, ready: ready)
            } label: {
                Image(systemName: "square.and.arrow.up")
            }
            .accessibilityLabel("Share \(target.name)")
        }
    }
}

extension View {
    /// Shows the share sheet and the failure of what `sharer` prepares.
    func artifactSharing(_ sharer: ArtifactSharer) -> some View {
        modifier(ArtifactSharingHost(sharer: sharer))
    }
}

private struct ArtifactSharingHost: ViewModifier {
    @ObservedObject var sharer: ArtifactSharer

    func body(content: Content) -> some View {
        content
            .onDisappear { sharer.cancel() }
            .sheet(item: $sharer.item) { shared in
                FileShareSheet(url: shared.url, deletesFolder: shared.ownsFolder) { sharer.item = nil }
                    .presentationDetents([.medium, .large])
            }
            .alert(
                "Couldn't share this file",
                isPresented: Binding(get: { sharer.failure != nil }, set: { if !$0 { sharer.failure = nil } })
            ) {
                Button("OK", role: .cancel) { sharer.failure = nil }
            } message: {
                Text(sharer.failure ?? "")
            }
    }
}

/// The system share sheet for one local file.
struct FileShareSheet: UIViewControllerRepresentable {
    let url: URL
    /// Remove the file's folder once the sheet is done (a fresh download, not a copy still on screen).
    let deletesFolder: Bool
    let finished: () -> Void

    func makeUIViewController(context: Context) -> UIActivityViewController {
        let controller = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        let folder = url.deletingLastPathComponent()
        let remove = deletesFolder
        controller.completionWithItemsHandler = { _, _, _, _ in
            if remove { try? FileManager.default.removeItem(at: folder) }
            finished()
        }
        return controller
    }

    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}
