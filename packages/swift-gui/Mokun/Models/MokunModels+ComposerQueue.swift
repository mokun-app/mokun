// Models/MokunModels+ComposerQueue.swift
// Composer queue (runtime `ComposerQueueState[]`): follow-ups typed while the
// agent is generating. FIFO, never replaced; an item can be steered into the
// running agent at its next turn boundary.

import Foundation

/// One queued follow-up. `id` is stable per item — remove / edit / steer address it.
struct ComposerQueueItem: Codable, Equatable, Identifiable {
    let id: String
    let text: String
    let imageAttachmentIds: [String]?
    let documentAttachmentIds: [String]?
    let chatMcpServers: [String]?
    let goal: Bool?
    let queuedAt: Double?
    /// The user pressed Steer; the runtime injects it at the next turn boundary.
    let steer: Bool?
    /// Runtime-owned: false when the item must run through the full submit
    /// pipeline after the run (attachments, commands, /goal, new MCP
    /// servers). Absent on older runtimes → `true`. Never re-derived here.
    let steerable: Bool
    /// A UserPromptSubmit hook blocked a steer; the item stayed queued un-steered.
    let steerBlockedReason: String?

    enum CodingKeys: String, CodingKey {
        case id, text, imageAttachmentIds, documentAttachmentIds, chatMcpServers
        case goal, queuedAt, steer, steerable, steerBlockedReason
    }

    init(
        id: String,
        text: String,
        imageAttachmentIds: [String]? = nil,
        documentAttachmentIds: [String]? = nil,
        chatMcpServers: [String]? = nil,
        goal: Bool? = nil,
        queuedAt: Double? = nil,
        steer: Bool? = nil,
        steerable: Bool = true,
        steerBlockedReason: String? = nil
    ) {
        self.id = id
        self.text = text
        self.imageAttachmentIds = imageAttachmentIds
        self.documentAttachmentIds = documentAttachmentIds
        self.chatMcpServers = chatMcpServers
        self.goal = goal
        self.queuedAt = queuedAt
        self.steer = steer
        self.steerable = steerable
        self.steerBlockedReason = steerBlockedReason
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let queuedAt = try c.decodeIfPresent(Double.self, forKey: .queuedAt)
        // Pre-array runtimes sent no id; the single legacy item gets a stable one.
        id = try c.decodeIfPresent(String.self, forKey: .id)
            ?? "legacy-\(Int(queuedAt ?? 0))"
        text = try c.decodeIfPresent(String.self, forKey: .text) ?? ""
        imageAttachmentIds = try c.decodeIfPresent([String].self, forKey: .imageAttachmentIds)
        documentAttachmentIds = try c.decodeIfPresent([String].self, forKey: .documentAttachmentIds)
        chatMcpServers = try c.decodeIfPresent([String].self, forKey: .chatMcpServers)
        goal = try c.decodeIfPresent(Bool.self, forKey: .goal)
        self.queuedAt = queuedAt
        steer = try c.decodeIfPresent(Bool.self, forKey: .steer)
        steerable = (try? c.decodeIfPresent(Bool.self, forKey: .steerable)) ?? true
        let blocked = try? c.decodeIfPresent(String.self, forKey: .steerBlockedReason)
        steerBlockedReason = blocked?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false
            ? blocked : nil
    }

    var hasAttachments: Bool {
        !(imageAttachmentIds ?? []).isEmpty || !(documentAttachmentIds ?? []).isEmpty
    }

    var attachmentCount: Int {
        (imageAttachmentIds?.count ?? 0) + (documentAttachmentIds?.count ?? 0)
    }

    /// Decodes the wire queue. Current runtimes send an array; older ones sent
    /// `null` or one object — both decode (to `[]` / `[item]`) instead of
    /// dropping the whole state snapshot.
    static func decodeQueue<Key: CodingKey>(
        from container: KeyedDecodingContainer<Key>,
        forKey key: Key
    ) -> [ComposerQueueItem] {
        if let list = try? container.decodeIfPresent([ComposerQueueItem].self, forKey: key) {
            return list
        }
        if let single = try? container.decodeIfPresent(ComposerQueueItem.self, forKey: key) {
            return [single]
        }
        return []
    }

