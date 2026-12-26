// Models/MokunModels.swift
// Mirrors the AgentStore state from @mokun/runtime

import MokunGUIKit
import Foundation

// MARK: - Agent Store Models

enum ProviderHealth: String, Codable {
    case healthy = "healthy"
    case degraded = "degraded"
    case down = "down"

    /// A health value a newer runtime adds reads as degraded, never as an error.
    init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = Self(rawValue: raw) ?? .degraded
    }
}

enum StoreRole: String, Codable {
    case user = "user"
    case assistant = "assistant"
    case system = "system"
    case tool = "tool"
}

/// Who should see this store message in the chat UI (OpenCode synthetic analogue).
enum StoreMessageAudience: String, Codable {
    case user = "user"
    case control = "control"
}

struct StoreMessage: Codable, Identifiable {
    let id: String
    let order: Int
    let role: StoreRole
    let text: String
    let reasoning: String?
    let createdAt: TimeInterval
    /// Presentation audience. `.control` is harness-only and must not render.
    var audience: StoreMessageAudience? = nil
    /// System notices: language-free kind (runtime `NoticeKind`). Kept as the
    /// raw string so a value this build does not know never fails decoding.
    var noticeKind: String? = nil
    /// Structured args of the notice (e.g. `errorKind` on `run_failed`).
    var noticeArgs: [String: NoticeArgValue]? = nil
    let agentId: String?
    let toolName: String?
    let toolCallId: String?
    let toolCalls: [ToolCall]?
    /// Original file paths of images attached to this user message.
    /// Set by the backend when applyUserMessage is called with attachments.
    let attachmentPaths: [String]?
    /// Document attachments shown as compact chips. Extracted text is not sent
    /// back through this UI payload.
    let documentAttachments: [StoreDocumentAttachment]?
    /// True when the tool result indicates a failure.
    let isError: Bool?
    /// Bounded structured status from the contract airlock.
    var toolOutcome: ToolOutcomePresentation? = nil
    /// Checkpoint run started by this user message — enables per-message
    /// "Restore checkpoint" (rewinds files + conversation to before it).
    let checkpointRunId: String?
    /// Web sources behind this tool result (web_search hits / fetched pages),
    /// rendered as clickable chips under the row.
    let citations: [MessageCitation]?
    /// Safe structured inline UI rendered natively by Mokun.
    let inlineWidget: InlineWidget?
    /// Said or answered inside a talk session (runtime `speech/talk/talk-stamp.ts`).
    var talk: TalkStamp? = nil
    /// Set when another chat sent this user-role message (runtime `agent/session/session-messages.ts`).
    var fromSession: SessionMessageSender? = nil
    /// Canonical turn-step presentation from the runtime presentation plane.
    var presentation: MessagePresentation? = nil
    /// Finished-turn step timeline (same shape as liveTurnPresentation).
    var turnPresentation: LiveTurnPresentation? = nil
    /// Wire-only: runtime truncated `reasoning` for open. Expand may call `fetchMessageDetails`.
    var reasoningDeferred: Bool? = nil
    /// Wire-only: tool/system `text` truncated for open. Expand hydrates full body.
    var textDeferred: Bool? = nil
    /// Wire-only: the still-open note of a delivered answer, already taken out of `text`.
    var openWorkCard: OpenWorkCardPresentation? = nil
    /// Sub-agent run record on a run's start notice — status, steps, activity,
    /// usage — updated in place by the runtime (`presentation/sub-agent-run.ts`).
    var subAgentRun: SubAgentRunPresentation? = nil
    /// Compaction checkpoint on a `context_compacted` row — the stored side of a
    /// committed context bridge, updated in place by the runtime
    /// (`sessions/compaction-checkpoint.ts`).
    var compaction: CompactionCheckpointPresentation? = nil
    /// Plan-mode answer awaiting the runtime's `resolvePlanApproval` decision;
    /// the plan card renders on this row. Removed by the runtime once answered.
    var planApproval: Bool? = nil
    /// Wire-only: the actions the runtime offers on this row while the chat is idle
    /// (`agent/presentation/message-actions.ts`). Raw strings, like `noticeKind`, so a
    /// value this build does not know never fails decoding.
    var actions: [String]? = nil

    /// The runtime offers `action` on this row and no run is in flight (it refuses all of them then).
    func offers(_ action: StoreMessageAction, generating: Bool) -> Bool {
        !generating && actions?.contains(action.rawValue) == true
    }

    var isUser: Bool { role == .user }
    var isAssistant: Bool { role == .assistant }
    var isSystem: Bool { role == .system }
    var isTool: Bool { role == .tool }
}

/// The chat that sent a message, and the message without its model-facing envelope.
struct SessionMessageSender: Codable, Hashable {
    let sessionId: String
    let title: String?
    let body: String?
}

/// Which talk session a message belongs to: the session's start (epoch, as `createdAt`).
struct TalkStamp: Codable, Hashable {
    let startedAt: TimeInterval
}

/// A name in `StoreMessage.actions`.
enum StoreMessageAction: String {
    case regenerate, edit, fork, rewind
}

