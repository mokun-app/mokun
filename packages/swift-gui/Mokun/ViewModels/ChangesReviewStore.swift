import Foundation
import MokunGUIKit
import Observation

/// One line of a change, as a comment names it. The text is part of it: two edits of one file in the
/// same turn count their lines on their own.
struct ChangeLine: Hashable {
    let path: String
    let line: ToolDiffLine
}

struct ChangeComment: Identifiable, Equatable {
    let id = UUID()
    let place: ChangeLine
    let text: String
}

/// A comment being written. Its own object, so typing redraws only its field.
@MainActor
@Observable
final class ChangeCommentDraft {
    var text = ""
}

/// The changes column beside the chat, one per chat: a turn's changes, everything uncommitted or the commits, and the
/// comments on their lines, which go out with that chat's next message.
@MainActor
@Observable
final class ChangesReviewStore {
    /// The uncommitted file the user asked for; asking again brings it into view again.
    struct UncommittedFocus: Equatable {
        let path: String
        private let request = UUID()

        init(path: String) { self.path = path }
    }

    enum Scope: Hashable {
        case answer
        case uncommitted
        case commits
    }

    struct Review {
        let id = UUID()
        /// The turn that made the changes: its checkpoint run, else its answer.
        let turn: String
        let summary: TurnFilesChangedSummary
        let applyModel: DiffApplyViewModel
        /// The file the user asked for, when it was one.
        var focus: String?
    }

    private struct Chat {
        var review: Review?
        /// The chat's newest changes, shown or not.
        var latest: Review?
        /// The open review showed the newest changes, so it moves on with them.
        var follows = false
        var isOpen = false
        var scope = Scope.answer
        var uncommitted: UncommittedFocus?
        var comments: [ChangeComment] = []
        var drafts: [ChangeLine: ChangeCommentDraft] = [:]
    }

    private var chats: [String: Chat] = [:]

    private subscript(chat: String?) -> Chat {
        get { chats[chat ?? ""] ?? Chat() }
        set { chats[chat ?? ""] = newValue }
    }

    // MARK: Review

    func open(_ review: Review, in chat: String?) {
        self[chat].review = review
        self[chat].follows = review.turn == self[chat].latest?.turn
        self[chat].scope = .answer
        self[chat].isOpen = true
    }

    func openUncommitted(at path: String?, in chat: String?) {
        self[chat].uncommitted = path.map(UncommittedFocus.init)
        self[chat].scope = .uncommitted
        self[chat].isOpen = true
    }

    func openCommits(in chat: String?) {
        self[chat].scope = .commits
        self[chat].isOpen = true
    }

    func scope(for chat: String?) -> Scope { self[chat].scope }

    func show(_ scope: Scope, in chat: String?) {
        if scope == .answer, self[chat].review == nil { showLatest(in: chat) }
        self[chat].scope = scope
    }

    /// The uncommitted file the open column stands at.
    func shownUncommitted(in chat: String?) -> UncommittedFocus? {
        let chat = self[chat]
        return chat.isOpen && chat.scope == .uncommitted ? chat.uncommitted : nil
    }

    /// The column as it was, from the composer's comments.
    func reopen(in chat: String?) {
        if self[chat].review != nil || self[chat].scope != .answer { self[chat].isOpen = true }
    }

    /// Closes the column, or opens it where it stood; the uncommitted files when no answer changed any.
    func toggle(in chat: String?) {
        guard !isOpen(for: chat) else { return close(in: chat) }
        if scope(for: chat) == .answer { showLatest(in: chat) }
        if scope(for: chat) == .answer, review(for: chat) == nil { self[chat].scope = .uncommitted }
        self[chat].isOpen = true
    }

    func close(in chat: String?) {
        if self[chat].isOpen { self[chat].isOpen = false }
    }

    func isOpen(for chat: String?) -> Bool { self[chat].isOpen }

    func review(for chat: String?) -> Review? { self[chat].review }

    /// The newest changes of `chat`. A review of the ones before moves on to them, unless a comment on it waits.
    func noteLatest(turn: String, summary: TurnFilesChangedSummary, in chat: String?, makeModel: () -> DiffApplyViewModel) {
        let before = self[chat]
        guard before.latest?.turn != turn || before.latest?.summary != summary else { return }
        let latest = Review(turn: turn, summary: summary, applyModel: makeModel())
        self[chat].latest = latest
        if before.follows, before.comments.isEmpty, before.drafts.isEmpty { self[chat].review = latest }
    }

    /// The shown changes are not the chat's newest.
    func showsEarlier(in chat: String?) -> Bool {
        guard let latest = self[chat].latest, let review = self[chat].review else { return false }
        return review.turn != latest.turn
    }

    func showLatest(in chat: String?) {
        guard let latest = self[chat].latest else { return }
        self[chat].review = latest
        self[chat].follows = true
    }

    // MARK: Comments

    func comments(in chat: String?) -> [ChangeComment] { self[chat].comments }

    func draft(at place: ChangeLine, in chat: String?) -> ChangeCommentDraft? { self[chat].drafts[place] }

    func beginComment(at place: ChangeLine, in chat: String?) {
        guard self[chat].drafts[place] == nil else { return }
        self[chat].drafts[place] = ChangeCommentDraft()
    }

    func cancelComment(at place: ChangeLine, in chat: String?) {
        self[chat].drafts[place] = nil
    }

    /// Keeps the written comment; an empty one stays open.
    func addComment(at place: ChangeLine, in chat: String?) {
        let text = self[chat].drafts[place]?.text.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        guard !text.isEmpty else { return }
        self[chat].comments.append(ChangeComment(place: place, text: text))
        self[chat].drafts[place] = nil
    }

    func removeComment(_ id: ChangeComment.ID, in chat: String?) {
        self[chat].comments.removeAll { $0.id == id }
    }

    func removeComments(in chat: String?) {
        self[chat].comments = []
    }

    /// Hands the comments to a message that is about to go.
    func takeComments(in chat: String?) -> [ChangeComment] {
        let comments = self[chat].comments
        if !comments.isEmpty { self[chat].comments = [] }
        return comments
    }

    /// The message did not go: its comments wait again, ahead of any written since.
    func giveBack(_ comments: [ChangeComment], to chat: String?) {
        guard !comments.isEmpty else { return }
        self[chat].comments = comments + self[chat].comments
    }
}

extension ChangeComment {
    /// What the composer's chip says for `comments`.
    static func summary(_ comments: [ChangeComment]) -> String {
        let files = Set(comments.map(\.place.path))
        guard files.count == 1, let file = files.first else {
            return String(localized: "\(comments.count) comments")
        }
        let name = (file as NSString).lastPathComponent
        return String(localized: "\(comments.count) comments on \(name)")
    }

    /// One entry of `sendMessage`'s `codeComments`.
    var payload: [String: Any] {
        let kind = switch place.line.kind {
        case .added: "added"
        case .removed: "removed"
        case .context: "context"
        }
        return ["path": place.path, "line": place.line.number, "kind": kind, "code": place.line.text, "text": text]
    }
}
