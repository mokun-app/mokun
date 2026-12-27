import MokunGUIKit
import Foundation

// Decodable subset of the companion IPC contract. Golden fixtures captured
// from a live companion runtime live in ../Fixtures — regenerate them when
// IPC_PROTOCOL_VERSION bumps and keep these models in sync.

struct CompanionHost: Identifiable, Codable, Hashable {
    var id: UUID = UUID()
    var name: String
    /// Base URL like `https://192.168.1.20:8790` (no trailing slash).
    var baseURL: String
    /// SHA-256 of the Mac's certificate (lowercase hex), pinned for every
    /// connection. Nil on a Mac saved before pairing pinned certificates.
    var fingerprint: String? = nil
    /// Mac or PC, read from the runtime on every connect; a host saved before that is a Mac.
    var kind: HostKind = .mac
    /// Other origins the same Mac answers on (Tailscale, ...); `baseURL` is the one it was paired on.
    var alternateURLs: [String] = []

    init(
        id: UUID = UUID(), name: String, baseURL: String, fingerprint: String? = nil, kind: HostKind = .mac,
        alternateURLs: [String] = []
    ) {
        self.id = id
        self.name = name
        self.baseURL = baseURL
        self.fingerprint = fingerprint
        self.kind = kind
        self.alternateURLs = alternateURLs
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(UUID.self, forKey: .id)
        name = try c.decode(String.self, forKey: .name)
        baseURL = try c.decode(String.self, forKey: .baseURL)
        fingerprint = try c.decodeIfPresent(String.self, forKey: .fingerprint)
        kind = try c.decodeIfPresent(HostKind.self, forKey: .kind) ?? .mac
        alternateURLs = try c.decodeIfPresent([String].self, forKey: .alternateURLs) ?? []
    }

    /// A Mac saved by an earlier version speaks plain HTTP with one shared
    /// token; the Mac no longer accepts that, so it has to be paired again.
    var needsPairing: Bool {
        fingerprint == nil || URL(string: baseURL)?.scheme?.lowercased() != "https"
    }
}

struct SessionSummary: Codable, Identifiable, Hashable {
    let id: String
    let title: String?
    let projectName: String?
    let messageCount: Int?
    let updatedAt: Double?
    /// Companion-enriched fields (chat-only + project grouping, Phase 6/8).
    let projectId: String?
    let workspaceRoot: String?
    let kind: String?
    let projectIcon: String?
    let projectColor: String?
    let projectPinned: Bool?
    /// Runtime filing (`session-list-filing.ts`, ms epoch): archived chats leave
    /// the main list, pinned ones lead it. Rows arrive in the runtime's order.
    var archivedAt: Double? = nil
    var pinnedAt: Double? = nil
    /// Set on agent run chats (`session-run-origin.ts`); absent on chats the user started.
    var origin: CompanionRunOrigin? = nil
    /// The chat's last answer sentence, cut by the runtime (`readSessionPreview`); absent for a chat without one.
    var preview: String? = nil
    /// The chat's project is a Design-tab project; the phone shows none of those.
    var projectDesign: Bool? = nil
    /// The chat exists, but the drive or share holding its folder is not mounted on the computer right
    /// now: its stored copy reads, its repo's runtime cannot start.
    var unavailable: Bool? = nil

    var isUnavailable: Bool { unavailable == true }
    var isArchived: Bool { archivedAt != nil }
    var isPinned: Bool { pinnedAt != nil }

    /// For a Mac that sends no `unlisted` ids (`droppedChats`): whether this row leaving the chat list says
    /// the phone may no longer see the chat. The Mac lists an empty chat only while it is focused and an
    /// agent's run chat only while it matters, so theirs does not; a code run chat still leaves with the
    /// other code chats.
    var leavesListOnlyWhenGone: Bool { messageCount != 0 && (kind == "code" || origin?.isRun != true) }

    /// The row label; a missing or blank title reads as one default, whichever list shows it.
    var displayTitle: String {
        title?.trimmingCharacters(in: .whitespacesAndNewlines).nilIfEmpty ?? String(localized: "Untitled chat")
    }
}

/// Which agent started a chat and how. Never fails the session row that carries it: a shape this build
/// cannot read has an empty `agent`, which counts as "not a run chat".
struct CompanionRunOrigin: Codable, Hashable {
    var agent = ""
    /// `mention`, `schedule`, `folder`, `manual`, `test`, `external` or a kind a newer Mac adds.
    var trigger = ""

    var isRun: Bool { !agent.isEmpty }

    private enum CodingKeys: String, CodingKey { case agent, trigger }

    init(agent: String = "", trigger: String = "") {
        self.agent = agent
        self.trigger = trigger
    }

    init(from decoder: Decoder) throws {
        let c = try? decoder.container(keyedBy: CodingKeys.self)
        agent = (try? c?.decodeIfPresent(String.self, forKey: .agent)) ?? ""
        trigger = (try? c?.decodeIfPresent(String.self, forKey: .trigger)) ?? ""
    }
}

