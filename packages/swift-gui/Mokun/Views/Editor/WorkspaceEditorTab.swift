import MokunGUIKit
import Foundation

/// How a tab's file is presented.
enum WorkspaceEditorTabKind: Equatable {
    /// UTF-8 text in the code editor.
    case text
    /// Rendered image (PNG, JPEG, SVG, …); SVG can also switch to code.
    case image
    /// Shown by a Canvas renderer only (PDF, Office, spreadsheet, audio, video).
    case document
    /// Not decodable as text — offered to the external app instead.
    case binary
    /// Too large to load into the editor.
    case tooLarge
}

/// Code / side-by-side / rendered — only offered where a preview exists.
enum WorkspaceEditorViewMode: String, CaseIterable, Equatable {
    case code
    case split
    case preview

    var title: String {
        switch self {
        case .code: return String(localized: "Code")
        case .split: return String(localized: "Split")
        case .preview: return String(localized: "Preview")
        }
    }

    var systemImage: String {
        switch self {
        case .code: return "chevron.left.forwardslash.chevron.right"
        case .split: return "rectangle.split.2x1"
        case .preview: return "eye"
        }
    }
}

/// The tab's relation to the file on disk, refreshed from the runtime's
/// `workspaceFilesRevision`.
enum WorkspaceEditorDiskState: Equatable {
    case inSync
    /// Changed by someone else (usually the agent) while this buffer is dirty.
    case changedOnDisk
    /// Removed or moved away; the buffer is kept so nothing is lost.
    case deletedOnDisk
}

struct WorkspaceEditorTab: Identifiable, Equatable {
    /// Workspace this tab belongs to. Part of the identity: the same relative
    /// path exists in many projects, and a tab must never be saved into a
    /// workspace it was not opened from.
    let workspaceRoot: String
    var relativePath: String
    var fileName: String
    var content: String
    var savedContent: String
    var language: String
    var isLoading: Bool
    var loadError: String?
    var kind: WorkspaceEditorTabKind
    /// Modification date at load/save time — the baseline for detecting a
    /// concurrent write by the agent before we overwrite the file.
    var loadedModificationDate: Date?
    /// The file text as last read or written. A save sends it so a write that lands within the
    /// mtime tolerance is still a conflict; nil after "keep mine", which accepts the drift.
    var expectedDiskContent: String?
    var fileSize: Int?
    /// A preview tab (single click) is replaced by the next preview; editing,
    /// double-clicking or an explicit open pins it.
    var isPinned: Bool
    var viewMode: WorkspaceEditorViewMode
    var diskState: WorkspaceEditorDiskState
    var indentation: EditorTextCommands.Indentation
    var lineEnding: EditorTextCommands.LineEnding
    /// Last selection, restored when the tab becomes active again.
    var selection: NSRange

    var id: String { "\(workspaceRoot)\u{0000}\(relativePath)" }
    var isBinary: Bool { kind == .binary || kind == .tooLarge }
    var isDirty: Bool { kind == .text && content != savedContent }
    var isEditable: Bool { kind == .text && !isLoading && loadError == nil }

    /// The Canvas renderer that shows this file beside or instead of the code editor.
    var fileRenderer: CanvasRenderer? { Self.fileRenderer(for: relativePath) }

    static func fileRenderer(for path: String) -> CanvasRenderer? {
        guard let renderer = CanvasRenderer.resolve(path: path) else { return nil }
        return [.pdf, .office, .table, .notebook, .audio, .video].contains(renderer) ? renderer : nil
    }

    /// Text too: these open rendered and switch to code.
    private static let renderedText: Set<String> = ["csv", "tsv", "ipynb"]

    /// What a file is before it is read; a `.text` one may still turn out binary or too large.
    static func kind(for path: String) -> WorkspaceEditorTabKind {
        let ext = (path as NSString).pathExtension.lowercased()
        if WorkspaceFileTreeBuilder.isImageFile(path) { return ext == "svg" ? .text : .image }
        return fileRenderer(for: path) == nil || renderedText.contains(ext) ? .text : .document
    }

    /// Modes this file offers; a single mode means no switcher.
    var availableViewModes: [WorkspaceEditorViewMode] {
        if fileRenderer != nil { return Self.kind(for: relativePath) == .document ? [.preview] : [.preview, .code] }
        if WorkspaceFileTreeBuilder.isMarkdownFile(relativePath) { return [.code, .split, .preview] }
        if (relativePath as NSString).pathExtension.lowercased() == "svg" { return [.preview, .code] }
        return [.code]
    }

    var absolutePath: String? {
        WorkspaceFileTreeBuilder.absolutePath(
            workspaceRoot: workspaceRoot,
            relativePath: relativePath
        )
    }

    static func loading(
        workspaceRoot: String,
        relativePath: String,
        pinned: Bool
    ) -> WorkspaceEditorTab {
        let isImage = WorkspaceFileTreeBuilder.isImageFile(relativePath)
        let opensRendered = isImage || fileRenderer(for: relativePath) != nil
        return WorkspaceEditorTab(
            workspaceRoot: workspaceRoot,
            relativePath: relativePath,
            fileName: (relativePath as NSString).lastPathComponent,
            content: "",
            savedContent: "",
            language: WorkspaceFileTreeBuilder.language(for: relativePath),
            isLoading: true,
            loadError: nil,
            kind: isImage ? .image : .text,
            loadedModificationDate: nil,
            fileSize: nil,
            isPinned: pinned,
            viewMode: opensRendered ? .preview : .code,
            diskState: .inSync,
            indentation: .defaultSpaces,
            lineEnding: .lf,
            selection: NSRange(location: 0, length: 0)
        )
    }
}

/// Raised when the file on disk changed since the tab was loaded — the agent
/// wrote it while the user was editing. Overwriting would lose one of the two.
struct WorkspaceEditorConflict: LocalizedError {
    let fileName: String
    var errorDescription: String? {
        "\(fileName) changed on disk since you opened it. Reload to see the new "
            + "version — saving now would overwrite it."
    }
}
