import Foundation

/// The files list grouped by the chat a file belongs to (`ProjectArtifactEntry.chatSessionId`): kept and not
/// kept files alike under their chat's title, the rest under "Not from a chat". Groups run newest first by their
/// newest file; inside a group the list's own order stays.
enum LibraryGrouping {
    struct Group: Identifiable, Equatable {
        /// nil: files that belong to no chat.
        let sessionId: String?
        let title: String
        let entries: [ProjectArtifactEntry]

        var id: String { sessionId ?? "" }
        var newestMillis: Double { entries.map(\.file.modifiedAt).max() ?? 0 }
    }

    static var noChatTitle: String { String(localized: "Not from a chat") }

    static func byChat(_ entries: [ProjectArtifactEntry], titles: [String: String]) -> [Group] {
        var order: [String?] = []
        var buckets: [String?: [ProjectArtifactEntry]] = [:]
        for entry in entries {
            let key = entry.chatSessionId
            if buckets[key] == nil { order.append(key) }
            buckets[key, default: []].append(entry)
        }
        let groups = order.map { key in
            Group(
                sessionId: key,
                title: key.map { titles[$0] ?? LibraryOriginWording.untitledChat } ?? noChatTitle,
                entries: buckets[key] ?? []
            )
        }
        // A tie keeps the order the groups first appeared in.
        return groups.enumerated()
            .sorted { left, right in
                left.element.newestMillis != right.element.newestMillis
                    ? left.element.newestMillis > right.element.newestMillis
                    : left.offset < right.offset
            }
            .map(\.element)
    }
}