/// One `StoreMessage.noticeArgs` value (runtime `NoticeArgs`: string | number | boolean).
enum NoticeArgValue: Codable, Hashable {
    case string(String)
    case number(Double)
    case bool(Bool)

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if let value = try? container.decode(Bool.self) {
            self = .bool(value)
        } else if let value = try? container.decode(Double.self) {
            self = .number(value)
        } else {
            self = .string(try container.decode(String.self))
        }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .string(let value): try container.encode(value)
        case .number(let value): try container.encode(value)
        case .bool(let value): try container.encode(value)
        }
    }

    var stringValue: String? {
        if case .string(let value) = self { return value }
        return nil
    }
}

/// One tool step of a sub-agent run — titles and icons from the runtime's
/// tool presentation (no client label table).
struct SubAgentRunStepPresentation: Codable, Hashable, Identifiable {
    let id: String
    let toolName: String
    let title: String
    let subtitle: String?
    let icon: PresentationIcon
    /// `running` | `completed` | `failed`
    let phase: String
    let startedAt: TimeInterval
    let completedAt: TimeInterval?
    /// The page this step's write streams right now (same shape as `TurnStepSnapshot.designDraft`); live-only.
    var designDraft: DesignDraftStep? = nil
}

struct SubAgentRunUsage: Codable, Hashable {
    let promptTokens: Int?
    let completionTokens: Int?
    let costUsd: Double?
}

struct SubAgentRunPresentation: Codable, Hashable {
    let agentId: String
    let name: String
    /// Drink key of the agent's cup (`SubAgentIcon`); unknown or absent draws the fallback.
    var icon: String? = nil
    /// Tool call (`spawn_subagent` / `subagent_task`) that started this run: the step it anchors to.
    var spawnToolCallId: String? = nil
    /// The report the run handed the main agent, set when it finishes.
    var report: String? = nil
    /// `explore` | `general`
    let agentType: String
    let title: String
    let brief: String
    /// `running` | `completed` | `failed` | `interrupted`
    let status: String
    let resumed: Bool?
    let startedAt: TimeInterval
    let endedAt: TimeInterval?
    let activity: String?
    let steps: [SubAgentRunStepPresentation]
    let omittedSteps: Int?
    let turns: Int?
    let usage: SubAgentRunUsage?
}

struct ToolOutcomePresentation: Codable, Hashable {
    let status: String
    let fidelity: ToolFidelityReport?
    let error: ToolOutcomeError?
}

struct ToolFidelityReport: Codable, Hashable {
    let requested: [String: Int]
    let delivered: [String: Int]
    let dropped: [ToolFidelityDrop]
    let normalizations: [String]
}

struct ToolFidelityDrop: Codable, Hashable {
    let what: String
    let why: String
    let remedy: String
}

struct ToolOutcomeError: Codable, Hashable {
    let code: String
    let message: String
    let retryable: Bool?
}

struct InlineWidget: Codable, Hashable {
    let kind: String
    /// Set by the runtime for widgets a client draws specially (`artifact_quality`).
    var role: String? = nil
    let title: String
    let subtitle: String?
    let columns: [InlineWidgetColumn]?
    let rows: [[String: InlineWidgetValue]]?
    let metrics: [InlineWidgetMetric]?
    let items: [InlineWidgetItem]?
    /// Follow-up buttons; the text is the message a click sends (`chooseInlineWidgetReply`).
    var replies: [String]? = nil
    /// chart: the runtime's drawing in host ink (`currentColor`, `chart-svg.ts`).
    var chartSvg: String? = nil
    /// Set once the widget was answered — every other target is inert.
    var chosen: InlineWidgetChoice? = nil
}

extension InlineWidget {
    /// An artifact QA verdict. Legacy: transcripts stored before the runtime
    /// sent `role` carry only the display title.
    var isArtifactQuality: Bool {
        role == "artifact_quality" || (role == nil && title == "Artifact QA")
    }
}

/// The answered target of a widget: an item index or a follow-up reply index.
struct InlineWidgetChoice: Codable, Hashable {
    var item: Int? = nil
    var reply: Int? = nil
}

struct InlineWidgetColumn: Codable, Hashable, Identifiable {
    let key: String
    let label: String
    let numeric: Bool?

    var id: String { key }
}

struct InlineWidgetMetric: Codable, Hashable, Identifiable {
    let label: String
    let value: String
    let detail: String?
    let tone: String?

    var id: String { "\(label)-\(value)" }
}

struct InlineWidgetItem: Codable, Hashable, Identifiable {
    let title: String
    let subtitle: String?
    let detail: String?
    let status: String?
    let tone: String?
    let imageUrl: String?
    let linkUrl: String?
    /// Clicking the item sends this as the user's next message.
    var reply: String? = nil

    var id: String { "\(title)-\(subtitle ?? "")-\(imageUrl ?? "")-\(status ?? "")" }
}

struct InlineWidgetValue: Codable, Hashable {
    let text: String

