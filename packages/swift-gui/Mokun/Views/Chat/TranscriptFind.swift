import Foundation

/// In-thread find. Matches visible
/// user + assistant text. Does not tokenize images. Empty query → no hits.
enum TranscriptFind {
    static func matchMessageIds(in messages: [StoreMessage], query: String) -> [String] {
        let needle = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !needle.isEmpty else { return [] }
        return messages.compactMap { message in
            guard message.isUser || message.isAssistant else { return nil }
            let haystack = message.text
            guard !haystack.isEmpty else { return nil }
            return haystack.localizedCaseInsensitiveContains(needle) ? message.id : nil
        }
    }
}

/// Transcript find actions on the timeline view model (state lives on the model).
extension ChatTimelineViewModel {
    func presentFind() {
        findPresented = true
    }

    /// The typed words without the space around them.
    var findNeedle: String { findQuery.trimmingCharacters(in: .whitespacesAndNewlines) }

    func dismissFind() {
        findPresented = false
        findQuery = ""
        findMatchIds = []
        findIndex = 0
    }

    func updateFindMatches(messages: [StoreMessage]) {
        findMatchIds = TranscriptFind.matchMessageIds(in: messages, query: findQuery)
        if findMatchIds.isEmpty {
            findIndex = 0
            return
        }
        if findIndex >= findMatchIds.count {
            findIndex = 0
        }
    }

    var findActiveMessageId: String? {
        guard findMatchIds.indices.contains(findIndex) else { return nil }
        return findMatchIds[findIndex]
    }

    func advanceFind(delta: Int) -> String? {
        guard !findMatchIds.isEmpty else { return nil }
        findIndex = (findIndex + delta + findMatchIds.count) % findMatchIds.count
        return findActiveMessageId
    }
}
