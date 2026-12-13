// ChatViewLiveTurn.swift
// Live-generation row rendering, conversation-turn composition, and settling
// reveal logic extracted from ChatView.swift.

import MokunGUIKit
import SwiftUI

/// The running turn as the trailing live rows read it: the state the host was
/// woken with. Frozen rows get none, so they cannot read the service.
struct ChatLiveContext {
    let state: AgentState
    let showing: Bool
}

/// The only reader of the per-token state in the transcript. The closure runs in
/// this view's body, so Observation attaches every read it makes (the `ChatView`
/// helpers it calls included) here and not to the ScrollView body: a streaming
/// patch re-runs the trailing live rows and nothing above them.
struct LiveTurnHost<Content: View>: View {
    @Environment(MokunAPIService.self) private var apiService
    private let edges: ChatLiveEdges
    private let content: (ChatLiveContext?) -> Content

    init(edges: ChatLiveEdges, @ViewBuilder content: @escaping (ChatLiveContext?) -> Content) {
        self.edges = edges
        self.content = content
    }

    var body: some View {
        content(apiService.turnState.map { ChatLiveContext(state: $0, showing: edges.showingLiveGeneration) })
    }
}

extension ChatView {
    func latestAssistantMessage(in state: AgentState?) -> StoreMessage? {
        state?.messages.last(where: { $0.role == .assistant })
    }

    func captureSettlingReveal() {
        guard let state = apiService.stateSnapshot,
              let assistant = latestAssistantMessage(in: state),
              assistant.id != timeline.assistantMessageIdBeforeGeneration,
              !timeline.didRevealLiveAnswerText else {
            timeline.settlingReveal = nil
            return
        }
        let text = state.streamingText?.containsNonWhitespace == true ? state.streamingText ?? "" : assistant.text
        guard text.containsNonWhitespace else {
            timeline.settlingReveal = nil
            return
        }
        timeline.settlingReveal = SettlingAssistantReveal(
            assistantMessageId: assistant.id,
            text: text,
            reasoning: state.streamingReasoning ?? assistant.reasoning
        )
    }

    func shouldShowLiveGenerationRow(live: ChatLiveContext) -> Bool {
        let state = live.state
        let status = resolveChatGenerationStatus(
            state: state,
            mode: appState.surfaceMode,
            streamingText: state.streamingText,
            streamingReasoning: state.streamingReasoning,
            activeTool: state.activeTool,
            promptProgress: state.promptProgress
        )
        return ChatChromePolicy.shouldShowLiveGenerationRow(
            status: status,
            generating: state.generating,
            promptProgress: state.promptProgress,
            hasStreamingText: hasLiveStreamingAnswerText(state),
            turnChromeOwnsPulse: turnChromeOwnsLiveStatusPulse(live: live)
        )
    }

    /// Whether the stream row, not the turn chrome, paints the live status.
    func liveStreamingOwnsStatus(live: ChatLiveContext?) -> Bool {
        guard let live, live.showing else { return false }
        return shouldShowLiveGenerationRow(live: live)
    }

    var instantReveal: Bool { appState.chatStreamRevealMode == "instant" }

    /// The chrome's slot builder and the standalone fallback share this one
    /// condition, so the stream is painted exactly once.
    @ViewBuilder
    func liveStreamingSlotContent(live: ChatLiveContext?, owns: Bool) -> some View {
        if owns, let live {
            liveStreamingRow(live: live)
        }
    }

    func liveStreamingRow(live: ChatLiveContext) -> some View {
        let state = live.state
        let streamingText = state.streamingText ?? ""
        let streamingStatus = resolveChatGenerationStatus(
            state: state,
            mode: appState.surfaceMode,
            streamingText: state.streamingText,
            streamingReasoning: state.streamingReasoning,
            activeTool: state.activeTool,
            promptProgress: state.promptProgress
        )
        let submitTopic = state.submitTopic
        // When the turn chrome already paints structured thinking steps, don't
        // re-render a second Thinking chrome in the streaming row.
        let chromeOwnsThinking = turnChromeOwnsLiveThinking(live: live)
        // Rail already paints the wipe-ellipsis pulse (live tools, thinking, or
        // bare liveStatus) — StreamingRow must not stack a second "Picking…".
        let chromeOwnsStatus = turnChromeOwnsLiveStatusPulse(live: live)
        return StreamingRow(
            text: streamingText,
            reasoning: chromeOwnsThinking ? nil : state.streamingReasoning,
            generationStatus: chromeOwnsStatus ? .hidden : streamingStatus,
            mode: appState.surfaceMode,
            submitTopic: submitTopic,
            instantReveal: instantReveal,
            onVisibleAnswerTextChanged: {
                if !timeline.didRevealLiveAnswerText {
                    timeline.didRevealLiveAnswerText = true
                }
            }
        )
        .id("streaming")
    }

