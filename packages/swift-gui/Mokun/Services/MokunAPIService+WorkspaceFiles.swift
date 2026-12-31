import Foundation

// Explorer / editor IPC: saving a buffer, file operations, quick open, previews.
// Every mutation goes through the runtime: it owns the sandbox check and the
// checkpoint plane, which is what makes a GUI save, rename or delete undoable.

/// One quick-open hit. `positions` are UTF-16 offsets into `path` of the
/// characters the query matched (runtime-owned ranking).
struct WorkspaceFileSearchHit: Identifiable, Equatable, Sendable {
    let path: String
    let score: Double
    let positions: [Int]

    var id: String { path }
    var name: String { ExplorerTreeModel.name(of: path) }
    var directory: String { ExplorerTreeModel.parentPath(of: path) }
}

enum WorkspaceFileOperationKind: String, Sendable {
    case createFile
    case createFolder
    case rename
    case duplicate
    case delete
}

/// Which folder an explorer call reads or writes. The wire carries this enum,
/// never a path: the runtime resolves the chat's own copy and its working folder itself.
enum WorkspaceFileRoot: String, Sendable {
    case workspace
    case workingCopy = "working-copy"
    case workingFolder = "working-folder"
}

struct WorkspaceFileOperationResult: Equatable, Sendable {
    let success: Bool
    let error: String?
    /// The created / moved / duplicated path, or the deleted one.
    let path: String?
    /// Checkpoint run holding the undo entry (`revertCheckpointFile` + `path`).
    let runId: String?
    /// The path `revertCheckpointFile` takes, when it is not `path`.
    var undoPath: String? = nil
}

/// The explorer's runtime port. Injected so the store is testable without IPC.
@MainActor
protocol WorkspaceFileOperating: AnyObject {
    func workspaceFileOperation(
        _ kind: WorkspaceFileOperationKind,
        path: String,
        newPath: String?,
        content: String?,
        root: WorkspaceFileRoot
    ) async throws -> WorkspaceFileOperationResult
    func revertCheckpointFile(runId: String, path: String) async throws -> Bool
    func searchWorkspaceFiles(query: String, limit: Int, root: WorkspaceFileRoot) async throws -> [WorkspaceFileSearchHit]
}

extension MokunAPIService {
    /// How a file call names the folder the displayed chat works in.
    var chatFileRoot: WorkspaceFileRoot { scope.flatMap { $0.fileRoot(of: $0.filesRoot) } ?? .workspace }
}

extension MokunAPIService: WorkspaceFileOperating {
    func workspaceFileOperation(
        _ kind: WorkspaceFileOperationKind,
        path: String,
        newPath: String? = nil,
        content: String? = nil,
        root: WorkspaceFileRoot = .workspace
    ) async throws -> WorkspaceFileOperationResult {
        var params: [String: Any] = ["op": kind.rawValue, "path": path]
        if let newPath { params["newPath"] = newPath }
        if let content { params["content"] = content }
        if root != .workspace { params["root"] = root.rawValue }
        guard let result = try await performActionRaw(
            method: "workspaceFileOperation",
            params: params
        ) as? [String: Any] else {
            throw APIError.decodingError
        }
        return WorkspaceFileOperationResult(
            success: result["success"] as? Bool ?? false,
            error: result["error"] as? String,
            path: result["path"] as? String,
            runId: result["runId"] as? String,
            undoPath: result["undoPath"] as? String
        )
    }

    func searchWorkspaceFiles(
        query: String,
        limit: Int = 50,
        root: WorkspaceFileRoot = .workspace
    ) async throws -> [WorkspaceFileSearchHit] {
        var params: [String: Any] = ["query": query, "limit": limit]
        if root != .workspace { params["root"] = root.rawValue }
        guard let result = try await performActionRaw(
            method: "searchWorkspaceFiles",
            params: params
        ) as? [String: Any] else {
            throw APIError.decodingError
        }
        guard result["success"] as? Bool == true else {
            throw APIError.serverError(result["error"] as? String ?? String(localized: "Search failed"))
        }
        let rows = result["results"] as? [[String: Any]] ?? []
        return rows.compactMap { row in
            guard let path = row["path"] as? String else { return nil }
            return WorkspaceFileSearchHit(
                path: path,
                score: (row["score"] as? NSNumber)?.doubleValue ?? 0,
                positions: (row["positions"] as? [NSNumber])?.map(\.intValue) ?? []
            )
        }
    }
}

