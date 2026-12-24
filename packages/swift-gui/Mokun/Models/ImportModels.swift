// Models/ImportModels.swift
// The wire shapes of importing memories, chats and projects from another
// assistant (`ipc/protocol/import.ts`). The runtime reads and sorts the
// export; the Mac only shows what came back and sends the reviewed choice.

import Foundation

/// The assistant an import came from. A name a newer runtime adds reads as `.other`.
enum ImportApp: String, Codable, CaseIterable, Sendable {
    case chatgpt, claude, gemini, copilot
    case openWebui = "open-webui"
    case librechat, lmstudio, other

    init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = ImportApp(rawValue: raw) ?? .other
    }

    private static let brandNames: [ImportApp: String] = [
        .chatgpt: "ChatGPT", .claude: "Claude", .gemini: "Gemini", .copilot: "Copilot",
        .openWebui: "Open WebUI", .librechat: "LibreChat", .lmstudio: "LM Studio"
    ]

    var displayName: String {
        Self.brandNames[self] ?? String(localized: "Another assistant", comment: "Name of an import source the app does not know by name")
    }

    /// The apps whose site the paste step can open, and where.
    var webAddress: URL? {
        switch self {
        case .chatgpt: return URL(string: "https://chatgpt.com")
        case .claude: return URL(string: "https://claude.ai")
        case .gemini: return URL(string: "https://gemini.google.com")
        case .copilot: return URL(string: "https://copilot.microsoft.com")
        default: return nil
        }
    }

    /// The assistant's own help article on exporting; without a language in the address it opens in the reader's.
    var exportGuide: URL? {
        switch self {
        case .chatgpt: return URL(string: "https://help.openai.com/articles/7260999")
        case .claude: return URL(string: "https://support.claude.com/articles/9450526")
        case .gemini: return URL(string: "https://support.google.com/gemini/answer/16920332")
        case .openWebui: return URL(string: "https://docs.openwebui.com/features/chat/files-import-export")
        case .librechat: return URL(string: "https://www.librechat.ai/docs/features/import_convos")
        case .lmstudio: return URL(string: "https://lmstudio.ai/docs/app/basics/chat")
        default: return nil
        }
    }

    /// The `provider-<id>` brand mark in the asset catalog.
    var markId: String? {
        switch self {
        case .chatgpt: return "chatgpt"
        case .claude: return "anthropic"
        case .gemini: return "gemini"
        case .openWebui: return "openwebui"
        case .librechat: return "librechat"
        case .lmstudio: return "lmstudio"
        default: return nil
        }
    }

    static let pasteSources: [ImportApp] = [.chatgpt, .claude, .gemini, .copilot]
}

/// The profile fields a source states; also what a commit sends back (edited).
struct ImportProfile: Codable, Equatable, Sendable {
    var preferredName: String?
    var aboutUser: String?
    var responseInstructions: String?