    /// True when ConversationTurnChrome / orphan rail will paint the live pulse.
    func turnChromeOwnsLiveStatusPulse(live: ChatLiveContext) -> Bool {
        let state = live.state
        guard live.showing, state.generating else { return false }
        // One owner for the wipe-ellipsis from the first generating frame — chrome
        // hosts bare status before any thinking/tool steps arrive.
        return liveWorkActivityPulseStatus(for: state, mode: appState.surfaceMode) != nil
    }

    /// Decisions read the raw metrics. The transcript observes them through
    /// `timeline.viewport`; this view's own state only holds flags that flip.
    func applyClipMetrics(_ metrics: ChatClipMetrics) {
        guard timeline.noteClipMetrics(metrics) else { return }
        let far = JumpToLatest.isFar(distanceFromBottom: metrics.distanceFromBottom)
        if isFarFromLatest != far { isFarFromLatest = far }
        if !hasObservedFollowTail, ChatRenderState.hasObservedFollowTail(
            distanceFromBottom: metrics.distanceFromBottom,
            resumeThreshold: bottomResumeThreshold
        ) {
            hasObservedFollowTail = true
        }
        if !hasLeftBottom, ChatRenderState.hasLeftAutoFollowBottom(
            distanceFromBottom: metrics.distanceFromBottom,
            leaveThreshold: bottomPauseThreshold,
            hasObservedTail: hasObservedFollowTail
        ) {
            hasLeftBottom = true
        }
        if ChatRenderState.shouldResumeAutoScroll(
            distanceFromBottom: metrics.distanceFromBottom,
            resumeThreshold: bottomResumeThreshold,
            hasLeftBottom: hasLeftBottom
        ) {
            setUserHasScrolledUp(false)
            hasLeftBottom = false
        }
        syncOlderPaginationArmed()
    }

    /// True when ConversationTurnChrome (tool turn or thinking-only rail) will
    /// paint thinking steps — StreamingRow must not duplicate them.
    func turnChromeOwnsLiveThinking(live: ChatLiveContext) -> Bool {
        let state = live.state
        guard live.showing, state.generating else { return false }
        // A bare chrome owns only the pulse. Keep the full reasoning stream in
        // StreamingRow until a structured thinking step exists to render it.
        return state.liveTurnPresentation?.steps.contains(where: { $0.kind == .thinking }) == true
    }

    func liveDecoratedBlock(_ block: WorkActivityBlock, liveWork: WorkActivityBlock?) -> (WorkActivityBlock, Bool) {
        guard let liveWork else { return (block, false) }
        let blockIds = Set(block.messageIds)
        let liveIds = Set(liveWork.messageIds)
        guard !blockIds.isEmpty, !liveIds.isEmpty, !blockIds.isDisjoint(with: liveIds) else {
            return (block, false)
        }
        return (
            WorkActivityBlock(
                id: block.id,
                items: block.items,
                activeToolName: liveWork.activeToolName
            ),
            true
        )
    }

    // MARK: - Block View Router