/// A paged PDF of a Word / Excel / PowerPoint file (runtime renderer chain —
/// the same pages the model's vision reads see).
struct DocumentPreviewPDF: Equatable, Sendable {
    let pdfURL: URL
    let engine: String
    let pages: Int?
}

/// The preview port. Injected so the loader is testable without IPC.
@MainActor
protocol DocumentPreviewRendering: AnyObject {
    func renderDocumentPreview(path: String) async throws -> DocumentPreviewPDF
}

extension MokunAPIService: DocumentPreviewRendering {
    func renderDocumentPreview(path: String) async throws -> DocumentPreviewPDF {
        guard let result = try await performActionRaw(
            method: "renderDocumentPreview",
            params: ["path": path]
        ) as? [String: Any] else {
            throw APIError.decodingError
        }
        guard result["success"] as? Bool == true, let pdfPath = result["pdfPath"] as? String else {
            throw APIError.serverError(result["error"] as? String ?? String(localized: "Preview failed"))
        }
        return DocumentPreviewPDF(
            pdfURL: URL(fileURLWithPath: pdfPath),
            engine: result["engine"] as? String ?? "",
            pages: result["pages"] as? Int
        )
    }
}

/// One table of a spreadsheet or delimited file — a sheet of a workbook, or
/// the whole CSV (runtime `readTablePreview`, read through the document plane).
struct TablePreview: Equatable, Sendable, Identifiable {
    var id: String { name }
    let name: String
    let columns: [String]
    let rows: [[String]]
    /// Data rows in the file; `rows` may stop earlier.
    let totalRows: Int
}

/// The table port. Injected so the Canvas table is testable without IPC.
@MainActor
protocol TablePreviewReading: AnyObject {
    func readTablePreview(path: String) async throws -> [TablePreview]
}

extension MokunAPIService: TablePreviewReading {
    func readTablePreview(path: String) async throws -> [TablePreview] {
        var params: [String: Any] = ["path": path]
        if let sessionId = displayedSessionId { params["sessionId"] = sessionId }
        guard let result = try await performActionRaw(method: "readTablePreview", params: params) as? [String: Any] else {
            throw APIError.decodingError
        }
        guard result["success"] as? Bool == true, let tables = result["tables"] as? [[String: Any]] else {
            throw APIError.serverError(result["error"] as? String ?? String(localized: "This file holds no table."))
        }
        return tables.map(Self.tablePreview(from:))
    }

    nonisolated static func tablePreview(from raw: [String: Any]) -> TablePreview {
        let rows = (raw["rows"] as? [[Any]] ?? []).map { $0.map(tableCellText) }
        return TablePreview(
            name: raw["name"] as? String ?? String(localized: "Table"),
            columns: raw["columns"] as? [String] ?? [],
            rows: rows,
            totalRows: raw["totalRows"] as? Int ?? rows.count
        )
    }

    /// JSON cells as the file showed them: whole numbers without ".0", empty for null.
    nonisolated static func tableCellText(_ value: Any) -> String {
        switch value {
        case let number as NSNumber where CFGetTypeID(number) == CFBooleanGetTypeID():
            return number.boolValue ? "TRUE" : "FALSE"
        case let number as NSNumber:
            let double = number.doubleValue
            if double.rounded() == double, abs(double) < 1e15 { return String(Int64(double)) }
            return number.stringValue
        case let text as String:
            return text
        default:
            return ""
        }
    }
}

/// What the agent changed in a file in this chat (runtime `fileChangePreview`):
/// a unified diff against the state before the newest run that touched it.
struct FileChangePreview: Equatable, Sendable {
    /// The run that made the change (the user's request it answered).
    let label: String
    let changedAt: Date?
    /// The run created the file — there is no earlier version.
    let created: Bool
    /// Office / PDF files compare as their extracted text.
    let comparedAsDocument: Bool
    let diff: String
    let additions: Int
    let deletions: Int
    let truncated: Bool
}

extension MokunAPIService {
    /// `runId`: what that checkpoint run changed, whatever later ones did to the file.
    func fileChangePreview(path: String, runId: String? = nil) async throws -> FileChangePreview {
        var params: [String: Any] = ["path": path]
        if let runId { params["runId"] = runId }
        if let sessionId = displayedSessionId { params["sessionId"] = sessionId }
        guard let result = try await performActionRaw(method: "fileChangePreview", params: params) as? [String: Any] else {
            throw APIError.decodingError
        }
        guard result["success"] as? Bool == true else {
            throw APIError.serverError(result["error"] as? String ?? String(localized: "No earlier version."))
        }
        return Self.fileChangePreview(from: result)
    }

