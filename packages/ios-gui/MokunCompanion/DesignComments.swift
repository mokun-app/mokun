import Foundation

/// One comment on a design page, as the runtime stores it (`listArtifactComments`).
struct DesignComment: Equatable, Identifiable {
    let id: String
    let text: String
    /// `user`, or `mokun` for a remark the agent left.
    let author: String
    let resolved: Bool
    /// When it went to Mokun; nil while it is only saved.
    let sentAt: String?

    var isSent: Bool { sentAt != nil }
}

/// A page's comments with the revision the next write must build on.
struct DesignComments: Equatable {
    var revision = 0
    var comments: [DesignComment] = []

    static let empty = DesignComments()

    var open: [DesignComment] { comments.filter { !$0.resolved } }

    /// The wire anchor of a phone comment. A phone cannot pick an element, so a comment is about the whole page
    /// (the page's `body`, which every page has); the label is what Mokun reads as the comment's subject.
    private static func pageAnchor() -> [String: Any] {
        [
            "selector": "body",
            "label": String(localized: "Whole page"),
            "rect": ["x": 0, "y": 0, "width": 0, "height": 0],
            "viewport": ["width": 0, "height": 0]
        ]
    }

    /// The `ops` of a new page-level comment.
    static func addOp(text: String) -> [[String: Any]] {
        [["op": "add", "anchor": pageAnchor(), "text": text]]
    }

    /// Reads a `listArtifactComments` / `updateArtifactComments` / `sendArtifactComments` reply. A refused write that
    /// carries the current pins (a stale revision) reads as those pins; any other failure is nil.
    static func decode(reply data: Data) -> DesignComments? {
        struct Row: Decodable {
            let id: String?
            let text: String?
            let author: String?
            let resolved: Bool?
            let sentAt: String?
        }
        struct Body: Decodable {
            let success: Bool?
            let conflict: Bool?
            let revision: Int?
            let comments: [Row]?
        }
        struct Reply: Decodable { let result: Body? }
        guard let body = (try? JSONDecoder().decode(Reply.self, from: data))?.result,
              body.success == true || body.conflict == true || (body.success == nil && body.comments != nil)
        else { return nil }
        let rows = (body.comments ?? []).compactMap { row -> DesignComment? in
            guard let id = row.id, !id.isEmpty else { return nil }
            return DesignComment(
                id: id, text: row.text ?? "", author: row.author == "mokun" ? "mokun" : "user",
                resolved: row.resolved ?? false, sentAt: row.sentAt?.isEmpty == false ? row.sentAt : nil)
        }
        return DesignComments(revision: body.revision ?? 0, comments: rows)
    }

    /// Whether a write answer says the revision it built on was stale.
    static func isConflict(reply data: Data) -> Bool {
        struct Body: Decodable { let conflict: Bool? }
        struct Reply: Decodable { let result: Body? }
        return (try? JSONDecoder().decode(Reply.self, from: data))?.result?.conflict == true
    }
}

/// How a submit ended. Once the comment is saved it lives in the list with its own Send, so the
/// composer's draft is spent whether or not Mokun has received it yet.
enum DesignCommentSubmit: Equatable {
    case notSaved
    case saved(delivered: Bool)

    var clearsDraft: Bool {
        if case .saved = self { return true }
        return false
    }
}

/// The comments of the page on screen: loads them, saves a new one and sends it into the design's chat.
@MainActor
@Observable
final class DesignCommentsModel {
    private(set) var comments = DesignComments.empty
    private(set) var isSending = false
    /// The last failure in words for the user; cleared by the next try.
    private(set) var failure: String?

    let page: DesignPageRef
    @ObservationIgnored private let api: CompanionAPI

    init(page: DesignPageRef, api: CompanionAPI) {
        self.page = page
        self.api = api
    }

    func load() async {
        if let loaded = await api.listDesignComments(sessionId: page.sessionId, path: page.page.ref) { comments = loaded }
    }

    /// Saves `text` as a comment on the page and sends it to Mokun. A comment that was saved but not sent stays
    /// in the list with its own Send.
    @discardableResult
    func submit(text: String) async -> DesignCommentSubmit {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, !isSending else { return .notSaved }
        isSending = true
        failure = nil
        defer { isSending = false }
        let before = Set(comments.comments.map(\.id))
        guard let saved = await api.addDesignComment(
            sessionId: page.sessionId, path: page.page.ref, baseRevision: comments.revision, text: trimmed) else {
            failure = String(localized: "The comment could not be saved.")
            return .notSaved
        }
        comments = saved
        let added = saved.comments.map(\.id).filter { !before.contains($0) }
        return .saved(delivered: await deliver(ids: added.isEmpty ? nil : added))
    }

    /// Sends one saved comment again.
    func resend(_ comment: DesignComment) async {
        guard !isSending else { return }
        isSending = true
        failure = nil
        defer { isSending = false }
        _ = await deliver(ids: [comment.id])
    }

    private func deliver(ids: [String]?) async -> Bool {
        switch await api.sendDesignComments(sessionId: page.sessionId, path: page.page.ref, pinIds: ids) {
        case .sent(let updated):
            comments = updated ?? comments
            return true
        case .refused(let reason):
            failure = reason ?? String(localized: "The message could not be sent.")
            await load()
            return false
        }
    }
}