/// Marks a message as part of a talk session; every message of one session carries the same `startedAt`.
struct TalkStamp: Codable, Hashable {
    /// When the session began (ms since 1970).
    let startedAt: Double
}

struct ChatMessage: Codable, Identifiable, Hashable {
    let id: String
    let role: String
    let text: String?
    let reasoning: String?
    let createdAt: Double?
    let order: Int?
    /// Present on a user message that started a checkpointed run (rewind target).
    var checkpointRunId: String? = nil
    /// Tool-call linkage + structured presentation for the Cursor-style turn rail.
    var toolCallId: String? = nil
    var toolName: String? = nil
    /// The calls an assistant row made; a row with any is a carrier whose prose the turn's rail paints.
    var toolCalls: [ChatToolCallRef]? = nil
    var isError: Bool? = nil
    var presentation: MessagePresentation? = nil
    /// Set on the assistant message that finished a turn — the finished rail.
    var turnPresentation: LiveTurnPresentation? = nil
    /// Wire-only: truncated reasoning for open; expand may fetch full body.
    var reasoningDeferred: Bool? = nil
    /// Wire-only: a user / assistant body over the wire cap arrives as a bounded
    /// preview; `fetchMessageDetails` returns the whole text.
    var textDeferred: Bool? = nil
    /// Wire-only: the still-open note of a delivered answer, already taken out of `text`.
    var openWorkCard: OpenWorkCardPresentation? = nil
    /// Durable paths of images sent with this user message.
    var attachmentPaths: [String]? = nil
    /// Documents sent with this user message (chips only; text stays on the Mac).
    var documentAttachments: [MessageDocumentAttachment]? = nil
    /// Sources behind an assistant answer (web pages or `file://` paths on the Mac).
    var citations: [MessageCitation]? = nil
    /// Plan-mode answer awaiting the Mac's `resolvePlanApproval` decision; the
    /// plan card renders on this row. Removed by the runtime once answered.
    var planApproval: Bool? = nil
    /// Compaction checkpoint on a `context_compacted` system row, updated in
    /// place by the runtime (`sessions/compaction-checkpoint.ts`); `text` is its
    /// localized title.
    var compaction: CompactionCheckpointPresentation? = nil
    /// Sub-agent run record on a run's start notice, updated in place by the runtime; the rail's
    /// agent row reads it (the notice itself is no transcript row on the phone).
    var subAgentRun: CompanionSubAgentRun? = nil
    /// Wire-only: the actions the runtime offers on this row while the chat is idle
    /// (`agent/presentation/message-actions.ts`). The phone paints regenerate, edit and
    /// rewind; names it does not know are ignored.
    var actions: [String]? = nil
    /// Set on the user and assistant messages of a spoken conversation (runtime `talk-stamp.ts`).
    var talk: TalkStamp? = nil
    /// Kind of a system notice and, for a failure, its finished title, summary and icon.
    var noticeKind: String? = nil
    var noticeArgs: FailureNoticeArgs? = nil
    /// Runtime `StoreMessageAudience`; `control` rows are harness-only and never render. Omitted = the person.
    var audience: String? = nil

    var isControlRow: Bool { audience == "control" }

    var failureRow: FailureNoticeRow? { FailureNoticeRow(noticeKind: noticeKind, text: text, args: noticeArgs) }

    /// The runtime offers `action` on this row and no run is in flight (it refuses all of them then).
    func offers(_ action: String, generating: Bool) -> Bool {
        !generating && actions?.contains(action) == true
    }

    /// Rows the phone draws: the conversation itself, a compaction divider and
    /// an e-mail draft card. Other system notices and tool rows stay Mac-only.
    var isTranscriptRow: Bool {
        !isControlRow
            && (role == "user" || role == "assistant" || (role == "system" && compaction != nil)
                || emailDraft != nil)
            && !isHollowAssistantRow
    }

    /// An assistant row with nothing to draw: the carrier of a tool call, whose thoughts and steps
    /// already sit on the rail of the turn's final answer.
    var isHollowAssistantRow: Bool {
        role == "assistant" && (text ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && turnPresentation == nil && (citations ?? []).isEmpty && planApproval != true
            && openWorkCard == nil
            && attachmentChips.isEmpty
    }

    /// The editable e-mail card a `draft_email` row carries (decided by the
    /// structured field, never the tool name).
    var emailDraft: EmailDraftPresentation? { presentation?.emailDraft }
}

/// Where e-mail draft cards sit in the transcript: at the END of their turn,
/// after its answer and before the next user message, as on the Mac. The tool
/// row itself comes before the answer in message order.
enum EmailDraftPlacement {
    static func placed(_ rows: [ChatMessage]) -> [ChatMessage] {
        var placed: [ChatMessage] = []
        var cards: [ChatMessage] = []
        for row in rows {
            if row.emailDraft != nil {
                cards.append(row)
                continue
            }
            if row.role == "user" {
                placed += cards
                cards = []
            }
            placed.append(row)
        }
        return placed + cards
    }
}

/// Which plan turn's card may be answered: the newest marked one, and only
/// while this chat is in plan mode. The runtime retires older marks, but an
/// older snapshot or a restored transcript can still carry them.
enum PlanApprovalVisibility {
    static func answerableMessageId(
        in messages: [ChatMessage], approvalMode: CompanionApprovalMode?
    ) -> String? {
        guard approvalMode == .plan else { return nil }
        return messages.last(where: { $0.planApproval == true })?.id
    }
}

/// The plan card's decision, sent through the runtime-owned `resolvePlanApproval`.
enum PlanApprovalDecision: String, Sendable {
    case approve
    case requestChanges = "request_changes"
}

/// Runtime `StoreMessage.citations` row (`agent/presentation/formatters/citations.ts`).
struct MessageCitation: Codable, Hashable {
    let url: String
    var title: String? = nil
    var snippet: String? = nil
    /// The site's icon as a raster `data:` URL (`BrowserPaneFavicon`) — the runtime sets it only on a
    /// page it loaded.
    var favicon: String? = nil

