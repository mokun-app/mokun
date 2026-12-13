import Foundation
import SwiftUI

/// Revision of every built timeline block, computed once per rebuild off the
/// main thread. A revision is read from the block itself — the messages it
/// embeds plus everything the build derived for it (the user turn it answers,
/// created files, file-change summary, "latest answer") — never from the live
/// transcript, so a row repaints exactly when its painted content changed, also
/// when the transcript moved before the async rebuild landed.
struct ChatBlockRevisionIndex {
    private let revisionsByBlockId: [String: Int]

    static let empty = ChatBlockRevisionIndex(revisionsByBlockId: [:])

    static func build(from blocks: [ChatTimelineItem]) -> ChatBlockRevisionIndex {
        var revisions: [String: Int] = [:]
        revisions.reserveCapacity(blocks.count)
        for block in blocks { revisions[block.id] = revision(of: block) }
        return ChatBlockRevisionIndex(revisionsByBlockId: revisions)
    }

    private init(revisionsByBlockId: [String: Int]) {
        self.revisionsByBlockId = revisionsByBlockId
    }

    /// A block the build did not produce (live work injected into the plan) is
    /// hashed on the spot: a miss is slower, never stale. The block ids and
    /// their order are part of the value, so a turn that gains, loses or
    /// reorders a block changes too.
    func revision(for item: ChatVisualTimelineItem) -> Int {
        var hasher = Hasher()
        for block in orderedTimelineBlocks(item) {
            hasher.combine(block.id)
            hasher.combine(revisionsByBlockId[block.id] ?? Self.revision(of: block))
        }
        return hasher.finalize()
    }

    static func revision(of block: ChatTimelineItem) -> Int {
        var hasher = Hasher()
        func combine(_ message: StoreMessage) {
            ChatRenderState.combineRevision(of: message, depth: .full, into: &hasher)
        }
        hasher.combine(block.id)
        switch block {
        case .user(let presentation):
            combine(presentation.message)
            hasher.combine(presentation.footerTimestamp)
            hasher.combine(presentation.talkDivider)
        case .assistant(let presentation):
            combine(presentation.message)
            // The regenerate action and the files card read the user turn it answers.
            if let user = presentation.precedingUserMessage { combine(user) }
            hasher.combine(presentation.citations)
            hasher.combine(presentation.markdownText)
            hasher.combine(presentation.footerTimestamp)
            hasher.combine(presentation.isLatestInSession)
            hasher.combine(presentation.createdFiles)
            hasher.combine(presentation.filesChanged)
            // Identity only: a preview is parsed once per tool message and the list
            // is append-only inside a turn, so hashing every hunk row of every
            // earlier preview per assistant row is O(assistants x previews x rows).
            for preview in presentation.diffPreviews {
                hasher.combine(preview.id)
                hasher.combine(preview.hunks.count)
            }
            hasher.combine(presentation.diffHydrationSources)
        case .workActivity(let presentation):
            hasher.combine(presentation.block.activeToolName)
            for item in presentation.block.items {
                switch item {
                case .thinking(let message):
                    hasher.combine(0)
                    combine(message)
                case .tools(let messages):
                    hasher.combine(messages.count)
                    messages.forEach(combine)
                }
            }
        case .subAgent(let name, let start, let content, let end):
            hasher.combine(name)
            combine(start)
            hasher.combine(content.count)
            content.forEach(combine)
            if let end { combine(end) }
        case .system(let message):
            combine(message)
        case .outline(let presentation):
            combine(presentation.message)
        }
        return hasher.finalize()
    }
}

// MARK: - History render plane
//
// Live IPC patches (~50ms: streamingText, liveTurnPresentation, tok/s) must not
// re-evaluate every history row. This plane makes finished transcript identity independent of that bus:
//
//   • ChatHistoryRenderKey — only what every row shares (mode, edge flags, session facts)
//   • ChatSessionFacts — the one set of live-session values a frozen row may read
//   • ChatLiveEdges — the running turn as the transcript body sees it (edge values);
//     `LiveTurnHost` is the only reader of the per-token state
//   • ChatFrozenRowRenderKey — per-row host: the row's own content revision and
//     plan flags, so a transcript change repaints the rows it touches and no other
//   • ChatBlockRevisionIndex — block revisions computed with the async rebuild
//   • ChatToolMessageIndex — tool payloads looked up without scanning messages
//   • ChatTranscriptHydrator — expand-time fetch without observing MokunAPIService
//   • .equatable() host — SwiftUI skips history body when the key is unchanged
//
// History rows must NOT observe MokunAPIService: the host content closure and
// every view below it read `ChatSessionFacts` (key + environment), never the
// service. Observation tracks reads in whichever body runs the closure, so a
// single `apiService.liveState` read there re-runs the host (and each turn
// chrome under it) on every streaming patch regardless of `.equatable()`.

