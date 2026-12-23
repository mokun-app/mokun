import Combine
import Foundation

/// What a send that did not go through hands back to the composer it was written in.
struct ReturnedDraft: Equatable {
    var text: String
    var notice: String
    /// The message the text was an edit of.
    var editId: String?
    /// Files a new chat's first send held, and the chat they were already uploaded to.
    var files: [DraftAttachment] = []
    var uploadedChatId: String?

    /// The files as a composer bound to `chatId` holds them: an upload belongs to the chat that took it.
    func files(for chatId: String?) -> [DraftAttachment] {
        guard let uploadedChatId, chatId != uploadedChatId else { return files }
        return DraftCarry(attachments: files).forNewSurface.attachments
    }
}

/// Returned drafts until a composer takes them. A send can outlive the view it started in (another chat
/// opened meanwhile), and what a view holds dies with it.
@MainActor
final class ReturnedDrafts: ObservableObject {
    static let shared = ReturnedDrafts()

    @Published private(set) var entries: [String: ReturnedDraft] = [:]

    /// The key of a chat that does not exist yet: the next new chat of this Mac and surface takes it.
    static func newChatKey(host: UUID?, surface: RuntimeSurface) -> String {
        "new|\(host?.uuidString ?? "")|\(OutboxQueue.surfaceKey(surface))"
    }

    func put(_ draft: ReturnedDraft, for key: String) {
        guard var next = entries[key] else {
            entries[key] = draft
            return
        }
        next.text = ComposerTextMerge.restored(rejected: next.text, current: draft.text)
        next.notice = draft.notice
        next.editId = draft.editId ?? next.editId
        next.files += draft.files.filter { file in !next.files.contains { $0.id == file.id } }
        next.uploadedChatId = draft.uploadedChatId ?? next.uploadedChatId
        entries[key] = next
    }

    func take(_ key: String) -> ReturnedDraft? { entries.removeValue(forKey: key) }
}