    /// http(s) sources open in the browser; `file://` points at a path on the
    /// Mac, which the phone cannot open.
    var webURL: URL? {
        guard let parsed = URL(string: url),
              let scheme = parsed.scheme?.lowercased(),
              scheme == "http" || scheme == "https" else { return nil }
        return parsed
    }

    var displayTitle: String {
        if let title, !title.trimmingCharacters(in: .whitespaces).isEmpty { return title }
        if let parsed = URL(string: url) {
            if parsed.isFileURL { return parsed.lastPathComponent }
            if let host = parsed.host(), !host.isEmpty { return host }
        }
        return url
    }
}

struct CompanionMessagesDelta: Codable {
    var upsert: [ChatMessage] = []
    var removeIds: [String]? = nil
}

/// Incremental live-rail update (runtime `ipc/live-turn-delta.ts`). Same turn:
/// upsert/remove steps by id; a different `turnId` starts a fresh rail.
/// `collapseSummary` / `groups` / `filesChanged` / `bodiesDeferred` distinguish absent (unchanged) from
/// explicit `null` (cleared). The runtime's `collapsePhrases` / `deliverableFiles` draw nothing on the phone.
struct CompanionLiveTurnDelta: Codable {
    var turnId: String
    var upsertSteps: [TurnStepSnapshot] = []
    var removeStepIds: [String]? = nil
    var startedAt: TimeInterval? = nil
    var collapseSummary: String? = nil
    var collapseSummaryPatched = false
    var groups: [TurnGroup]? = nil
    var groupsPatched = false
    var filesChanged: TurnFilesChangedSummary? = nil
    var filesChangedPatched = false
    var bodiesDeferred: Bool? = nil
    var bodiesDeferredPatched = false

    private enum CodingKeys: String, CodingKey {
        case turnId, upsertSteps, removeStepIds, startedAt, collapseSummary, groups, filesChanged
        case bodiesDeferred
    }

    init(turnId: String, upsertSteps: [TurnStepSnapshot] = [], removeStepIds: [String]? = nil) {
        self.turnId = turnId
        self.upsertSteps = upsertSteps
        self.removeStepIds = removeStepIds
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        turnId = try c.decode(String.self, forKey: .turnId)
        upsertSteps = try c.decodeIfPresent([TurnStepSnapshot].self, forKey: .upsertSteps) ?? []
        removeStepIds = try c.decodeIfPresent([String].self, forKey: .removeStepIds)
        startedAt = try c.decodeIfPresent(TimeInterval.self, forKey: .startedAt)
        collapseSummary = try c.decodeIfPresent(String.self, forKey: .collapseSummary)
        collapseSummaryPatched = c.contains(.collapseSummary)
        groups = try c.decodeIfPresent([TurnGroup].self, forKey: .groups)
        groupsPatched = c.contains(.groups)
        filesChanged = try c.decodeIfPresent(TurnFilesChangedSummary.self, forKey: .filesChanged)
        filesChangedPatched = c.contains(.filesChanged)
        bodiesDeferred = try c.decodeIfPresent(Bool.self, forKey: .bodiesDeferred)
        bodiesDeferredPatched = c.contains(.bodiesDeferred)
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(turnId, forKey: .turnId)
        try c.encode(upsertSteps, forKey: .upsertSteps)
        try c.encodeIfPresent(removeStepIds, forKey: .removeStepIds)
        try c.encodeIfPresent(startedAt, forKey: .startedAt)
        if collapseSummaryPatched { try c.encode(collapseSummary, forKey: .collapseSummary) }
        if groupsPatched { try c.encode(groups, forKey: .groups) }
        if filesChangedPatched { try c.encode(filesChanged, forKey: .filesChanged) }
        if bodiesDeferredPatched { try c.encode(bodiesDeferred, forKey: .bodiesDeferred) }
    }