/// Values every frozen row shares. Transcript content and plan position live in
/// the per-row key; live-only patches and single-row upserts leave this equal.
struct ChatHistoryRenderKey: Equatable {
    let surfaceMode: MokunSurfaceMode
    let hasRealContent: Bool
    /// True once the cached blocks belong to the displayed session. Flips false→true
    /// when a switch's async rebuild lands, so the frozen host repaints then.
    let blocksReady: Bool
    let settlingAssistantId: String?
    /// Generation edge flag (not per-token) — edit affordances.
    let isGenerating: Bool
    let session: ChatSessionFacts
}

/// Live-session values a frozen row may read, as plain data. Every field is an
/// edge flag or a transcript fact — nothing that moves per streaming token — so
/// the value is equal across streaming patches. It is part of the host key, so a
/// change repaints the rows; the environment copy lets leaf views (system
/// notices, follow-up chips, file cards, plan card) read it without observing
/// the service.
struct ChatSessionFacts: Equatable {
    var workspaceRoot = ""
    var lastUserMessageId: String?
    var lastUserOrder: Int?
    /// Order of the newest answer: a failure notice before it was answered by a later run.
    var lastAssistantOrder: Int?
    var generating = false
    var canContinue = false
    var awaitingUserInput = false
    /// Message id of the plan card that may be answered (plan mode only).
    var answerablePlanMessageId: String?
    /// System notices the live terminal chrome already shows.
    var hiddenNoticeKinds: Set<SystemMessageKind> = []

    init() {}

    /// `streaming` stands in for the answer text the hidden-notice rule reads, so
    /// the facts move when an answer starts or ends and not per token.
    init(state: AgentState?, streaming: StreamingEdges) {
        guard let state else { return }
        workspaceRoot = state.workspaceRoot
        let lastUser = state.messages.last(where: \.isUser)
        lastUserMessageId = lastUser?.id
        lastUserOrder = lastUser?.order
        lastAssistantOrder = state.messages.last(where: \.isAssistant)?.order
        generating = state.generating
        canContinue = canContinueGeneration(for: state)
        awaitingUserInput = state.pendingUserInput != nil || state.generationPhase == "awaiting_input"
        answerablePlanMessageId = PlanApprovalVisibility.answerableMessageId(
            in: state.messages,
            approvalMode: state.approvalMode
        )
        hiddenNoticeKinds = streaming.hasAnswerText
            ? Set([SystemMessageKind.error, .paused].filter {
                shouldHideSystemNoticeAsDuplicateTerminalStatus(kind: $0, state: state)
            })
            : []
    }

    /// Whether a later answer followed the notice at `order`.
    func answeredAfter(order: Int) -> Bool { lastAssistantOrder.map { $0 > order } ?? false }

    /// The user message that carries the Continue affordance.
    var continueTargetMessageId: String? { canContinue ? lastUserMessageId : nil }
}

/// What the transcript body takes from the running turn, as edge values: the
/// rail moves with steps and tools, never with tokens. The plan key, the live
/// trailing row and the live host all read this one value, so they agree.
struct ChatLiveEdges: Equatable {
    let generating: Bool
    /// The live rail still owns steps the transcript has not persisted yet.
    let hasUnpersistedLiveTurn: Bool
    let activeToolName: String?
    /// Tools the live rail paints; frozen work rows that only hold these are hidden.
    let coveredToolCallIds: Set<String>

    init(generating: Bool, live: LiveTurnProjection, lastAssistantHasTurnPresentation: Bool) {
        self.generating = generating
        hasUnpersistedLiveTurn = ChatChromePolicy.hasUnpersistedLiveTurnPresentation(
            live: live.presentation,
            lastAssistantHasTurnPresentation: lastAssistantHasTurnPresentation
        )
        activeToolName = live.activeTool
        coveredToolCallIds = ChatChromePolicy.coveredToolCallIds(from: live.presentation?.steps ?? [])
    }

    /// Live generation UI, kept alive across the final handoff gap where
    /// `generating` flips false a tick before `turnPresentation` lands.
    var showingLiveGeneration: Bool {
        ChatChromePolicy.showingLiveGeneration(
            generating: generating,
            hasUnpersistedLiveTurn: hasUnpersistedLiveTurn
        )
    }
}

private struct ChatSessionFactsKey: EnvironmentKey {
    static let defaultValue = ChatSessionFacts()
}

extension EnvironmentValues {
    var chatSessionFacts: ChatSessionFacts {
        get { self[ChatSessionFactsKey.self] }
        set { self[ChatSessionFactsKey.self] = newValue }
    }
}

/// What the plan decides about one frozen row beyond its content.
struct ChatFrozenRowFlags: Equatable {
    let isFirst: Bool
    /// Blocks of the row that show the assistant actions footer.
    let footerBlockIds: [String]
}

/// Per frozen timeline row — viewport + measured height changes must not remount siblings.
struct ChatFrozenRowRenderKey: Equatable {
    let itemId: String
    let itemRevision: Int
    let flags: ChatFrozenRowFlags
    let shared: ChatHistoryRenderKey
}

