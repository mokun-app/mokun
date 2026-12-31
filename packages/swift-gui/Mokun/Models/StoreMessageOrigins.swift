import Foundation

// Where a user-role message comes from when the person did not type it.

/// The chat that sent a message, and the message without its model-facing envelope.
struct SessionMessageSender: Codable, Hashable {
    let sessionId: String
    let title: String?
    let body: String?
}

extension StoreMessage {
    /// A user-role row the person sent themselves, not another chat or the runtime.
    var isTypedByUser: Bool { role == .user && audience != .control && fromSession == nil && pullRequestNews == nil }
}

/// News on a pull request, as the lines the chat shows for it (runtime `PullRequestNews`).
struct PullRequestNews: Codable, Hashable {
    struct Item: Codable, Hashable {
        /// `check_failed` / `commented`.
        let kind: String
        var name: String? = nil
        var author: String? = nil
        var text: String? = nil
        var url: String? = nil
        var path: String? = nil
        var line: Int? = nil
    }

    let number: Int
    let url: String
    let items: [Item]
}