    func applied(to current: LiveTurnPresentation?) -> LiveTurnPresentation {
        let base = current?.turnId == turnId ? current : nil
        var steps = base?.steps ?? []
        if let removeStepIds, !removeStepIds.isEmpty {
            let remove = Set(removeStepIds)
            steps.removeAll { remove.contains($0.id) }
        }
        for step in upsertSteps {
            if let index = steps.firstIndex(where: { $0.id == step.id }) {
                steps[index] = step
            } else {
                steps.append(step)
            }
        }
        return LiveTurnPresentation(
            turnId: turnId,
            steps: steps,
            startedAt: startedAt ?? base?.startedAt ?? Date().timeIntervalSince1970 * 1000,
            collapseSummary: collapseSummaryPatched ? collapseSummary : base?.collapseSummary,
            groups: groupsPatched ? groups : base?.groups,
            filesChanged: filesChangedPatched ? filesChanged : base?.filesChanged,
            bodiesDeferred: bodiesDeferredPatched ? bodiesDeferred : base?.bodiesDeferred
        )
    }
}

/// Subset of the runtime's broadcast `StateSnapshot`. Every field optional so
/// the same struct decodes both full `state` payloads and partial `statePatch`
/// payloads; `apply(patch:)` merges the non-nil fields.
struct CompanionState: Codable {
    var messages: [ChatMessage]?
    var sessionId: String?
    var generating: Bool?
    var generationPhase: String?
    /// Why the last turn failed or stopped (`failed` / `stopped` phase); patchable.
    var generationNotice: String?
    /// The runtime's verdict on whether Continue is offered (idle chat with a
    /// resumable run); the phone applies no rule of its own.
    var canResumeGeneration: Bool?
    var streamingText: String?
    var streamingReasoning: String?
    var completionTokens: Int?
    var activeModel: String?
    var availableModels: [String]?
    var activeProvider: String?
    /// Absent on a Mac that predates the field; the picker then falls back to `availableModels`.
    var modelChoices: [CompanionModelChoice]?
    var isLoading: Bool?
    var activeTool: String?
    var activeToolCallId: String?
    /// In-flight turn rail (Cursor-style tool timeline); patchable key.
    var liveTurnPresentation: LiveTurnPresentation?
    /// Incremental live-rail steps; applied onto `liveTurnPresentation`.
    var liveTurnDelta: CompanionLiveTurnDelta?
    /// Incremental transcript upserts during generation (avoids full resync).
    var messagesDelta: CompanionMessagesDelta?
    var attachments: [PendingAttachment]?
    var chatThinkingCapabilities: ThinkingCapabilities?
    /// The level the active model really runs at, resolved by the runtime; nil from older runtimes.
    var chatThinkingEffective: String?
    var pendingPermission: PendingPermission?
    var pendingUserInput: PendingUserInput?
    /// Tool-surface diagnostics (patchable; `null` clears). The companion
    /// reads just the read-only chat capability catalog.
    var toolDiagnostics: CompanionToolDiagnostics?
    /// Session todo list (patchable) and skills in play (full `state` only).
    var todos: [CompanionTodo]?
    var activeSkills: [CompanionActiveSkill]?
    /// Follow-ups queued while a turn generates, FIFO (always present on the
    /// wire; empty when nothing is queued). A patch that carries the key
    /// replaces the list.
    var composerQueue: [CompanionComposerQueueItem] = []
    /// How much this chat asks before acting (full `state` only; always on
    /// the wire). Missing or unknown decodes as the runtime default.
    var approvalMode: CompanionApprovalMode = .acceptEdits
    /// Context window meter: `contextTokens`, the limit and its source are patchable.
    var contextTokens: Int?
    var maxContextTokens: Int?
    /// Runtime `contextWindowSource`; `assumed` = nothing reported the window.
    var contextWindowSource: String?
    /// Runtime `contextUsageLevel` (patchable, travels with `contextTokens`); nil on older runtimes.
    var contextUsageLevel: String?
    /// Mac folder indexing progress (read-only chip on the phone).
    var folderIndexProgress: CompanionFolderIndexProgress?
    /// Every live chat's status, the focused one included (patchable; a patch
    /// carries the whole map). Rendered by the chat list.
    var sessionActivity: [String: CompanionSessionActivity]?
    /// Agent runs waiting on the user, the global pause and the roster (patchable; null when the Mac wires none).
    var agentsStatus: CompanionAgentsStatus?
    /// The model's background commands, program names only (full `state` only; the Mac polls its own list).
    var backgroundTasks: [CompanionBackgroundTask]?
    /// The focused chat leaves nothing behind (full `state` only; it changes with `sessionId`).
    var incognito: Bool?
    /// Talk mode of the focused chat (patchable; `null` = off).
    var talk: CompanionTalkState?