/// On-demand heavy bodies for expand — wired once on the timeline shell, not per-row observe.
struct ChatTranscriptHydrator: Equatable {
    var sessionId: String? = nil
    var fetchTurnDetails: (@MainActor (_ sessionId: String, _ turnId: String, _ bypassCache: Bool) async -> LiveTurnPresentation?)?
    var fetchMessageDetails: (@MainActor (_ sessionId: String, _ messageId: String) async -> MokunAPIService.MessageDetails?)?
    /// MCP App views (`McpAppInlineCard`): host page + view-initiated tool calls.
    var getMcpAppView: (@MainActor (_ sessionId: String, _ toolCallId: String, _ dark: Bool) async throws -> McpAppViewPayload)?
    var callMcpAppTool: (@MainActor (_ sessionId: String, _ toolCallId: String, _ name: String, _ arguments: [String: Any]) async -> [String: Any])?
    /// Inline widget answers (`InlineWidgetView`): nil once the runtime took the reply, else the reason.
    var chooseInlineWidgetReply: (@MainActor (_ sessionId: String, _ messageId: String, _ target: InlineWidgetChoice) async -> String?)?

    /// The timeline rebuilds this on every body with fresh closures that always
    /// call the same service. Without equality every environment reader — each
    /// history turn chrome behind its `.equatable()` host — invalidated per patch.
    static func == (lhs: ChatTranscriptHydrator, rhs: ChatTranscriptHydrator) -> Bool {
        lhs.sessionId == rhs.sessionId
            && (lhs.fetchTurnDetails == nil) == (rhs.fetchTurnDetails == nil)
            && (lhs.fetchMessageDetails == nil) == (rhs.fetchMessageDetails == nil)
            && (lhs.getMcpAppView == nil) == (rhs.getMcpAppView == nil)
            && (lhs.callMcpAppTool == nil) == (rhs.callMcpAppTool == nil)
            && (lhs.chooseInlineWidgetReply == nil) == (rhs.chooseInlineWidgetReply == nil)
    }
}

private struct ChatTranscriptHydratorKey: EnvironmentKey {
    static let defaultValue = ChatTranscriptHydrator()
}

extension EnvironmentValues {
    var chatTranscriptHydrator: ChatTranscriptHydrator {
        get { self[ChatTranscriptHydratorKey.self] }
        set { self[ChatTranscriptHydratorKey.self] = newValue }
    }
}

/// toolCallId → message plus the sub-agent run records, rebuilt only when history messages change.
struct ChatToolMessageIndex: Equatable {
    private let byCallId: [String: StoreMessage]
    /// Messages carrying a run record, in transcript order; the rail's agent rows resolve their run here.
    let runs: [StoreMessage]

    static let empty = ChatToolMessageIndex(byCallId: [:], runs: [])

    static func build(from messages: [StoreMessage]) -> ChatToolMessageIndex {
        var map: [String: StoreMessage] = [:]
        map.reserveCapacity(min(messages.count, 64))
        let runs = messages.filter { $0.subAgentRun != nil }
        for message in messages {
            guard let callId = message.toolCallId?.trimmingCharacters(in: .whitespacesAndNewlines),
                  !callId.isEmpty else { continue }
            map[callId] = message
        }
        return ChatToolMessageIndex(byCallId: map, runs: runs)
    }

    func message(forToolCallId id: String?) -> StoreMessage? {
        guard let id = id?.trimmingCharacters(in: .whitespacesAndNewlines), !id.isEmpty else {
            return nil
        }
        return byCallId[id]
    }

    static func == (lhs: ChatToolMessageIndex, rhs: ChatToolMessageIndex) -> Bool {
        // A run record changes in place while the agent works, so its content counts, not just its id.
        lhs.runs.map(\.id) == rhs.runs.map(\.id)
            && lhs.runs.map(\.subAgentRun) == rhs.runs.map(\.subAgentRun)
            && lhs.byCallId.keys == rhs.byCallId.keys
            && lhs.byCallId.keys.allSatisfy { lhs.byCallId[$0]?.id == rhs.byCallId[$0]?.id }
    }
}

private struct ChatToolMessageIndexKey: EnvironmentKey {
    static let defaultValue: ChatToolMessageIndex = .empty
}

extension EnvironmentValues {
    var chatToolMessageIndex: ChatToolMessageIndex {
        get { self[ChatToolMessageIndexKey.self] }
        set { self[ChatToolMessageIndexKey.self] = newValue }
    }
}

/// Frozen history host — parent may re-render every live patch; this body does not
/// when `key` is unchanged (SwiftUI `.equatable()`).
struct ChatHistoryEquatableHost<Key: Equatable & Sendable, Content: View>: View, Equatable {
    nonisolated let key: Key
    private let makeContent: () -> Content

    init(key: Key, @ViewBuilder content: @escaping () -> Content) {
        self.key = key
        self.makeContent = content
    }

    /// Equality is key-only (content is intentionally ignored). `nonisolated` so the
    /// Equatable witness does not cross into MainActor-isolated View machinery.
    nonisolated static func == (
        lhs: ChatHistoryEquatableHost<Key, Content>,
        rhs: ChatHistoryEquatableHost<Key, Content>
    ) -> Bool {
        lhs.key == rhs.key
    }

    var body: some View {
        makeContent()
    }
}