    var isEmpty: Bool {
        [preferredName, aboutUser, responseInstructions].allSatisfy { ($0 ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    }
}

/// The answer-style fields a source states; a chip the user removes becomes nil.
struct ImportStyle: Codable, Equatable, Sendable {
    var answerLength: String?
    var answerTone: String?
    var answerStructure: Bool?
    var answerEmoji: Bool?
    var answerLanguage: String?

    var isEmpty: Bool {
        answerLength == nil && answerTone == nil && answerStructure == nil && answerEmoji == nil && answerLanguage == nil
    }
}

struct ImportMemoryFlags: Decodable, Equatable, Sendable {
    let secret: Bool
    let past: Bool
    let supersededBy: String?

    init(secret: Bool = false, past: Bool = false, supersededBy: String? = nil) {
        self.secret = secret
        self.past = past
        self.supersededBy = supersededBy
    }
}

struct ImportMemoryCandidate: Decodable, Identifiable, Equatable, Sendable {
    let id: String
    let text: String
    let projectId: String?
    /// ISO date the source recorded it.
    let date: String?
    let category: String?
    let flags: ImportMemoryFlags
    let defaultKeep: Bool

    init(
        id: String, text: String, projectId: String? = nil, date: String? = nil, category: String? = nil,
        flags: ImportMemoryFlags = ImportMemoryFlags(), defaultKeep: Bool = true
    ) {
        self.id = id
        self.text = text
        self.projectId = projectId
        self.date = date
        self.category = category
        self.flags = flags
        self.defaultKeep = defaultKeep
    }
}

struct ImportPreviewProject: Decodable, Identifiable, Equatable, Sendable {
    let id: String
    let name: String
    /// The export has no name for it: `name` is the title of its latest chat.
    let nameFromChat: Bool?
    let hasInstructions: Bool
    let fileCount: Int
    let conversationCount: Int
}

struct ImportLooseChats: Decodable, Equatable, Sendable {
    let count: Int
    let earliest: String?
    let latest: String?
}

/// What an export holds that an import does not bring along.
struct ImportLeftOut: Decodable, Equatable, Sendable {
    let images: Int
    let files: Int
    let chats: Int
}

struct ImportPreview: Decodable, Equatable, Sendable {
    let previewId: String
    let app: ImportApp
    let sorted: Bool
    let profile: ImportProfile?
    let style: ImportStyle?
    let memories: [ImportMemoryCandidate]
    let projects: [ImportPreviewProject]
    /// The export does not say which chat belongs to which project.
    let projectChatsUnknown: Bool?
    let looseConversations: ImportLooseChats
    let customInstructions: String?
    /// Items of the export the runtime could not read.
    let skipped: Int
    /// Absent when nothing is left behind.
    let leftOut: ImportLeftOut?

    var totalChats: Int { looseConversations.count + projects.reduce(0) { $0 + $1.conversationCount } }
}

/// A refusal the runtime words itself (`unreadable`, `unrecognized`, `expired`, `unavailable`, `invalid`).
struct ImportRefusal: Equatable, Sendable, Error {
    let code: String
    let message: String
    /// The preview is gone from runtime memory: the flow starts again.
    var isExpired: Bool { code == "expired" }
}

enum ImportPreviewOutcome: Sendable {
    case preview(ImportPreview)
    case refused(ImportRefusal)
}

enum ImportChatChoice: String, Sendable {
    case sidebar, searchable
    case leaveOut = "none"
}

struct ImportCounts: Decodable, Equatable, Sendable {
    let memories: Int
    let projects: Int
    let files: Int
    let chats: Int
}

struct ImportCommitResult: Decodable, Equatable, Sendable {
    let batchId: String
    let counts: ImportCounts
    let generalMemoryInactive: Bool?
    let learning: Bool?
}

enum ImportCommitOutcome: Sendable {
    case committed(ImportCommitResult)
    case refused(ImportRefusal)
}

struct ImportBatch: Decodable, Identifiable, Equatable, Sendable {
    struct Counts: Decodable, Equatable, Sendable {
        let memories: Int
        let projects: Int
        let chats: Int
    }

    let batchId: String
    let app: ImportApp
    /// ISO time.
    let createdAt: String
    let counts: Counts
    var id: String { batchId }

    var createdDate: Date? { ImportDates.parse(createdAt) }
}

struct ImportLearning: Decodable, Equatable, Sendable {
    let batchId: String
    let done: Int
    let total: Int
}

struct ImportStatus: Decodable, Equatable, Sendable {
    let batches: [ImportBatch]
    let learning: ImportLearning?
}

struct ImportUndoResult: Equatable, Sendable {
    let success: Bool
    let error: String?
    /// What the undo left in place; nil when nothing stayed.
    let kept: ImportKept?
}

/// Imported chats the user continued and the projects that hold something of their own.
struct ImportKept: Decodable, Equatable, Sendable {
    struct Chat: Decodable, Equatable, Sendable {
        let id: String
        let title: String?
    }

    struct Project: Decodable, Equatable, Sendable {
        let id: String
        let name: String?
    }

    let chats: [Chat]
    let projects: [Project]
}

/// What an onboarding import left behind, for the last step's summary.
struct ImportOutcome: Equatable, Sendable {
    let app: ImportApp
    let profileKept: Bool
    let counts: ImportCounts
    let learningChats: Int?
}

enum ImportDates {
    nonisolated(unsafe) private static let fractional: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter
    }()
    nonisolated(unsafe) private static let plain = ISO8601DateFormatter()

    static func parse(_ iso: String) -> Date? {
        fractional.date(from: iso) ?? plain.date(from: iso) ?? plain.date(from: iso + "T00:00:00Z")
    }

    /// "March 2025".
    static func monthYear(_ iso: String?) -> String? {
        guard let iso, let date = parse(iso) else { return nil }
        return date.formatted(.dateTime.month(.wide).year())
    }
}