    /// Patchable keys are `T | null` in the broadcast: a patch carries an
    /// explicit `null` when a field clears (tool finished, streaming ended).
    /// Plain optional decoding folds that null into "key absent", which would
    /// leave the stale value stuck on screen — so decoding records key presence
    /// separately and `apply(patch:)` clears whenever the key was present.
    private(set) var generatingPatched = false
    private(set) var generationPhasePatched = false
    private(set) var generationNoticePatched = false
    private(set) var canResumeGenerationPatched = false
    private(set) var contextTokensPatched = false
    private(set) var contextUsageLevelPatched = false
    private(set) var streamingTextPatched = false
    private(set) var streamingTextAppend: String?
    private(set) var streamingTextAppendPatched = false
    private(set) var streamingReasoningPatched = false
    private(set) var streamingReasoningAppend: String?
    private(set) var streamingReasoningAppendPatched = false
    private(set) var completionTokensPatched = false
    private(set) var isLoadingPatched = false
    private(set) var activeToolPatched = false
    private(set) var activeToolCallIdPatched = false
    private(set) var liveTurnPresentationPatched = false
    private(set) var messagesDeltaPatched = false
    private(set) var folderIndexProgressPatched = false
    private(set) var sessionActivityPatched = false
    private(set) var composerQueuePatched = false
    private(set) var todosPatched = false
    private(set) var agentsStatusPatched = false
    private(set) var pendingPermissionPatched = false
    private(set) var approvalModePatched = false
    private(set) var attachmentsPatched = false
    private(set) var toolDiagnosticsPatched = false
    private(set) var maxContextTokensPatched = false
    private(set) var contextWindowSourcePatched = false
    private(set) var talkPatched = false

    init() {}

    private enum CodingKeys: String, CodingKey, CaseIterable {
        case messages, sessionId, generating, generationPhase, generationNotice, canResumeGeneration
        case streamingText, streamingTextAppend, streamingReasoning, streamingReasoningAppend
        case completionTokens
        case activeModel, availableModels, activeProvider, modelChoices, isLoading, activeTool, activeToolCallId
        case liveTurnPresentation, liveTurnDelta, messagesDelta
        case attachments, chatThinkingCapabilities, chatThinkingEffective, pendingPermission, pendingUserInput
        case toolDiagnostics
        case todos, activeSkills, composerQueue, approvalMode, contextTokens, maxContextTokens
        case contextWindowSource, contextUsageLevel
        case folderIndexProgress, sessionActivity, agentsStatus, incognito, backgroundTasks, talk
    }

