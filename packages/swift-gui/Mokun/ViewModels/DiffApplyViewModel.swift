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

/// What the runtime says is no longer on disk of a run's changes.
struct UndoneRunFiles: Equatable {
    /// Undone here; Redo puts these back.
    var paths: Set<String>
    /// Back in an older state without this run's undo, so nothing can put them back.
    var discarded: Set<String>
    /// Those of the discarded whose change lies on git's stash.
    var stashed: Set<String> = []
}

/// Files undone or discarded per checkpoint run, for every card and review of that run.
@MainActor
@Observable
final class UndoneFiles {
    static let shared = UndoneFiles()

    private var byRun: [String: UndoneRunFiles] = [:]
    /// Moves with every discard: the cards ask again which of their files are gone.
    private(set) var discards = 0

    subscript(run: String?) -> Set<String> {
        get { run.flatMap { byRun[$0]?.paths } ?? [] }
        set { if let run { byRun[run, default: UndoneRunFiles(paths: [], discarded: [])].paths = newValue } }
    }

    func discarded(of run: String?) -> Set<String> { run.flatMap { byRun[$0]?.discarded } ?? [] }

    func stashed(of run: String?) -> Set<String> { run.flatMap { byRun[$0]?.stashed } ?? [] }

    func noteDiscard() { discards += 1 }

    /// The runtime's answer: its undone files join those undone here since it was asked.
    func load(_ files: UndoneRunFiles, of run: String) {
        let next = UndoneRunFiles(paths: self[run].union(files.paths), discarded: files.discarded, stashed: files.stashed)
        if byRun[run] != next { byRun[run] = next }
    }
}

/// Diff-Apply plane (Option A): post-apply review — Undo and Redo via checkpoint, Open in Editor.
/// Pre-apply Accept/Reject stays deferred (Option B); do not invent parallel staging here.
@MainActor
@Observable
final class DiffApplyViewModel {
    /// The files whose change is no longer on disk.
    var revertedPaths: Set<String> { UndoneFiles.shared[checkpointRunId].union(discardedPaths) }
    /// Those of them Redo cannot put back.
    var discardedPaths: Set<String> { UndoneFiles.shared.discarded(of: checkpointRunId) }
    /// Those of the discarded whose change lies on git's stash.
    var stashedPaths: Set<String> { UndoneFiles.shared.stashed(of: checkpointRunId) }
    func stateOfGone(_ path: String) -> String {
        stashedPaths.contains(path) ? String(localized: "Stashed") : String(localized: "Undone")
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

    /// What the runtime knows as undone or discarded, so a review opened after a restart offers Redo again.
    func loadUndoneFiles(apiService: MokunAPIService) async {
        guard let runId = checkpointRunId, !runId.isEmpty,
              let files = await apiService.undoneCheckpointFiles(runId: runId) else { return }
        UndoneFiles.shared.load(files, of: runId)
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

    /// What the run did to each of `files`; the write steps' own diffs fill in for one it kept no
    /// earlier state of.
    func hydrateDiffsIfNeeded(of files: [TurnFilesChangedFile], apiService: MokunAPIService) {
        guard !hydrateAttempted else { return }
        hydrateAttempted = true
        if !seedPreviews.isEmpty {
            hydratedPreviews = seedPreviews
        }
        guard hasCheckpoint || !hydrationSources.isEmpty else { return }
        guard let sessionId = apiService.displayedSessionId, !sessionId.isEmpty else { return }

        hydrating = true
        hydrateTask?.cancel()
        hydrateTask = Task { [weak self] in
            guard let self else { return }
            let ofRun = await self.runPreviews(of: files, apiService: apiService)
            let told = Set(ofRun.map(\.path))
            let everyFileTold = files.allSatisfy { told.contains($0.path) }
            var ofSteps: [ToolDiffPreviewData] = []
            for source in everyFileTold ? [] : self.hydrationSources {
                guard !Task.isCancelled else { return }
                guard let details = try? await apiService.fetchMessageDetails(
                    sessionId: sessionId,
                    messageId: source.messageId
                ) else { continue }
                ofSteps += ToolDiffPreviewData.parseAll(
                    toolName: source.toolName,
                    text: details.text ?? "",
                    structuredDiff: details.diff
                ).map { $0.ofStep(source.messageId) }
            }
            guard !Task.isCancelled else { return }
            self.hydratedPreviews = DiffApplyPlane.previews(ofRun: ofRun, ofSteps: ofSteps, seeds: self.seedPreviews)
            self.hydrating = false
        }
    }

    private func runPreviews(of files: [TurnFilesChangedFile], apiService: MokunAPIService) async -> [ToolDiffPreviewData] {
        guard hasCheckpoint, let runId = checkpointRunId else { return [] }
        var found: [ToolDiffPreviewData] = []
        for file in files {
            guard !Task.isCancelled else { return found }
            guard let change = try? await apiService.fileChangePreview(path: file.path, runId: runId),
                  let parsed = ToolDiffPreviewData.parse(toolName: nil, text: "", structuredDiff: change.diff)
            else { continue }
            found.append(ToolDiffPreviewData(id: "\(file.path)-\(parsed.id)", path: file.path, hunks: parsed.hunks))
        }
        return found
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

extension ToolDiffPreviewData {
    /// The same change twice in one answer is two entries of its list.
    func ofStep(_ messageId: String) -> ToolDiffPreviewData {
        ToolDiffPreviewData(id: "\(messageId)-\(id)", path: path, hunks: hunks)
    }
}

/// Pure Diff-Apply helpers — testable without IPC.
enum DiffApplyPlane {
    /// What to show of each file: its net change, else every write step's, else what the transcript held.
    static func previews(
        ofRun: [ToolDiffPreviewData],
        ofSteps: [ToolDiffPreviewData],
        seeds: [ToolDiffPreviewData]
    ) -> [ToolDiffPreviewData] {
        var shown = ofRun
        for source in [ofSteps, seeds] {
            let told = Set(shown.map(\.path))
            shown += source.filter { !told.contains($0.path) }
        }
        return shown
    }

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

    /// `stashedCount`: of the reverted files, those whose change lies on git's stash.
    static func headerTitle(
        visibleCount: Int,
        revertedCount: Int,
        stashedCount: Int = 0
    ) -> String {
        guard visibleCount > 0 || revertedCount == 0 else {
            let state = stashedCount == revertedCount ? String(localized: "Stashed") : String(localized: "Undone")
            return String(localized: "\(revertedCount) files changed") + " · " + state
        }
        let base = String(localized: "\(visibleCount) files changed")
        return revertedCount == 0 ? base : "\(base) · " + String(localized: "\(revertedCount) undone")
    }
}
