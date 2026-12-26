import Foundation

/// One section of the digest card a completed checkpoint carries: a heading
/// (possibly empty) and its items, set as code chips when `code` is true.
public struct CompactionDigestSection: Codable, Hashable, Sendable {
    public let heading: String
    public let items: [String]
    public let code: Bool

    public init(heading: String, items: [String], code: Bool = false) {
        self.heading = heading
        self.items = items
        self.code = code
    }

    private enum CodingKeys: String, CodingKey { case heading, items, code }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        heading = try container.decode(String.self, forKey: .heading)
        items = try container.decode([String].self, forKey: .items)
        code = try container.decodeIfPresent(Bool.self, forKey: .code) ?? false
    }
}

/// Runtime `CompactionCheckpoint` (`sessions/compaction-checkpoint.ts`): the record a
/// `context_compacted` transcript row carries, updated in place by the runtime.
public struct CompactionCheckpointPresentation: Codable, Hashable, Sendable {
    /// `running` | `completed` | `failed`
    public let status: String
    /// `auto` | `manual` | `overflow`
    public let trigger: String
    /// The bridge text the model continued from; absent while running or failed.
    public let summary: String?
    public let bridgeSource: String?
    public let boundaryOrder: Int?
    public let replacedMessages: Int?
    /// The sections of the digest card; only on completed checkpoints of a runtime that sends them.
    public let digest: [CompactionDigestSection]?

    public init(
        status: String,
        trigger: String,
        summary: String? = nil,
        bridgeSource: String? = nil,
        boundaryOrder: Int? = nil,
        replacedMessages: Int? = nil,
        digest: [CompactionDigestSection]? = nil
    ) {
        self.status = status
        self.trigger = trigger
        self.summary = summary
        self.bridgeSource = bridgeSource
        self.boundaryOrder = boundaryOrder
        self.replacedMessages = replacedMessages
        self.digest = digest
    }
}

/// What a compaction divider offers for its checkpoint state (Mac + Companion).
public struct CompactionDividerDisplay: Equatable, Sendable {
    /// SF Symbol for the settled states (a running checkpoint shows a spinner instead).
    public let icon: String
    public let isRunning: Bool
    public let isFailed: Bool
    /// The digest card's sections of a completed checkpoint (empty sections dropped).
    public let sections: [CompactionDigestSection]
    /// The bridge text, shown as plain text only when the runtime sent no digest.
    public let summary: String?

    public var isExpandable: Bool { !sections.isEmpty || summary != nil }
}

/// A checkpoint row's presentation. The title is the runtime's own text (it is
/// already in the UI language), so only the state decides icon and disclosure.
public func compactionDividerDisplay(for checkpoint: CompactionCheckpointPresentation) -> CompactionDividerDisplay {
    let summary = checkpoint.summary?.trimmingCharacters(in: .whitespacesAndNewlines)
    let completed = checkpoint.status == "completed"
    let sections = completed ? (checkpoint.digest ?? []).filter { !$0.items.isEmpty } : []
    return CompactionDividerDisplay(
        icon: checkpoint.status == "failed" ? "exclamationmark.circle" : "rectangle.compress.vertical",
        isRunning: checkpoint.status == "running",
        isFailed: checkpoint.status == "failed",
        sections: sections,
        summary: completed && sections.isEmpty && summary?.isEmpty == false ? summary : nil
    )
}
