import Foundation
import Observation
import MokunGUIKit

/// The two ways to put one file of a run back.
enum ChangedFileMove {
    case undo, redo
}

/// An undo or redo that would overwrite newer content of `changed`.
struct ChangedFileQuestion {
    let move: ChangedFileMove
    let file: TurnFilesChangedFile
    let changed: [String]
}

/// Files undone per checkpoint run, for every card and review of that run.
@MainActor
@Observable
final class UndoneFiles {
    static let shared = UndoneFiles()

    private var byRun: [String: Set<String>] = [:]

    subscript(run: String?) -> Set<String> {
        get { run.flatMap { byRun[$0] } ?? [] }
        set { if let run { byRun[run] = newValue } }
    }
}

/// Diff-Apply plane (Option A): post-apply review — Undo and Redo via checkpoint, Open in Editor.
/// Pre-apply Accept/Reject stays deferred (Option B); do not invent parallel staging here.
@MainActor
@Observable
final class DiffApplyViewModel {
    var revertedPaths: Set<String> {
        get { UndoneFiles.shared[checkpointRunId] }
        set { UndoneFiles.shared[checkpointRunId] = newValue }
    }
    var pendingPath: String?
    var failure: String?
    /// Waits for an answer: something other than this chat wrote the files since.
    var asksAbout: ChangedFileQuestion?
    var hydratedPreviews: [ToolDiffPreviewData] = []
    var hydrating = false

    private var hydrateAttempted = false
    private var moveTask: Task<Void, Never>?
    private var hydrateTask: Task<Void, Never>?

    private(set) var checkpointRunId: String?
    private var seedPreviews: [ToolDiffPreviewData] = []
    private var hydrationSources: [DiffStatsPlane.HydrationSource] = []

    func configure(
        checkpointRunId: String?,
        seedPreviews: [ToolDiffPreviewData],
        hydrationSources: [DiffStatsPlane.HydrationSource]
    ) {
        self.checkpointRunId = checkpointRunId
        self.seedPreviews = seedPreviews
        self.hydrationSources = hydrationSources
        if !hydrateAttempted || hydratedPreviews.isEmpty {
            hydratedPreviews = seedPreviews
        }
    }

    var hasCheckpoint: Bool {
        !(checkpointRunId?.isEmpty ?? true)
    }

    var diffPreviews: [ToolDiffPreviewData] {
        hydratedPreviews.isEmpty ? seedPreviews : hydratedPreviews
    }

    /// An undo already sent to the runtime is not cancelled — dropping its answer
    /// would leave a reverted file listed as changed.
    func cancelPendingWork() {
        hydrateTask?.cancel()
        hydrateTask = nil
        if hydrating {
            hydrating = false
            hydrateAttempted = false
        }
    }

    func visibleFiles(in summary: TurnFilesChangedSummary) -> [TurnFilesChangedFile] {
        DiffApplyPlane.visibleFiles(summary: summary, revertedPaths: revertedPaths)
    }

    func previews(for path: String) -> [ToolDiffPreviewData] {
        diffPreviews.filter { $0.path == path }
    }

    /// What the runtime still knows as undone, so a review opened after a restart offers Redo again.
    func loadUndoneFiles(apiService: MokunAPIService) async {
        guard let runId = checkpointRunId, !runId.isEmpty,
              let paths = await apiService.undoneCheckpointFiles(runId: runId) else { return }
        UndoneFiles.shared[runId].formUnion(paths)
    }

