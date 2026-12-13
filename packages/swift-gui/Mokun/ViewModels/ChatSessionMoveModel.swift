import Foundation
import Observation

/// Moving a chat to another chat project: the sheet's draft, and the one flight behind the sheet, a drop
/// on a project row and the toast's Undo. The runtime decides whether the move may happen; this only asks
/// and words the answer.
@MainActor
@Observable
final class ChatSessionMoveModel {
    struct Draft: Identifiable, Equatable {
        let session: SessionSummary
        let sourceProjectId: String
        var targetProjectId: String?
        var copyMemories = false
        var id: String { session.id }
    }

    /// Everything one move touches, so the model stays free of views.
    struct Context {
        var projects: [ChatProject]
        var list: SessionListViewModel
        var mover: any SessionMoving
        var apiService: MokunAPIService
        var appState: MokunAppState
    }

    var draft: Draft?
    private(set) var isMoving = false
    /// The refusal the open sheet shows.
    private(set) var failureText: String?

    func begin(_ session: SessionSummary, sourceProjectId: String) {
        failureText = nil
        draft = Draft(session: session, sourceProjectId: sourceProjectId)
    }

    func cancel() {
        guard !isMoving else { return }
        draft = nil
        failureText = nil
    }

    /// "Move chat" in the sheet. True once moved (the sheet closes); a refusal stays in `failureText`.
    @discardableResult
    func confirmDraft(_ context: Context) async -> Bool {
        guard let draft, let target = context.projects.first(where: { $0.id == draft.targetProjectId }) else { return false }
        let copy = draft.copyMemories && !target.isSharedChatSpace
        let failure = await perform(
            draft.session, from: draft.sourceProjectId, to: target, copyMemories: copy, undoable: false, context
        )
        failureText = failure
        if failure == nil { self.draft = nil }
        return failure == nil
    }

    /// A chat dropped on a project row or the Chats header: moved at once, without copying memories, with an
    /// Undo on the toast. A refusal is a toast. True when the chat moved.
    @discardableResult
    func drop(_ session: SessionSummary, from sourceProjectId: String, onto target: ChatProject, _ context: Context) async -> Bool {
        guard !isMoving, sourceProjectId != target.id else { return false }
        let failure = await perform(session, from: sourceProjectId, to: target, copyMemories: false, undoable: true, context)
        if let failure { context.appState.showToast(failure, isError: true) }
        return failure == nil
    }

    // MARK: Flight

    /// Returns nil on success, else the words for what went wrong.
    private func perform(
        _ session: SessionSummary,
        from sourceProjectId: String,
        to target: ChatProject,
        copyMemories: Bool,
        undoable: Bool,
        _ context: Context
    ) async -> String? {
        isMoving = true
        defer { isMoving = false }
        let outcome: SessionMoveOutcome
        do {
            outcome = try await context.mover.moveSessionToProject(
                sessionId: session.id, projectId: target.id, copyMemories: copyMemories
            )
        } catch {
            return error.localizedDescription
        }
        switch outcome {
        case .refused(let refusal, let runtimeError):
            return refusal.text(runtimeError: runtimeError)
        case .moved(let result):
            context.list.applyMove(of: session, to: target, root: result.projectRoot, apiService: context.apiService)
            var undo: (@MainActor () -> Void)?
            if undoable, let source = context.projects.first(where: { $0.id == sourceProjectId }) {
                undo = { [weak self] in
                    guard let self else { return }
                    Task { await self.undo(session, back: source, from: target, context) }
                }
            }
            let source = context.projects.first { $0.id == sourceProjectId }
            context.appState.showToast(
                Self.movedText(to: target, from: source, result: result), isError: false,
                actionTitle: undo == nil ? nil : String(localized: "Undo"), action: undo
            )
            return nil
        }
    }

    private func undo(_ session: SessionSummary, back source: ChatProject, from target: ChatProject, _ context: Context) async {
        let failure = await perform(session, from: target.id, to: source, copyMemories: false, undoable: false, context)
        if let failure { context.appState.showToast(failure, isError: true) }
    }

    // MARK: Words and choices

    /// "Chats" for the shared space, which is no project row.
    static func name(of project: ChatProject) -> String {
        project.isSharedChatSpace ? String(localized: "Chats") : project.name
    }

    /// "Moved to B · Folder access not carried over: data · Stayed in A: report": what did not come along.
    static func movedText(to target: ChatProject, from source: ChatProject? = nil, result: SessionMoveResult) -> String {
        var text = String(localized: "Moved to \(name(of: target))")
        if !result.droppedFolders.isEmpty {
            let folders = result.droppedFolders.map { ($0 as NSString).lastPathComponent }.joined(separator: ", ")
            text += " · " + String(localized: "Folder access not carried over: \(folders)")
        }
        if !result.keptFilesLeft.isEmpty {
            let files = result.keptFilesLeft.map { ($0 as NSString).lastPathComponent }.joined(separator: ", ")
            let origin = source.map(name(of:)) ?? String(localized: "the previous project")
            text += " · " + String(localized: "Stayed in \(origin): \(files)")
        }
        return text
    }

    /// The other chat projects, pinned then recent, and the shared space last.
    static func targets(excluding sourceProjectId: String, from projects: [ChatProject]) -> [ChatProject] {
        let chatProjects = projects.filter { $0.design == nil && $0.id != sourceProjectId }
        let shared = chatProjects.filter(\.isSharedChatSpace)
        return ChatProject.pinnedThenRecent(chatProjects.filter { !$0.isSharedChatSpace }) + shared
    }
}
