import Foundation

/// Where a project file came from, as the runtime's listing states it (`LibraryOrigin`). A kind this build
/// does not know reads as `unknown`, which words nothing.
enum ChatFileOrigin: Decodable, Equatable, Hashable {
    case chat(sessionId: String)
    case design(name: String)
    case automation(name: String)
    case user
    case unknown

    private enum CodingKeys: String, CodingKey { case kind, sessionId, designName, name }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let kind = try? c.decode(String.self, forKey: .kind)
        func text(_ key: CodingKeys) -> String? { try? c.decode(String.self, forKey: key) }
        switch kind {
        case "chat": self = text(.sessionId).map { .chat(sessionId: $0) } ?? .unknown
        case "design": self = text(.designName).map { .design(name: $0) } ?? .unknown
        case "automation": self = text(.name).map { .automation(name: $0) } ?? .unknown
        case "user": self = .user
        default: self = .unknown
        }
    }
}

/// One chat file from `GET /api/artifacts/<sessionId>`: a ref like `artifacts/report.html`, `uploads/brief.pdf`
/// or `library/deck/deck.html`. A kept file is listed once, as a library entry.
struct ArtifactEntry: Decodable, Identifiable, Hashable {
    let path: String
    let size: Int?
    let modifiedAt: Double?
    /// The project keeps the file In context: every chat of the project knows it.
    var inContext: Bool? = nil
    var origin: ChatFileOrigin? = nil
    var id: String { path }
    var name: String { path.components(separatedBy: "/").last ?? path }

    /// A file of the project's library: kept by a chat, or handed over by a design or an automation.
    var isKept: Bool { path.hasPrefix("library/") }

    /// A chat's own file: one of its session areas, or a library file this chat kept. Library files from
    /// other chats, designs or automations belong to the Library page, not to this chat's files.
    func belongs(to sessionId: String) -> Bool {
        !isKept || origin == .chat(sessionId: sessionId)
    }
    var isInContext: Bool { inContext == true }
}

struct ArtifactListResult: Decodable {
    let artifacts: [ArtifactEntry]
}

/// How the files list words one file; the runtime states the facts, this only words them.
struct ChatFileRowFacts: Equatable {
    /// The file was saved to the project ("In project").
    let isKept: Bool
    let isInContext: Bool
    /// "From design “…”", "From automation “…”", "Added by you", or the title of the chat that kept the file.
    let originText: String?
    /// The folder a file of the chat itself sits in, when that says something.
    let kindText: String?

    /// `chatTitle` names a chat by id (nil when the phone does not list it); the chat the list belongs to words nothing.
    static func make(_ entry: ArtifactEntry, listedFor sessionId: String, chatTitle: (String) -> String?) -> ChatFileRowFacts {
        ChatFileRowFacts(
            isKept: entry.isKept, isInContext: entry.isInContext,
            originText: originText(entry.origin, listedFor: sessionId, chatTitle: chatTitle),
            kindText: kindText(of: entry.path))
    }

    static func originText(_ origin: ChatFileOrigin?, listedFor sessionId: String, chatTitle: (String) -> String?) -> String? {
        switch origin {
        case .chat(let id):
            return id == sessionId ? nil : (chatTitle(id)?.trimmingCharacters(in: .whitespacesAndNewlines).nilIfEmpty ?? String(localized: "Untitled chat"))
        case .design(let name): return String(localized: "From design “\(name)”")
        case .automation(let name): return String(localized: "From automation “\(name)”")
        case .user: return String(localized: "Added by you")
        case .unknown, nil: return nil
        }
    }

    static func kindText(of path: String) -> String? {
        if path.hasPrefix("skill_output/") { return String(localized: "Skill output") }
        if path.hasPrefix("uploads/") { return String(localized: "Upload") }
        return nil
    }
}