    func put(
        _ move: ChangedFileMove,
        file: TurnFilesChangedFile,
        onChanged: ChangedFilesAnswer? = nil,
        apiService: MokunAPIService
    ) {
        guard let runId = checkpointRunId, !runId.isEmpty, pendingPath == nil else { return }
        pendingPath = file.path
        failure = nil
        moveTask = Task { [weak self] in
            let outcome = switch move {
            case .undo: await apiService.undoCheckpointFile(runId: runId, path: file.path, onChanged: onChanged)
            case .redo: await apiService.redoCheckpointFile(runId: runId, path: file.path, onChanged: onChanged)
            }
            guard let self else { return }
            switch outcome {
            case .done:
                switch move {
                case .undo: UndoneFiles.shared[runId].insert(file.path)
                case .redo: UndoneFiles.shared[runId].remove(file.path)
                }
            case .asksAbout(let files):
                self.asksAbout = ChangedFileQuestion(move: move, file: file, changed: files)
            case .failed(let refusal):
                self.failure = switch move {
                case .undo: String(localized: "Couldn’t undo \(file.displayName): \(refusal)")
                case .redo: String(localized: "Couldn’t redo \(file.displayName): \(refusal)")
                }
            }
            self.pendingPath = nil
        }
    }

    func hydrateDiffsIfNeeded(apiService: MokunAPIService) {
        guard !hydrateAttempted else { return }
        hydrateAttempted = true
        if !seedPreviews.isEmpty {
            hydratedPreviews = seedPreviews
        }
        guard !hydrationSources.isEmpty else { return }
        guard let sessionId = apiService.displayedSessionId, !sessionId.isEmpty else { return }

        hydrating = true
        hydrateTask?.cancel()
        hydrateTask = Task { [weak self] in
            guard let self else { return }
            var seen = Set(self.hydratedPreviews.map(\.path))
            var collected = self.hydratedPreviews
            for source in self.hydrationSources {
                guard !Task.isCancelled else { return }
                guard let details = try? await apiService.fetchMessageDetails(
                    sessionId: sessionId,
                    messageId: source.messageId
                ) else { continue }
                for preview in ToolDiffPreviewData.parseAll(
                    toolName: source.toolName,
                    text: details.text ?? "",
                    structuredDiff: details.diff
                ) where seen.insert(preview.path).inserted {
                    collected.append(preview)
                }
            }
            guard !Task.isCancelled else { return }
            self.hydratedPreviews = collected
            self.hydrating = false
        }
    }

    /// Opens a changed file in the workspace editor. Returns false when path/workspace is unusable.
    @discardableResult
    func openInEditor(
        filePath: String,
        workspaceRoot: String?,
        editorStore: WorkspaceEditorStore
    ) -> Bool {
        guard let relative = DiffApplyPlane.relativePathForEditor(
            filePath: filePath,
            workspaceRoot: workspaceRoot
        ),
            let root = workspaceRoot?.trimmingCharacters(in: .whitespacesAndNewlines),
            !root.isEmpty
        else {
            failure = String(localized: "Couldn’t open that file in the editor.")
            return false
        }
        editorStore.openFile(workspaceRoot: root, relativePath: relative)
        return true
    }
}

/// Pure Diff-Apply helpers — testable without IPC.
enum DiffApplyPlane {
    static func visibleFiles(
        summary: TurnFilesChangedSummary,
        revertedPaths: Set<String>
    ) -> [TurnFilesChangedFile] {
        summary.files.filter { !revertedPaths.contains($0.path) }
    }

    /// Wire paths are usually workspace-relative; tolerate absolute paths under the root.
    static func relativePathForEditor(filePath: String, workspaceRoot: String?) -> String? {
        let path = filePath.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !path.isEmpty else { return nil }
        guard let root = workspaceRoot?.trimmingCharacters(in: .whitespacesAndNewlines), !root.isEmpty else {
            return path.hasPrefix("/") ? nil : path
        }
        let normalizedRoot = (root as NSString).standardizingPath
        let normalizedPath = (path as NSString).standardizingPath
        if normalizedPath == normalizedRoot { return nil }
        if normalizedPath.hasPrefix(normalizedRoot + "/") {
            return String(normalizedPath.dropFirst(normalizedRoot.count + 1))
        }
        if path.hasPrefix("/") { return nil }
        return path
    }

    static func headerTitle(
        visibleCount: Int,
        revertedCount: Int
    ) -> String {
        let base = String(localized: "\(visibleCount) files changed")
        return revertedCount == 0 ? base : "\(base) · " + String(localized: "\(revertedCount) undone")
    }
}