    /// Wire keys this client decodes. The contract test compares it against
    /// `contracts/agent-state-patchable-keys.json`.
    static var decodedWireKeys: Set<String> { Set(CodingKeys.allCases.map(\.rawValue)) }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        messages = try c.decodeIfPresent([ChatMessage].self, forKey: .messages)
        sessionId = try c.decodeIfPresent(String.self, forKey: .sessionId)
        generating = try c.decodeIfPresent(Bool.self, forKey: .generating)
        generatingPatched = c.contains(.generating)
        generationPhase = try c.decodeIfPresent(String.self, forKey: .generationPhase)
        generationPhasePatched = c.contains(.generationPhase)
        generationNotice = try c.decodeIfPresent(String.self, forKey: .generationNotice)
        generationNoticePatched = c.contains(.generationNotice)
        canResumeGeneration = try? c.decodeIfPresent(Bool.self, forKey: .canResumeGeneration)
        canResumeGenerationPatched = c.contains(.canResumeGeneration)
        streamingText = try c.decodeIfPresent(String.self, forKey: .streamingText)
        streamingTextPatched = c.contains(.streamingText)
        streamingTextAppend = try c.decodeIfPresent(String.self, forKey: .streamingTextAppend)
        streamingTextAppendPatched = c.contains(.streamingTextAppend)
        streamingReasoning = try c.decodeIfPresent(String.self, forKey: .streamingReasoning)
        streamingReasoningPatched = c.contains(.streamingReasoning)
        streamingReasoningAppend = try c.decodeIfPresent(String.self, forKey: .streamingReasoningAppend)
        streamingReasoningAppendPatched = c.contains(.streamingReasoningAppend)
        completionTokens = try c.decodeIfPresent(Int.self, forKey: .completionTokens)
        completionTokensPatched = c.contains(.completionTokens)
        activeModel = try c.decodeIfPresent(String.self, forKey: .activeModel)
        availableModels = try c.decodeIfPresent([String].self, forKey: .availableModels)
        activeProvider = try? c.decodeIfPresent(String.self, forKey: .activeProvider)
        modelChoices = try? c.decodeIfPresent([CompanionModelChoice].self, forKey: .modelChoices)
        isLoading = try c.decodeIfPresent(Bool.self, forKey: .isLoading)
        isLoadingPatched = c.contains(.isLoading)
        activeTool = try c.decodeIfPresent(String.self, forKey: .activeTool)
        activeToolPatched = c.contains(.activeTool)
        activeToolCallId = try c.decodeIfPresent(String.self, forKey: .activeToolCallId)
        activeToolCallIdPatched = c.contains(.activeToolCallId)
        liveTurnPresentation = try c.decodeIfPresent(LiveTurnPresentation.self, forKey: .liveTurnPresentation)
        liveTurnPresentationPatched = c.contains(.liveTurnPresentation)
        // A rail step this build cannot decode must not drop the whole patch —
        // the same frame usually carries the answer-text append.
        liveTurnDelta = try? c.decodeIfPresent(CompanionLiveTurnDelta.self, forKey: .liveTurnDelta)
        messagesDelta = try c.decodeIfPresent(CompanionMessagesDelta.self, forKey: .messagesDelta)
        messagesDeltaPatched = c.contains(.messagesDelta)
        // Chip rows are a hint surface — a new field shape must not drop the frame.
        attachments = try? c.decodeIfPresent([PendingAttachment].self, forKey: .attachments)
        attachmentsPatched = c.contains(.attachments)
        chatThinkingCapabilities = try c.decodeIfPresent(
            ThinkingCapabilities.self, forKey: .chatThinkingCapabilities)
        chatThinkingEffective = try? c.decodeIfPresent(String.self, forKey: .chatThinkingEffective)
        pendingPermission = try c.decodeIfPresent(PendingPermission.self, forKey: .pendingPermission)
        pendingPermissionPatched = c.contains(.pendingPermission)
        pendingUserInput = try c.decodeIfPresent(PendingUserInput.self, forKey: .pendingUserInput)
        // Diagnostics are a hint surface — an unexpected shape must never
        // drop the state frame that carries the transcript.
        toolDiagnostics = try? c.decodeIfPresent(CompanionToolDiagnostics.self, forKey: .toolDiagnostics)
        toolDiagnosticsPatched = c.contains(.toolDiagnostics)
        // Run-status hint surfaces: a shape drift must not drop the frame either.
        todos = try? c.decodeIfPresent([CompanionTodo].self, forKey: .todos)
        todosPatched = c.contains(.todos)
        activeSkills = try? c.decodeIfPresent([CompanionActiveSkill].self, forKey: .activeSkills)
        composerQueue = CompanionComposerQueueItem.decodeQueue(from: c, forKey: .composerQueue)
        composerQueuePatched = c.contains(.composerQueue)
        approvalMode = CompanionApprovalMode.lenient(
            try? c.decodeIfPresent(String.self, forKey: .approvalMode))
        approvalModePatched = c.contains(.approvalMode)
        contextTokens = try? c.decodeIfPresent(Int.self, forKey: .contextTokens)
        contextTokensPatched = c.contains(.contextTokens)
        maxContextTokens = try? c.decodeIfPresent(Int.self, forKey: .maxContextTokens)
        maxContextTokensPatched = c.contains(.maxContextTokens)
        contextWindowSource = try? c.decodeIfPresent(String.self, forKey: .contextWindowSource)
        contextWindowSourcePatched = c.contains(.contextWindowSource)
        contextUsageLevel = try? c.decodeIfPresent(String.self, forKey: .contextUsageLevel)
        contextUsageLevelPatched = c.contains(.contextUsageLevel)
        folderIndexProgress = try? c.decodeIfPresent(CompanionFolderIndexProgress.self, forKey: .folderIndexProgress)
        folderIndexProgressPatched = c.contains(.folderIndexProgress)
        sessionActivity = try? c.decodeIfPresent(
            [String: CompanionSessionActivity].self, forKey: .sessionActivity)
        sessionActivityPatched = c.contains(.sessionActivity)
        agentsStatus = try? c.decodeIfPresent(CompanionAgentsStatus.self, forKey: .agentsStatus)
        agentsStatusPatched = c.contains(.agentsStatus)
        incognito = try? c.decodeIfPresent(Bool.self, forKey: .incognito)
        backgroundTasks = try? c.decodeIfPresent([CompanionBackgroundTask].self, forKey: .backgroundTasks)
        // A shape drift of this hint surface must not drop the frame that carries the transcript.
        talk = try? c.decodeIfPresent(CompanionTalkState.self, forKey: .talk)
        talkPatched = c.contains(.talk)
    }