    nonisolated static func fileChangePreview(from result: [String: Any]) -> FileChangePreview {
        FileChangePreview(
            label: result["label"] as? String ?? "",
            changedAt: (result["changedAt"] as? Double).map { Date(timeIntervalSince1970: $0 / 1000) },
            created: result["created"] as? Bool ?? false,
            comparedAsDocument: result["compared"] as? String == "document",
            diff: result["diff"] as? String ?? "",
            additions: result["additions"] as? Int ?? 0,
            deletions: result["deletions"] as? Int ?? 0,
            truncated: result["truncated"] as? Bool ?? false
        )
    }
}

/// A recording's transcript from the document cache (runtime
/// `readMediaTranscript` — opening a recording never starts a transcription).
struct MediaTranscript: Equatable, Sendable {
    struct Line: Equatable, Sendable {
        let seconds: Double
        let text: String
    }

    /// False: none in the cache yet.
    let available: Bool
    /// The folder is opted in — its recordings transcribe in the background.
    let folderTranscriptionOn: Bool
    let locale: String?
    let lines: [Line]
}

extension MokunAPIService {
    func readMediaTranscript(path: String) async throws -> MediaTranscript {
        var params: [String: Any] = ["path": path]
        if let sessionId = displayedSessionId { params["sessionId"] = sessionId }
        guard let result = try await performActionRaw(method: "readMediaTranscript", params: params) as? [String: Any] else {
            throw APIError.decodingError
        }
        guard result["success"] as? Bool == true else {
            throw APIError.serverError(result["error"] as? String ?? String(localized: "No transcript."))
        }
        return Self.mediaTranscript(from: result)
    }

    nonisolated static func mediaTranscript(from result: [String: Any]) -> MediaTranscript {
        let lines = (result["lines"] as? [[String: Any]] ?? []).compactMap { raw -> MediaTranscript.Line? in
            guard let seconds = (raw["seconds"] as? NSNumber)?.doubleValue, let text = raw["text"] as? String else {
                return nil
            }
            return MediaTranscript.Line(seconds: seconds, text: text)
        }
        return MediaTranscript(
            available: result["available"] as? Bool ?? false,
            folderTranscriptionOn: result["folderTranscriptionOn"] as? Bool ?? false,
            locale: result["locale"] as? String,
            lines: lines
        )
    }
}

extension MokunAPIService {
    /// Outcome of an editor save. `conflict` means the file changed on disk since
    /// it was loaded — the caller offers reload vs. overwrite rather than deciding.
    struct WorkspaceFileWriteResult {
        let success: Bool
        let conflict: Bool
        let error: String?
        let modifiedAtMs: Double?
    }

    /// Save an editor buffer through the runtime.
    ///
    /// Deliberately not a direct `String.write(toFile:)` from the GUI: the runtime
    /// side runs the sandbox check and `checkpointManager.recordBeforeWrite`, which
    /// is what makes a manual edit undoable via /rewind (AGENTS.md anti-patterns).
    /// `folder` is the one the file was opened from: a save never lands in another copy of it.
    func writeWorkspaceFile(
        path: String,
        in folder: String,
        content: String,
        expectedModifiedAtMs: Double?,
        expectedContent: String?,
        force: Bool
    ) async throws -> WorkspaceFileWriteResult {
        guard let root = scope?.fileRoot(of: folder) else {
            throw APIError.serverError(String(localized: "Open the chat this file belongs to, then save it."))
        }
        var params: [String: Any] = ["path": path, "content": content]
        if root != .workspace { params["root"] = root.rawValue }
        if let expectedModifiedAtMs { params["expectedModifiedAtMs"] = expectedModifiedAtMs }
        if let expectedContent { params["expectedContent"] = expectedContent }
        if force { params["force"] = true }
        guard let result = try await performActionRaw(
            method: "writeWorkspaceFile",
            params: params
        ) as? [String: Any] else {
            throw APIError.decodingError
        }
        return WorkspaceFileWriteResult(
            success: result["success"] as? Bool ?? false,
            conflict: result["conflict"] as? Bool ?? false,
            error: result["error"] as? String,
            modifiedAtMs: result["modifiedAtMs"] as? Double
        )
    }
}
