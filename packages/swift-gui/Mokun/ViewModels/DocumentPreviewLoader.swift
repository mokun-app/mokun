import Foundation
import Observation

/// Loads the runtime's paged PDF for an Office file shown in the inspector.
@MainActor
@Observable
final class DocumentPreviewLoader {
    enum Phase: Equatable {
        case idle
        case loading
        case ready(DocumentPreviewPDF)
        case failed(String)
    }

    private(set) var phase: Phase = .idle
    private var task: Task<Void, Never>?

    func load(path: String, renderer: DocumentPreviewRendering) {
        task?.cancel()
        phase = .loading
        task = Task { [weak self] in
            do {
                let preview = try await renderer.renderDocumentPreview(path: path)
                guard !Task.isCancelled else { return }
                self?.phase = .ready(preview)
            } catch APIError.serverError(let message) {
                // The runtime's sentence is already user-facing ("No renderer for this file here …").
                guard !Task.isCancelled else { return }
                self?.phase = .failed(message)
            } catch {
                guard !Task.isCancelled else { return }
                self?.phase = .failed(error.localizedDescription)
            }
        }
    }

    func cancelPendingWork() {
        task?.cancel()
        task = nil
    }

    /// "3 pages · Quick Look" — which renderer drew the pages, in plain words.
    nonisolated static func caption(for preview: DocumentPreviewPDF) -> String {
        let engine: String
        switch preview.engine {
        case "quicklook": engine = "Quick Look"
        case "libreoffice": engine = "LibreOffice"
        case "twin": engine = String(localized: "Mokun layout")
        default: engine = preview.engine
        }
        var parts: [String] = []
        if let pages = preview.pages { parts.append(String(localized: "\(pages) pages")) }
        if !engine.isEmpty { parts.append(engine) }
        return parts.joined(separator: " · ")
    }
}
