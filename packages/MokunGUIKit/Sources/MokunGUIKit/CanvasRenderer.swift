import Foundation

/// Which renderer previews a file — the one table every way into a preview
/// asks (the Mac Canvas's file cards, overview, answer links and picker; the
/// Companion's file preview). Tauri resolves the same table
/// (`domain/canvas-renderer.ts`); both are pinned by
/// `contracts/canvas-renderers.json`. A file without a renderer opens in the
/// system app instead.
public enum CanvasRenderer: String, CaseIterable, Sendable {
    case html
    case markdown
    case image
    case pdf
    case office
    case table
    case notebook
    case audio
    case video
    case source

    /// Renderers chosen by extension; everything else the kind table files
    /// under text or code (plus `sourceExtras`) reads as `source`.
    public static let extensions: [CanvasRenderer: Set<String>] = [
        .html: ["html", "htm", "xhtml"],
        .markdown: ["md", "markdown"],
        .image: ["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "avif", "svg"],
        .pdf: ["pdf"],
        // The runtime's paged renderer (`OFFICE_RENDER_EXTENSIONS`); spreadsheets read as tables.
        .office: ["docx", "docm", "doc", "rtf", "odt", "pptx", "pptm", "ppt", "odp", "xlsm"],
        // The document plane's tables (`readTablePreview`).
        .table: ["csv", "tsv", "xlsx", "xls", "ods"],
        // Cells and outputs as the runtime reads them (`readNotebookPreview`).
        .notebook: ["ipynb"],
        // What both clients play (AVKit here, the webviews in Tauri).
        .audio: ["mp3", "m4a", "aac", "wav", "flac"],
        .video: ["mp4", "m4v", "mov"]
    ]

    public static let sourceExtras: Set<String> = ["json", "jsonl", "ndjson", "xml"]

    private static let byExtension: [String: CanvasRenderer] = {
        var table: [String: CanvasRenderer] = [:]
        for (renderer, extensions) in extensions {
            for ext in extensions { table[ext] = renderer }
        }
        return table
    }()

    public static func resolve(path: String) -> CanvasRenderer? {
        let ext = URL(fileURLWithPath: path).pathExtension.lowercased()
        guard !ext.isEmpty else { return nil }
        if let renderer = byExtension[ext] { return renderer }
        if sourceExtras.contains(ext) { return .source }
        switch ArtifactFileKind.forExtension(ext) {
        case .text, .code: return .source
        default: return nil
        }
    }

    public static func canOpen(path: String) -> Bool { resolve(path: path) != nil }

    /// Pages and markup the Canvas can also show as their source text.
    public static func offersSource(path: String) -> Bool {
        switch resolve(path: path) {
        case .html, .markdown: return true
        case .image: return URL(fileURLWithPath: path).pathExtension.lowercased() == "svg"
        default: return false
        }
    }
}