    mutating func apply(patch: CompanionState) {
        // Full `messages` still arrives via full `state` broadcasts.
        if let v = patch.messages { messages = v }
        if let v = patch.sessionId { sessionId = v }
        if let v = patch.activeModel { activeModel = v }
        if let v = patch.activeProvider { activeProvider = v }
        if let v = patch.chatThinkingEffective { chatThinkingEffective = v }
        // Patchable keys carry an explicit `null` when they clear; keying off
        // presence (not non-nil) lets us reset instead of leaving stale values.
        if patch.generatingPatched { generating = patch.generating }
        if patch.generationPhasePatched { generationPhase = patch.generationPhase }
        if patch.generationNoticePatched { generationNotice = patch.generationNotice }
        if patch.canResumeGenerationPatched { canResumeGeneration = patch.canResumeGeneration }
        if patch.contextTokensPatched { contextTokens = patch.contextTokens }
        if patch.contextUsageLevelPatched { contextUsageLevel = patch.contextUsageLevel }
        if patch.maxContextTokensPatched { maxContextTokens = patch.maxContextTokens }
        if patch.contextWindowSourcePatched { contextWindowSource = patch.contextWindowSource }
        if patch.attachmentsPatched { attachments = patch.attachments }
        if patch.toolDiagnosticsPatched { toolDiagnostics = patch.toolDiagnostics }
        if patch.folderIndexProgressPatched { folderIndexProgress = patch.folderIndexProgress }
        if patch.sessionActivityPatched { sessionActivity = patch.sessionActivity }
        if patch.agentsStatusPatched { agentsStatus = patch.agentsStatus }
        if patch.composerQueuePatched { composerQueue = patch.composerQueue }
        if patch.todosPatched { todos = patch.todos }
        if patch.talkPatched { talk = patch.talk }
        if patch.pendingPermissionPatched { pendingPermission = patch.pendingPermission }
        // Not a patchable key today; merge only if a frame ever carries it.
        if patch.approvalModePatched { approvalMode = patch.approvalMode }
        if patch.streamingTextPatched { streamingText = patch.streamingText }
        if patch.streamingTextAppendPatched, let delta = patch.streamingTextAppend, !delta.isEmpty {
            streamingText = (streamingText ?? "") + delta
        }
        if patch.streamingReasoningPatched { streamingReasoning = patch.streamingReasoning }
        if patch.streamingReasoningAppendPatched, let delta = patch.streamingReasoningAppend, !delta.isEmpty {
            streamingReasoning = (streamingReasoning ?? "") + delta
        }
        if patch.completionTokensPatched { completionTokens = patch.completionTokens }
        if patch.isLoadingPatched { isLoading = patch.isLoading }
        if patch.activeToolPatched { activeTool = patch.activeTool }
        if patch.activeToolCallIdPatched { activeToolCallId = patch.activeToolCallId }
        if patch.liveTurnPresentationPatched { liveTurnPresentation = patch.liveTurnPresentation }
        if let delta = patch.liveTurnDelta { liveTurnPresentation = delta.applied(to: liveTurnPresentation) }
        if patch.messagesDeltaPatched, let delta = patch.messagesDelta {
            applyMessagesDelta(delta)
        }
        // activeSkills set/clear arrives via full `state` broadcasts (not a patchable key).
    }

    private mutating func applyMessagesDelta(_ delta: CompanionMessagesDelta) {
        var next = messages ?? []
        if let removeIds = delta.removeIds, !removeIds.isEmpty {
            let remove = Set(removeIds)
            next.removeAll { remove.contains($0.id) }
        }
        for message in delta.upsert {
            if let index = next.firstIndex(where: { $0.id == message.id }) {
                next[index] = message
                continue
            }
            let order = message.order ?? Int.max
            if let insertAt = next.firstIndex(where: { ($0.order ?? Int.max) > order }) {
                next.insert(message, at: insertAt)
            } else {
                next.append(message)
            }
        }
        messages = next
    }
}

/// Runtime `TodoItem` (`tools/todo.ts`); `status` is
/// `pending | in_progress | completed | cancelled`.
struct CompanionTodo: Codable, Equatable, Identifiable, Hashable {
    let id: String
    let content: String
    let status: String
    var kind: String? = nil
    /// Runtime fact (`projectTodosForWire`): the item belongs to the current submit. `false` marks a
    /// plan of an earlier turn — history, never the step in play. Absent on an older runtime: current.
    var current: Bool? = nil

    var isCurrent: Bool { current ?? true }
}

extension Sequence where Element == CompanionTodo {
    /// The plan's presentation: statuses as sent, an earlier submit's in-progress item shown as pending.
    var progress: TodoProgressPresentation {
        let list = Array(self)
        return TodoProgressPresentation(statuses: list.map(\.status), current: list.map(\.isCurrent))
    }
}

/// Runtime `ActiveSkillSnapshot` — a skill injected or loaded for this turn.
struct CompanionActiveSkill: Codable, Equatable, Identifiable, Hashable {
    let id: String
    let name: String
}

/// Runtime `ComposerQueueState` subset — one follow-up queued while a turn
/// generates. The queue is FIFO; `steer` items are injected into the running
/// agent at its next turn boundary (they then leave the queue).
struct CompanionComposerQueueItem: Codable, Equatable {
    /// Runtime item id. Nil only for a legacy single-object payload (pre-FIFO
    /// runtime), which can be removed but not steered or edited by id.
    var id: String? = nil
    let text: String
    var imageAttachmentIds: [String]? = nil
    var documentAttachmentIds: [String]? = nil
    var queuedAt: Double? = nil
    var steer: Bool? = nil
    /// Runtime-owned steer availability (false: attachments, commands,
    /// /goal or new MCP servers run after the turn). Absent on older
    /// runtimes — read it through `isSteerable`. Never re-derived here.
    var steerable: Bool? = nil
    /// A UserPromptSubmit hook blocked a steer; the item stayed queued.
    var steerBlockedReason: String? = nil

    /// Stable row identity for lists.
    var rowKey: String { id ?? "legacy" }

    var hasAttachments: Bool {
        !(imageAttachmentIds ?? []).isEmpty || !(documentAttachmentIds ?? []).isEmpty
    }

    var isSteering: Bool { steer == true }

    /// Missing flag (older runtime) means steerable.
    var isSteerable: Bool { steerable ?? true }

    /// Caption under the row text; blank reasons render nothing.
    var steerBlockedCaption: String? {
        guard let reason = steerBlockedReason?.trimmingCharacters(in: .whitespacesAndNewlines),
              !reason.isEmpty else { return nil }
        return reason
    }