    init(_ text: String) {
        self.text = text
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() {
            text = ""
        } else if let value = try? container.decode(String.self) {
            text = value
        } else if let value = try? container.decode(Int.self) {
            text = String(value)
        } else if let value = try? container.decode(UInt64.self) {
            text = String(value)
        } else if let value = try? container.decode(Double.self) {
            text = Int(exactly: value).map(String.init) ?? String(value)
        } else if let value = try? container.decode(Bool.self) {
            text = value ? "Yes" : "No"
        } else {
            text = ""
        }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(text)
    }
}

/// A web source cited by a tool result. Mirrors MessageCitation in @mokun/runtime.
struct MessageCitation: Codable, Identifiable, Hashable {
    let url: String
    let title: String?
    let publishedAt: String?
    var snippet: String? = nil
    /// The site's icon as a raster `data:` URL — the runtime sets it only on a page it loaded.
    var favicon: String? = nil

    var id: String { url }

    /// Hostname without "www.", e.g. "devblogs.microsoft.com" — chip label.
    var domain: String {
        // Attachment citations are `file:///…/uploads/…/Report.pdf#page=3` — label by filename.
        if let parsed = URL(string: url), parsed.isFileURL, !parsed.lastPathComponent.isEmpty {
            return parsed.lastPathComponent
        }
        guard let host = URL(string: url)?.host else { return url }
        return host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
    }
}

struct ToolCall: Codable {
    let id: String
    let type: String
    let function: ToolCallFunction
}

struct ToolCallFunction: Codable {
    let name: String
    let arguments: String
}

struct AttachmentLimitation: Codable, Equatable {
    let code: String
    let message: String
}

/// A picked context reference instead of a file (the browser pane's element
/// picker, runtime `StoreAttachmentReference`): shown as a reference chip and
/// never listed among the chat's files.
struct AttachmentReference: Codable, Hashable {
    let kind: String
    let url: String
    var title: String? = nil
    let tag: String
    let selector: String
    var role: String? = nil
    var name: String? = nil

    /// What the user saw on the element (accessible name), else nothing.
    var caption: String? { name?.nilIfEmpty }

    /// Hover text: page and selector.
    var detail: String {
        [title?.nilIfEmpty, url, selector].compactMap { $0 }.joined(separator: "\n")
    }
}

/// One wire shape for every admitted attachment (`attach` result
/// `attachment` and `state.attachments` rows). Kind/status fields are
/// runtime-owned and optional so older runtimes still decode.
struct StoreAttachment: Codable, Identifiable {
    let id: String
    let label: String
    let originalPath: String?
    /// `"image"` | `"document"` — decided by the runtime from file content.
    var kind: String? = nil
    /// `image` | `document` | `tabular` | `archive` | `audio` | `video` | `binary`.
    var mediaClass: String? = nil
    var mediaType: String? = nil
    var bytes: Int? = nil
    /// `"ready"` | `"limited"`.
    var status: String? = nil
    var chars: Int? = nil
    var limitation: AttachmentLimitation? = nil
    var reference: AttachmentReference? = nil

    var isImage: Bool { kind == "image" }
    var isLimited: Bool { status == "limited" }
}

struct StoreDocumentAttachment: Codable, Identifiable {
    let id: String
    let filename: String
    let chars: Int?
    let originalPath: String?
    var reference: AttachmentReference? = nil
}

struct SubAgentInfo: Codable, Equatable {
    let id: String
    let name: String
    /// Drink key of the agent's cup (`SubAgentIcon`).
    var icon: String? = nil
    let type: String
    let status: String
    let goal: String
    let currentAction: String?
}

struct TodoItem: Codable, Identifiable {
    let id: String
    let content: String                          // runtime field name
    let status: String                           // "pending" | "in_progress" | "completed" | "cancelled"
    /// Structured obligation class from runtime (`work` | `verify_project` | `verify_runtime`).
    let kind: String?
    /// Ask/submit obligation epoch — prior-epoch items stay visible but do not gate Done.
    let obligationEpochId: String?
    /// Runtime fact (`projectTodosForWire`): the item belongs to the current submit.
    /// `false` marks a plan of an earlier turn — history, never the step in play.
    /// Absent on an older runtime: read as current.
    let current: Bool?

    var isCurrent: Bool    { current ?? true }
    var isCompleted: Bool  { status == "completed" }
    var isInProgress: Bool { status == "in_progress" }
    var isCancelled: Bool  { status == "cancelled" }
    var isOpenWork: Bool   { status == "pending" || status == "in_progress" }

    init(
        id: String,
        content: String,
        status: String,
        kind: String? = nil,
        obligationEpochId: String? = nil,
        current: Bool? = nil
    ) {
        self.id = id
        self.content = content
        self.status = status
        self.kind = kind
        self.obligationEpochId = obligationEpochId
        self.current = current
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        content = try c.decode(String.self, forKey: .content)
        status = try c.decode(String.self, forKey: .status)
        kind = try c.decodeIfPresent(String.self, forKey: .kind)
        obligationEpochId = try c.decodeIfPresent(String.self, forKey: .obligationEpochId)
        current = try c.decodeIfPresent(Bool.self, forKey: .current)
    }

    private enum CodingKeys: String, CodingKey {
        case id, content, status, kind, obligationEpochId, current
    }
}

