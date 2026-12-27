import Foundation

/// One file row of the Files Changed card (runtime `TurnFilesChangedFile`).
public struct TurnFilesChangedFile: Codable, Identifiable, Hashable, Sendable {
    public let path: String
    public let displayName: String
    public let additions: Int
    public let deletions: Int

    public var id: String { path }

    public init(path: String, displayName: String, additions: Int = 0, deletions: Int = 0) {
        self.path = path
        self.displayName = displayName
        self.additions = additions
        self.deletions = deletions
    }
}

/// What a finished turn wrote (runtime `TurnFilesChangedSummary`).
public struct TurnFilesChangedSummary: Codable, Hashable, Sendable {
    public let files: [TurnFilesChangedFile]
    public let totalAdditions: Int
    public let totalDeletions: Int

    public var fileCount: Int { files.count }

    public init(files: [TurnFilesChangedFile] = [], totalAdditions: Int = 0, totalDeletions: Int = 0) {
        self.files = files
        self.totalAdditions = totalAdditions
        self.totalDeletions = totalDeletions
    }
}

/// One created-file card under the answer, as the runtime lists it (`TurnDeliverableFile`):
/// `path` is a chat ref or an absolute path, `kind` one of html / pdf / document /
/// presentation / spreadsheet / image / archive (a string, so a new kind never fails the turn).
public struct TurnDeliverableFile: Codable, Hashable, Sendable {
    public let path: String
    public let displayName: String
    public let kind: String

    public init(path: String, displayName: String, kind: String) {
        self.path = path
        self.displayName = displayName
        self.kind = kind
    }
}

/// A completed MCP tool step with an interactive view (runtime `McpAppStepBinding`, a `ui://`
/// resource). The Mac renders it through the runtime's host page; the phone points to the computer.
public struct McpAppBinding: Codable, Hashable, Sendable {
    public let serverId: String
    /// Server-native tool name.
    public let toolName: String
    public let resourceUri: String

    public init(serverId: String, toolName: String, resourceUri: String) {
        self.serverId = serverId
        self.toolName = toolName
        self.resourceUri = resourceUri
    }
}
