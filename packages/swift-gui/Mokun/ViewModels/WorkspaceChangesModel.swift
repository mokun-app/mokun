import Foundation
import MokunGUIKit
import Observation

/// One uncommitted file of the working tree.
struct DiffFile: Identifiable, Hashable {
    let id: String
    let path: String
    let status: String
    let patch: String
    /// Each hunk as the runtime takes it back, in the order `preview` shows them.
    let hunkPatches: [String]
    /// The patch as the diff views draw it; nil without text to show.
    let preview: ToolDiffPreviewData?
    let insertions: Int
    let deletions: Int
    let isUntracked: Bool

    var fileName: String { URL(fileURLWithPath: path).lastPathComponent }

    /// The folder part of the path; nil for a file at the project root, where the name says it all.
    var folder: String? { (path as NSString).deletingLastPathComponent.nilIfEmpty }
}

extension DiffFile {
    init(_ dto: MokunAPIService.WorkspaceDiffFileDTO) {
        self.init(
            id: dto.id,
            path: dto.path,
            status: dto.status,
            patch: dto.patch,
            hunkPatches: dto.hunks.map { ([$0.header] + $0.lines.map(\.raw)).joined(separator: "\n") + "\n" },
            preview: ToolDiffPreviewData.parse(toolName: dto.path, text: "", structuredDiff: dto.patch),
            insertions: dto.insertions,
            deletions: dto.deletions,
            isUntracked: dto.isUntracked
        )
    }
}

enum DiffDiscardRequest: Identifiable {
    case file(DiffFile)
    case hunk(file: DiffFile, index: Int)

    var id: String {
        switch self {
        case .file(let file): "file-\(file.id)"
        case .hunk(let file, let index): "hunk-\(file.id)-\(index)"
        }
    }

    var message: String {
        switch self {
        case .file(let file) where file.isUntracked:
            String(localized: "\(file.path) is new and in no commit. It will be deleted, and you cannot get it back.")
        case .file(let file): String(localized: "This will discard local changes in \(file.path).")
        case .hunk(let file, _): String(localized: "This will reverse this hunk in \(file.path).")
        }
    }
}

/// The open project's uncommitted files, read once for every place that shows them: the inspector's list,
/// the changes column and the project home.
@MainActor
@Observable
final class WorkspaceChangesModel {
    private(set) var files: [DiffFile] = []
    private(set) var isLoading = false
    /// `revision` of `files`, sent back so an unchanged tree skips the patches; nil until this project answered.
    private(set) var revision: String?
    /// Entries on git's stash; told only while there is no changed file.
    private(set) var stashes = 0
    private(set) var errorMessage: String?
    /// A failed discard, until the next action.
    private(set) var actionError: String?
    private(set) var workspaceRoot: String?
    /// The chat whose working copy the files are of (a worktree chat has its own); nil: the project folder's.
    private(set) var chat: String?
    var pendingDiscard: DiffDiscardRequest?
    /// Newest refresh wins: an older one finishing late never writes its list.
    @ObservationIgnored private var refreshSlot = LatestTaskSlot()

    var insertions: Int { files.reduce(0) { $0 + $1.insertions } }
    var deletions: Int { files.reduce(0) { $0 + $1.deletions } }

    /// Another working copy's files never stand in for this one's.
    func attach(_ root: String?, chat: String?, apiService: MokunAPIService) {
        if root != workspaceRoot || chat != self.chat {
            workspaceRoot = root
            self.chat = chat
            refreshSlot.cancel()
            files = []
            revision = nil
            errorMessage = nil
            actionError = nil
            pendingDiscard = nil
        }
        refresh(silent: files.isEmpty == false, apiService: apiService)
    }

    func refresh(silent: Bool = false, apiService: MokunAPIService) {
        guard let root = workspaceRoot, !root.isEmpty else {
            refreshSlot.cancel()
            isLoading = false
            files = []
            revision = nil
            errorMessage = String(localized: "Open a project first.")
            return
        }
        // A background tick never stacks on a refresh that is still running.
        if silent && refreshSlot.isRunning { return }

        isLoading = true
        let chat = chat
        refreshSlot.start({ [weak self] isCurrent in
            guard let self else { return }
            do {
                let answer = try await apiService.loadWorkspaceGitChanges(ifRevisionNot: revision, chat: chat)
                guard isCurrent(), root == workspaceRoot, chat == self.chat else { return }
                errorMessage = nil
                // `unchanged`: the list on screen is current.
                guard case .changed(let loaded, let revision, let repo, let stashes) = answer else { return }
                if repo == false {
                    self.revision = nil
                    files = []
                    errorMessage = String(localized: "Not a git repository", comment: "Inspector Changes slot tooltip and empty state")
                } else {
                    self.revision = revision
                    self.stashes = stashes
                    let next = loaded.map(DiffFile.init)
                    if next != files { files = next }
                }
            } catch {
                guard isCurrent() else { return }
                // A transient failure keeps the list on screen and asks again at the next tick.
                if files.isEmpty { errorMessage = String(localized: "Couldn\u{2019}t load the changes.") }
            }
        }, finally: { [weak self] in self?.isLoading = false })
    }

    func discard(_ request: DiffDiscardRequest, apiService: MokunAPIService) async {
        pendingDiscard = nil
        actionError = nil
        let done: Bool?
        switch request {
        case .file(let file):
            done = try? await apiService.discardWorkspaceGitFile(path: file.path, isUntracked: file.isUntracked, chat: chat)
        case .hunk(let file, let index):
            guard file.hunkPatches.indices.contains(index) else { return }
            done = try? await apiService.discardWorkspaceGitHunk(path: file.path, patchBody: file.hunkPatches[index], chat: chat)
        }
        if done == true {
            UndoneFiles.shared.noteDiscard()
            refresh(apiService: apiService)
        } else {
            actionError = String(localized: "Could not discard changes.")
        }
    }
}