    /// The runtime decides steer availability (`steerable`); one already
    /// steering is on its way in; a legacy item has no id to steer by.
    var canSteer: Bool { id != nil && isSteerable && !isSteering }

    /// Lenient queue decode: an array (current), a legacy single object
    /// (`[item]`), or null / absent / unknown shape (`[]`). Malformed
    /// entries are dropped instead of dropping the whole frame.
    static func decodeQueue<K: CodingKey>(
        from container: KeyedDecodingContainer<K>, forKey key: K
    ) -> [CompanionComposerQueueItem] {
        if let rows = try? container.decodeIfPresent([LossyItem].self, forKey: key) {
            return rows.compactMap(\.item)
        }
        if let single = try? container.decodeIfPresent(CompanionComposerQueueItem.self, forKey: key) {
            return [single]
        }
        return []
    }

    private struct LossyItem: Decodable {
        let item: CompanionComposerQueueItem?
        init(from decoder: Decoder) throws {
            item = try? CompanionComposerQueueItem(from: decoder)
        }
    }
}

/// Runtime `ApprovalMode` (`permissions/approval-mode.ts`) — per chat. `plan`
/// is read-only: mutating calls are refused and the model replies with a plan
/// the user approves by switching to an edit mode.
enum CompanionApprovalMode: String, Codable, CaseIterable, Identifiable {
    case ask
    case acceptEdits = "accept-edits"
    case fullAuto = "full-auto"
    case plan

    var id: String { rawValue }

    var label: String {
        switch self {
        case .ask: return String(localized: "Ask before edits")
        case .acceptEdits: return String(localized: "Accept edits")
        case .fullAuto: return String(localized: "Full auto")
        case .plan: return String(localized: "Plan")
        }
    }

    var systemImage: String {
        switch self {
        case .ask: return "hand.raised"
        case .acceptEdits: return "pencil"
        case .fullAuto: return "bolt"
        case .plan: return "list.bullet.clipboard"
        }
    }

    /// Missing, null or an unknown future mode → the runtime default.
    static func lenient(_ raw: String?) -> CompanionApprovalMode {
        raw.flatMap(CompanionApprovalMode.init(rawValue:)) ?? .acceptEdits
    }
}

/// Subset of the broadcast `toolDiagnostics`. The chat builtin surface is
/// fixed per client profile; `chatToolCatalog` lists the offered capability
/// groups (chat profile only — absent for code sessions).
struct CompanionToolDiagnostics: Codable, Equatable {
    var chatToolCatalog: [ChatToolCatalogEntry]?
}

/// One read-only capability group of the chat tool surface.
struct ChatToolCatalogEntry: Codable, Equatable, Identifiable, Hashable {
    let id: String
    let label: String
    let summary: String?
    let toolNames: [String]?
}

// `state.attachments` rows decode as `PendingAttachment` (= `AttachmentSummary`,
// CompanionAttachments.swift).

/// Thinking-mode capabilities for the active model (broadcast in state).
struct ThinkingLevelOption: Codable, Equatable, Identifiable {
    let id: String
    let label: String
}

struct ThinkingCapabilities: Codable, Equatable {
    let controllable: Bool?
    let levels: [ThinkingLevelOption]?
    let defaultLevelId: String?

    var isControllable: Bool { controllable ?? false }
}

/// An MCP server configured on the Mac (mirrored via `listMcpServers`). The
/// `name` is the server id used in tool names (`mcp_<name>_…`) and in
/// `chatMcpServers`. `enabled` is the Mac-level activation.
struct McpServer: Codable, Identifiable, Hashable {
    let name: String
    let transport: String?
    let enabled: Bool?
    let scope: String?
    let bundled: Bool?
    var id: String { name }
}

struct McpServerListResult: Codable {
    let servers: [McpServer]
}

/// One composer command from `listComposerCommands` — builtin slash commands
/// plus installed skills. `id` has no leading slash; typing `/<id> args` in a
/// plain sendMessage triggers it (the runtime resolves slashes server-side).
struct CommandHint: Codable, Identifiable, Hashable {
    let id: String
    let label: String?
    let category: String?
    let detail: String?
    let source: String?
    var isSkill: Bool { source == "skill" }
}

struct CommandListResult: Codable {
    let commands: [CommandHint]
}

struct ActionEnvelope<T: Codable>: Codable {
    let result: T?
    let success: Bool?
    let error: String?
}

struct SessionsResult: Codable {
    let sessions: [SessionSummary]
    /// Ids of chats that exist although `sessions` leaves them out; nil from an older Mac.
    var unlisted: [String]? = nil
}

struct PeekResult: Codable {
    let success: Bool?
    let messages: [ChatMessage]?
}


/// The slice of the runtime's `folderIndexProgress` the phone shows (read-only chip).
struct CompanionFolderIndexProgress: Codable, Equatable {
    /// idle | scanning | extracting | embedding | ready | paused | error
    let stage: String
    let searchableFiles: Int
    let totalFiles: Int
    let etaSeconds: Int?
}