    @ViewBuilder
    func visualBlockView<Slot: View>(
        _ item: ChatVisualTimelineItem,
        isFirst: Bool = false,
        liveWork: WorkActivityBlock? = nil,
        latestAssistantId: String? = nil,
        turnFinalAssistantIds: Set<String> = [],
        canShowAssistantFooter: Bool = true,
        settlingAssistantId: String? = nil,
        suppressLiveStatusFooter: Bool = false,
        isLastVisual: Bool = false,
        isGenerating: Bool = false,
        harnessInlineNotice: String? = nil,
        session: ChatSessionFacts,
        live: ChatLiveContext? = nil,
        @ViewBuilder liveStreamingSlot: @escaping () -> Slot = { EmptyView() }
    ) -> some View {
        switch item {
        case .single(let block):
            let showsContinue: Bool = {
                guard case .user(let presentation) = block else { return false }
                return presentation.message.id == session.continueTargetMessageId
            }()
            blockView(
                block,
                isFirst: isFirst,
                liveWork: liveWork,
                showsAssistantFooter: ChatRenderState.assistantFooterVisible(
                    blockId: block.id,
                    turnFinalAssistantIds: turnFinalAssistantIds,
                    latestAssistantId: latestAssistantId,
                    canShowAssistantFooter: canShowAssistantFooter
                ),
                isGenerating: isGenerating,
                harnessInlineNotice: harnessInlineNotice,
                showsContinueAffordance: showsContinue,
                live: live
            )
            .id(block.id)
        case .conversationTurn(let turn):
            conversationTurnView(
                turn,
                liveWork: liveWork,
                latestAssistantId: latestAssistantId,
                turnFinalAssistantIds: turnFinalAssistantIds,
                canShowAssistantFooter: canShowAssistantFooter,
                settlingAssistantId: settlingAssistantId,
                suppressLiveStatusFooter: suppressLiveStatusFooter,
                isLastVisual: isLastVisual,
                isGenerating: isGenerating,
                harnessInlineNotice: harnessInlineNotice,
                session: session,
                live: live,
                liveStreamingSlot: liveStreamingSlot
            )
            .id(liveConversationTurnIdentity(turn, liveWork: liveWork, isLastVisual: isLastVisual, showing: live?.showing == true))
        }
    }

    /// Live turn chrome shares one identity with the orphan thinking rail.
    func liveConversationTurnIdentity(
        _ turn: ConversationTurnPresentation,
        liveWork: WorkActivityBlock?,
        isLastVisual: Bool,
        showing: Bool
    ) -> String {
        let isLive = (turnOwnsLiveWork(turn, liveWork: liveWork, isLastVisual: isLastVisual)
                || turnOwnsLiveThinkingOnly(isLastVisual: isLastVisual, liveWork: liveWork, showing: showing))
            && showing
        return isLive ? "active_live_turn" : turn.id
    }

    /// Live structured steps for thinking-only turns (no liveWork tool block).
    func liveThinkingRailSteps(liveWork: WorkActivityBlock?, live: ChatLiveContext?) -> [TurnStepSnapshot]? {
        // Never paint the live rail onto an idle chat.
        guard let live, live.showing else { return nil }
        if liveWork != nil { return nil }
        guard let presentation = live.state.liveTurnPresentation else {
            // Empty chrome still hosts the pulse before the first step arrives.
            return []
        }
        return presentation.steps
    }

    /// When the last visual is still the user bubble, chrome has nowhere to mount —
    /// host an orphan live rail (pulse ± thinking/tools) above StreamingRow.
    func shouldHostOrphanLiveThinkingRail(
        visualItems: [ChatVisualTimelineItem],
        liveWork: WorkActivityBlock?,
        showing: Bool
    ) -> Bool {
        guard showing, liveWork == nil else { return false }
        guard let last = visualItems.last else { return true }
        if case .conversationTurn = last { return false }
        return true
    }

