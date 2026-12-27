import Foundation
import Observation
import MokunGUIKit

/// An undo that would overwrite newer content of `changed`.
struct ChangedFileUndo {
    let file: TurnFilesChangedFile
    let changed: [String]
}

/// Diff-Apply plane (Option A): post-apply review — Undo via checkpoint, Open in Editor.
/// Pre-apply Accept/Reject stays deferred (Option B); do not invent parallel staging here.
@MainActor
@Observable
final class DiffApplyViewModel {
    var revertedPaths: Set<String> = []
    var pendingPath: String?
    var failure: String?
    /// The undo waits for an answer: something other than this chat wrote the files since.
    var asksAbout: ChangedFileUndo?
    var hydratedPreviews: [ToolDiffPreviewData] = []
    var hydrating = false

    /// Files undone per checkpoint run; a card rebuilt by a lazy list keeps showing them as undone.
    private static var revertedByRun: [String: Set<String>] = [:]

    private var hydrateAttempted = false
    private var undoTask: Task<Void, Never>?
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
        if let checkpointRunId, let known = Self.revertedByRun[checkpointRunId] {
            revertedPaths.formUnion(known)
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

    func undo(
        file: TurnFilesChangedFile,
        onChanged: ChangedFilesAnswer? = nil,
        apiService: MokunAPIService
    ) {
        guard let runId = checkpointRunId, !runId.isEmpty, pendingPath == nil else { return }
        pendingPath = file.path
        failure = nil
        undoTask = Task { [weak self] in
            let outcome = await apiService.undoCheckpointFile(runId: runId, path: file.path, onChanged: onChanged)
            guard let self else { return }
            switch outcome {
            case .done:
                self.revertedPaths.insert(file.path)
                Self.revertedByRun[runId, default: []].insert(file.path)
            case .asksAbout(let files):
                self.asksAbout = ChangedFileUndo(file: file, changed: files)
            case .failed(let refusal):
                self.failure = String(localized: "Couldn’t undo \(file.displayName): \(refusal)")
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
