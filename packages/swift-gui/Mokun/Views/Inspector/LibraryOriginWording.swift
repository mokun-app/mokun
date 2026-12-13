import Foundation

/// How the files lists word a file's origin. The runtime says where a file came from (`LibraryOrigin`); this
/// only words it, and says nothing for a file whose origin nothing records.
enum LibraryOriginWording {
    /// `chatTitle` names the chat of a chat origin; nil leaves a chat origin unworded (a place that has no titles).
    static func text(_ origin: LibraryOrigin?, chatTitle: String?) -> String? {
        switch origin {
        case .chat: return chatTitle
        case .design(_, let name, _): return String(localized: "From design “\(name)”")
        case .automation(let name): return String(localized: "From automation “\(name)”")
        case .user: return String(localized: "Added by you")
        case nil: return nil
        }
    }

    /// The chat title for the "Untitled chat" fallback every list shares.
    static var untitledChat: String { String(localized: "Untitled chat") }
}

extension ProjectArtifactEntry {
    /// The origin the lists word: the runtime's `origin` of a library file; a file still in its chat belongs to the
    /// chat that made it, which the listing names (`sessionId`).
    var origin: LibraryOrigin? {
        if let stated = file.origin { return stated }
        guard !file.isKept, let sessionId else { return nil }
        return .chat(sessionId: sessionId)
    }

    /// The chat the file belongs to; nil for a design, automation or user file and for one with no recorded origin.
    var chatSessionId: String? {
        if case .chat(let id) = origin { return id }
        return nil
    }
}

extension LibraryCatalog {
    /// Chat titles of the listing by chat id: every entry that names its chat's title.
    static func chatTitles(in entries: [ProjectArtifactEntry]) -> [String: String] {
        var titles: [String: String] = [:]
        for entry in entries {
            if let id = entry.sessionId, let title = entry.sessionTitle, titles[id] == nil { titles[id] = title }
        }
        return titles
    }

    /// A row's second line: the project (across projects), where the file came from, when it changed, how big.
    static func detailLine(of entry: ProjectArtifactEntry, titles: [String: String], projectName: String?) -> String {
        var parts: [String] = []
        if let projectName { parts.append(projectName) }
        if let origin = originText(of: entry, titles: titles) {
            parts.append(entry.chatSessionId == nil ? origin : String(localized: "From “\(origin)”"))
        }
        let date = LibraryDates.short(entry.file.modifiedAt)
        if !date.isEmpty { parts.append(date) }
        if entry.file.size > 0 { parts.append(ByteCountFormatter.string(fromByteCount: Int64(entry.file.size), countStyle: .file)) }
        return parts.joined(separator: " · ")
    }

    /// The "From" text of a row or tile: nil when nothing records the origin.
    static func originText(of entry: ProjectArtifactEntry, titles: [String: String]) -> String? {
        let title = entry.chatSessionId.map { titles[$0] ?? LibraryOriginWording.untitledChat }
        return LibraryOriginWording.text(entry.origin, chatTitle: title)
    }
}