    @ViewBuilder
    func conversationTurnView<Slot: View>(
        _ turn: ConversationTurnPresentation,
        liveWork: WorkActivityBlock? = nil,
        latestAssistantId: String? = nil,
        turnFinalAssistantIds: Set<String> = [],
        canShowAssistantFooter: Bool = true,
        settlingAssistantId: String? = nil,
        suppressLiveStatusFooter: Bool = false,
        isLastVisual: Bool = false,
        isGenerating: Bool = false,
        harnessInlineNotice: String? = nil,
        session: ChatSessionFacts,
        live: ChatLiveContext? = nil,
        @ViewBuilder liveStreamingSlot: @escaping () -> Slot = { EmptyView() }
    ) -> some View {
        let visibleItems = turn.items.filter { block in
            guard let settlingAssistantId,
                  case .assistant(let presentation) = block else { return true }
            return presentation.id != settlingAssistantId
        }
        let showing = live?.showing == true
        let isLiveTurn = (turnOwnsLiveWork(turn, liveWork: liveWork, isLastVisual: isLastVisual)
                || turnOwnsLiveThinkingOnly(isLastVisual: isLastVisual, liveWork: liveWork, showing: showing))
            && showing
        let rail = turnRail(turn, liveWork: liveWork, isLiveTurn: isLiveTurn, live: live)
        let turnSteps = rail.steps
        let summary = rail.summary
        let stepCount = turnSteps.count
        let liveStatus: ChatGenerationStatusKind? = {
            guard isLiveTurn, !suppressLiveStatusFooter, let live else { return nil }
            return liveWorkActivityPulseStatus(for: live.state, mode: appState.surfaceMode)
        }()
        let hasStructuredSteps = !turnSteps.isEmpty
        let coveredToolIds = rail.coveredToolIds
        let paintedMessageIds = rail.paintedMessageIds
        let persistedTurn = isLiveTurn ? nil : turn.persistedTurnPresentations.last(where: { !$0.steps.isEmpty })
        ConversationTurnChrome(
            stepCount: stepCount,
            summary: summary,
            isLive: isLiveTurn,
            steps: turnSteps,
            groups: (isLiveTurn ? live?.state.liveTurnPresentation?.groups : nil)
                ?? turn.persistedTurnPresentations.last(where: { !$0.steps.isEmpty })?.groups ?? [],
            liveStatus: liveStatus,
            mode: appState.surfaceMode,
            submitTopic: isLiveTurn ? live?.state.submitTopic : nil,
            streamingReasoning: isLiveTurn ? live?.state.streamingReasoning : nil,
            sessionId: isLiveTurn ? apiService.displayedSessionId : nil,
            turnId: isLiveTurn
                ? live?.state.liveTurnPresentation?.turnId
                : persistedTurn?.turnId,
            bodiesDeferred: isLiveTurn
                ? live?.state.liveTurnPresentation?.bodiesDeferred == true
                : persistedTurn?.bodiesDeferred == true,
            hydrateBypassesCache: isLiveTurn,
            liveStreamingSlot: liveStreamingSlot
        ) {
            turnBlockViews(visibleItems, TurnBlockContext(
                turn: turn,
                liveWork: liveWork,
                latestAssistantId: latestAssistantId,
                turnFinalAssistantIds: turnFinalAssistantIds,
                canShowAssistantFooter: canShowAssistantFooter,
                isGenerating: isGenerating,
                harnessInlineNotice: harnessInlineNotice,
                awaitingUserInput: session.awaitingUserInput,
                isLiveTurn: isLiveTurn,
                hasStructuredSteps: hasStructuredSteps,
                coveredToolIds: coveredToolIds,
                paintedMessageIds: paintedMessageIds,
                live: live
            ))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .id(isLiveTurn ? "active_live_turn" : turn.id)
    }

    func conversationTurnSteps(
        _ turn: ConversationTurnPresentation,
        liveWork: WorkActivityBlock?,
        isLiveTurn: Bool,
        live: ChatLiveContext?
    ) -> [TurnStepSnapshot] {
        let primary: [TurnStepSnapshot]? = {
            // Live chrome (including the post-commit handoff while steps are still
            // only on liveTurnPresentation) owns the trailing turn's rail.
            if isLiveTurn,
               let presentation = live?.state.liveTurnPresentation,
               !presentation.steps.isEmpty {
                return presentation.steps
            }
            // Prefer persisted steps (same ids as live) over reconstruct — never blank
            // the rail while generating just because live was briefly nil.
            if let persisted = turn.persistedTurnPresentations.last(where: { !$0.steps.isEmpty }) {
                return persisted.steps
            }
            return nil
        }()

        if let primary {
            // Merge uncovered transcript tools/answers; thinking-only turns skip
            // reconstruct because merge never takes thinking from the fallback.
            if ChatChromePolicy.primaryRailNeedsTranscriptFallback(
                primary: primary,
                turnHasToolMaterial: turnHasToolMaterial(turn, liveWork: liveWork)
            ) {
                return ChatChromePolicy.mergeRailSteps(
                    primary: primary,
                    fallback: reconstructTurnSteps(from: turn)
                )
            }
            return primary
        }

        // Reconstruct only when the turn has rail material and no
        // structured turnPresentation (prefer presentation fields inside reconstruct;
        // glyph ToolActivityParser is last resort for legacy messages).
        guard turnNeedsLegacyStepReconstruction(from: turn) else { return [] }
        return reconstructTurnSteps(from: turn)
    }

    /// Tools (or tool-bearing work rows) that the transcript merge may need from reconstruct.
    private func turnHasToolMaterial(
        _ turn: ConversationTurnPresentation,
        liveWork: WorkActivityBlock?
    ) -> Bool {
        for item in turn.items {
            if case .workActivity(let presentation) = item {
                if presentation.block.items.contains(where: {
                    if case .tools = $0 { return true }
                    return false
                }) {
                    return true
                }
            }
        }
        return liveWork?.items.contains(where: {
            if case .tools = $0 { return true }
            return false
        }) == true
    }

    func turnOwnsLiveThinkingOnly(isLastVisual: Bool, liveWork: WorkActivityBlock?, showing: Bool) -> Bool {
        // Own the live chrome as soon as generation starts on the trailing turn —
        // don't wait for the first thinking step (avoids StreamingRow ↔ rail swap).
        guard isLastVisual, liveWork == nil, showing else { return false }
        return true
    }

    func conversationTurnSummary(
        _ turn: ConversationTurnPresentation,
        liveWork: WorkActivityBlock?,
        isLiveTurn: Bool,
        live: ChatLiveContext?
    ) -> String {
        // Runtime-owned label first, live and finished alike. Re-deriving it here
        // is what made the header change text the moment a turn ended.
        if isLiveTurn,
           let presentation = live?.state.liveTurnPresentation,
           !presentation.steps.isEmpty {
            if let summary = presentation.collapseSummary, !summary.isEmpty { return summary }
        }
        if let persisted = turn.persistedTurnPresentations.last {
            if let summary = persisted.collapseSummary, !summary.isEmpty { return summary }
        }
        let toolMessages = turn.items.compactMap { block -> [StoreMessage]? in
            if case .workActivity(let presentation) = block {
                return presentation.block.items.flatMap { item -> [StoreMessage] in
                    if case .tools(let messages) = item { return messages }
                    return []
                }
            }
            return nil
        }.flatMap { $0 }
        return workActivitySummary(from: toolMessages)
    }

    @ViewBuilder
    func blockView(
        _ block: ChatTimelineItem,
        isFirst: Bool = false,
        liveWork: WorkActivityBlock? = nil,
        showsAssistantFooter: Bool = true,
        hidesAssistantReasoning: Bool = false,
        progressMuted: Bool = false,
        isGenerating: Bool = false,
        harnessInlineNotice: String? = nil,
        showsContinueAffordance: Bool = false,
        live: ChatLiveContext? = nil,
        answerCards: [OutlineRowPresentation] = []
    ) -> some View {
        switch block {
        case .user(let presentation):
            UserRow(
                presentation: presentation,
                showsContinueAffordance: showsContinueAffordance,
                isGenerating: isGenerating,
                isFirstInChat: isFirst
            )
        case .assistant(let presentation):
            AssistantRow(
                presentation: presentation,
                showsActionsFooter: showsAssistantFooter,
                hidesReasoningChrome: hidesAssistantReasoning,
                progressMuted: progressMuted,
                isGenerating: isGenerating,
                harnessInlineNotice: harnessInlineNotice,
                answerCards: answerCards
            )
        case .workActivity(let presentation):
            let (decorated, isLive) = liveDecoratedBlock(presentation.block, liveWork: liveWork)
            WorkActivityRow(
                block: decorated,
                isLive: isLive,
                mode: appState.surfaceMode,
                submitTopic: isLive ? live?.state.submitTopic : nil,
                liveTurnPresentation: isLive ? live?.state.liveTurnPresentation : nil,
                livePulseStatus: isLive
                    ? live.flatMap { liveWorkActivityPulseStatus(for: $0.state, mode: appState.surfaceMode) }
                    : nil
            )
        case .subAgent(let name, let startMsg, let content, let endMsg):
            let liveAgent = liveWork == nil ? nil : live?.state.activeSubAgents
                .first(where: { $0.name.caseInsensitiveCompare(name) == .orderedSame })
            SubAgentAccordionRow(
                run: SubAgentRun(name: name, startMessage: startMsg, content: content, endMessage: endMsg),
                roster: liveAgent
            )
        case .system(let m):
            PlainSystemRow(message: m, isFirst: isFirst)
        case .outline(let row):
            OutlineTimelineRow(row: row)
        }
    }
}

/// Only the turn that owns the live work block is "live". Passing a global
/// liveWork into every ConversationTurnChrome would stamp every turn
/// with "Working on it…" — including finished older turns.
func turnOwnsLiveWork(
    _ turn: ConversationTurnPresentation,
    liveWork: WorkActivityBlock?,
    isLastVisual: Bool
) -> Bool {
    guard let liveWork else { return false }
    let liveIds = Set(liveWork.messageIds)
    if liveIds.isEmpty {
        return isLastVisual
    }
    return !liveIds.isDisjoint(with: Set(turn.messageIds))
}

extension ConversationTurnPresentation {
    /// The runtime-built turn presentations the turn's assistant messages carry.
    var persistedTurnPresentations: [LiveTurnPresentation] {
        items.compactMap { block in
            guard case .assistant(let presentation) = block else { return nil }
            return presentation.message.turnPresentation
        }
    }
}