    /// Same lenient semantics as `decodeQueue`, for a raw `statePatch` value.
    static func decodeQueue(fromPatchValue value: Any) -> [ComposerQueueItem] {
        if value is NSNull { return [] }
        if let typed = value as? [ComposerQueueItem] { return typed }
        guard let data = try? JSONSerialization.data(withJSONObject: ["composerQueue": value]),
              let envelope = try? JSONDecoder().decode(PatchEnvelope.self, from: data) else { return [] }
        return envelope.composerQueue
    }

    private struct PatchEnvelope: Decodable {
        let composerQueue: [ComposerQueueItem]
        enum CodingKeys: String, CodingKey { case composerQueue }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            composerQueue = ComposerQueueItem.decodeQueue(from: c, forKey: .composerQueue)
        }
    }
}

/// Below this width of the queue, Steer and its waiting state show as icons with a tooltip.
enum ComposerQueueRowLayout {
    static let labelledMinWidth: CGFloat = 440

    static func iconOnlySteer(width: CGFloat) -> Bool {
        width > 0 && width < labelledMinWidth
    }
}

/// Pure presentation of one queue row (steer availability, labels, help copy).
struct ComposerQueueRowPresentation: Equatable, Identifiable {
    let id: String
    let displayText: String
    let attachmentCount: Int
    let isSteering: Bool
    let canSteer: Bool
    let steerHelp: String
    let canEdit: Bool
    /// Runtime note: a hook blocked the last steer of this item.
    let steerBlockedReason: String?

    static func make(item: ComposerQueueItem, locallySteering: Bool) -> ComposerQueueRowPresentation {
        let steering = item.steer == true || locallySteering
        let trimmed = item.text.trimmingCharacters(in: .whitespacesAndNewlines)
        let steerHelp: String
        if steering {
            steerHelp = String(localized: "Received. Mokun reads it when the current step is done.")
        } else if !item.steerable {
            steerHelp = String(localized: "Runs after the current task")
        } else {
            steerHelp = String(localized: "Send now — Mokun takes this in after its current step")
        }
        return ComposerQueueRowPresentation(
            id: item.id,
            displayText: trimmed.isEmpty ? String(localized: "(attachment)") : trimmed,
            attachmentCount: item.attachmentCount,
            isSteering: steering,
            canSteer: !steering && item.steerable,
            steerHelp: steerHelp,
            canEdit: !steering,
            steerBlockedReason: steering ? nil : item.steerBlockedReason
        )
    }

    /// FIFO rows, minus items the user already removed (optimistic).
    static func rows(
        queue: [ComposerQueueItem],
        hiddenIds: Set<String>,
        steeringIds: Set<String>
    ) -> [ComposerQueueRowPresentation] {
        queue
            .filter { !hiddenIds.contains($0.id) }
            .map { make(item: $0, locallySteering: steeringIds.contains($0.id)) }
    }

    /// User-facing copy for a refused `steerComposerQueue`.
    static func steerFailureMessage(reason: String?) -> String {
        switch reason {
        case "attachments_after_run":
            return String(localized: "Messages with attachments can't be sent now — they're sent after this run.")
        case "command_after_run":
            return String(localized: "Commands can't be sent now — this runs after the current task.")
        case "goal_after_run":
            return String(localized: "/goal messages can't be sent now — this runs after the current task.")
        case "mcp_servers_after_run":
            return String(localized: "Messages that add connectors can't be sent now — this runs after the current task.")
        case "not_found":
            return String(localized: "That message already left the queue.")
        default:
            return String(localized: "Could not send the queued message now.")
        }
    }
}
