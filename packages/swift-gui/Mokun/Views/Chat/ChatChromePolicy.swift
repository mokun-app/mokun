import Foundation

/// Pure predicates for chat chrome races (settling, session bleed, live rail).
/// Views/VMs call these; XCTest owns the executable specs.
enum ChatChromePolicy {
    // MARK: Settling vs committed assistant double-show

    /// When non-nil, the committed assistant bubble with this id must stay filtered
    /// out of the frozen transcript until the settling StreamingRow completes.
    static func settlingHidesAssistant(
        settlingAssistantId: String?,
        assistantMessageId: String
    ) -> Bool {
        settlingAssistantId == assistantMessageId
    }

    // MARK: Cross-session bleed while rebuild in flight

    /// Only paint cached timeline blocks when they belong to the displayed session.
    static func blocksBelongToDisplayedSession(
        cachedBlocksSessionId: String?,
        displayedSessionId: String?
    ) -> Bool {
        cachedBlocksSessionId == displayedSessionId
    }

    // MARK: A runtime handover is not a connection loss

    /// Whether the chat reports a lost runtime connection. A mode switch or a
    /// launch repoints the link on purpose (the pool keeps runtimes warm), so
    /// the gap while `RuntimeManager` is `.launching` / `.relaunching` is not
    /// one; a link that stays down once the runtime settled is.
    static func connectionLost(
        hasLiveState: Bool,
        isConnected: Bool,
        runtimeState: RuntimeManager.RuntimeState
    ) -> Bool {
        guard hasLiveState, !isConnected else { return false }
        return runtimeState != .launching && runtimeState != .relaunching
    }

    // MARK: Focusing another chat is not a run ending

    /// The focused chat's `generating`, keyed by the chat it belongs to.
    struct LiveGenerationKey: Equatable {
        let sessionId: String?
        let generating: Bool?
    }

    /// The `generating` transition a change represents, or nil when focus moved
    /// to another chat: switching away from a running chat (it keeps running in
    /// the background) must not settle, rebuild or notify "response ready".
    static func generationTransition(
        from old: LiveGenerationKey,
        to new: LiveGenerationKey
    ) -> (was: Bool?, now: Bool?)? {
        guard old.sessionId == new.sessionId else { return nil }
        return (old.generating, new.generating)
    }

    // MARK: generating == false before turnPresentation lands

    /// Keep live chrome alive across the final handoff gap.
    static func showingLiveGeneration(
        generating: Bool,
        hasUnpersistedLiveTurn: Bool
    ) -> Bool {
        if generating { return true }
        return hasUnpersistedLiveTurn
    }

    /// Live rail still owns steps that have not been persisted onto the transcript.
    static func hasUnpersistedLiveTurnPresentation(
        live: LiveTurnPresentation?,
        lastAssistantHasTurnPresentation: Bool
    ) -> Bool {
        guard let live, !live.steps.isEmpty else { return false }
        return !lastAssistantHasTurnPresentation
    }

    /// When the turn chrome owns the wipe-ellipsis pulse, the StreamingRow is
    /// answer-tokens only — never steal mid-turn status chrome.
    static func shouldShowLiveGenerationRow(
        status: ChatGenerationStatusKind,
        generating: Bool,
        promptProgress: Double?,
        hasStreamingText: Bool,
        turnChromeOwnsPulse: Bool
    ) -> Bool {
        switch status {
        case .failed, .stopped:
            return hasStreamingText
        case .hidden:
            return false
        default:
            break
        }

        if let progress = promptProgress, progress >= 0, progress < 1 { return true }
        guard generating else { return false }

        if turnChromeOwnsPulse {
            return hasStreamingText
        }
        return true
    }

    // MARK: Volatile live rail must not blank uncovered transcript tools

    /// Tool-call ids the structured rail already paints. Empty means the rail
    /// covers nothing — transcript work rows must stay visible.
    static func coveredToolCallIds(from steps: [TurnStepSnapshot]) -> Set<String> {
        Set(
            steps.compactMap { step -> String? in
                guard step.kind == .tool else { return nil }
                let id = step.toolCallId?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                return id.isEmpty ? nil : id
            }
        )
    }

    /// True when every tool message in the block has a toolCallId present on the rail.
    /// Messages without a call id are never considered covered (cannot prove ownership).
    static func workActivityFullyCovered(
        _ block: WorkActivityBlock,
        coveredToolCallIds: Set<String>
    ) -> Bool {
        guard !coveredToolCallIds.isEmpty else { return false }
        var sawTool = false
        for item in block.items {
            guard case .tools(let messages) = item else { continue }
            for message in messages {
                sawTool = true
                let id = message.toolCallId?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                if id.isEmpty || !coveredToolCallIds.contains(id) {
                    return false
                }
            }
        }
        return sawTool
    }

    /// Prefer live/persisted steps; prepend transcript fallback steps whose tools
    /// (by toolCallId) or answers (by summary) are missing from the primary rail.
    static func mergeRailSteps(
        primary: [TurnStepSnapshot],
        fallback: [TurnStepSnapshot]
    ) -> [TurnStepSnapshot] {
        guard !fallback.isEmpty else { return primary }
        guard !primary.isEmpty else { return fallback }

        let coveredTools = coveredToolCallIds(from: primary)
        let primaryAnswers = Set(
            primary.compactMap { step -> String? in
                guard step.kind == .answer else { return nil }
                let summary = step.summary.trimmingCharacters(in: .whitespacesAndNewlines)
                return summary.isEmpty ? nil : summary
            }
        )

        let uncovered = fallback.filter { step in
            switch step.kind {
            case .tool:
                let id = step.toolCallId?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                if id.isEmpty {
                    // No stable id — keep fallback tools only when primary has none.
                    return coveredTools.isEmpty
                }
                return !coveredTools.contains(id)
            case .answer:
                let summary = step.summary.trimmingCharacters(in: .whitespacesAndNewlines)
                if summary.isEmpty { return false }
                return !primaryAnswers.contains(summary)
            case .thinking:
                // Live/persisted thinking is authoritative for the active rail.
                return false
            }
        }
        guard !uncovered.isEmpty else { return primary }
        return uncovered + primary
    }

    // MARK: Live thinking must not dual-enter the timeline with its assistant

    /// Assistant message ids already present as transcript bubbles.
    static func timelineAssistantMessageIds(in blocks: [ChatTimelineItem]) -> Set<String> {
        Set(
            blocks.compactMap { item in
                if case .assistant(let presentation) = item {
                    return presentation.message.id
                }
                return nil
            }
        )
    }

    /// True when a live work row already overlaps an existing work-activity block.
    static func timelineContainsWorkActivity(
        for live: WorkActivityBlock,
        in blocks: [ChatTimelineItem]
    ) -> Bool {
        let liveIds = Set(live.messageIds)
        guard !liveIds.isEmpty else { return false }
        return blocks.contains { item in
            guard case .workActivity(let presentation) = item else { return false }
            return !liveIds.isDisjoint(with: Set(presentation.block.messageIds))
        }
    }

    /// Live work safe to append onto the timeline.
    ///
    /// Drops thinking rows whose assistant message is already a timeline block —
    /// that dual path would produce duplicate `recon_think_<id>` steps and trap
    /// `Dictionary(uniqueKeysWithValues:)` during reconstruct. Tools and the
    /// activeTool pulse stay.
    static func liveWorkForTimelineInjection(
        _ live: WorkActivityBlock,
        timelineBlocks: [ChatTimelineItem]
    ) -> WorkActivityBlock? {
        if timelineContainsWorkActivity(for: live, in: timelineBlocks) {
            return nil
        }

        let assistantIds = timelineAssistantMessageIds(in: timelineBlocks)
        let items: [WorkActivityItem] = live.items.compactMap { item in
            switch item {
            case .thinking(let message):
                return assistantIds.contains(message.id) ? nil : item
            case .tools:
                return item
            }
        }

        if items.isEmpty {
            let tool = live.activeToolName?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            guard !tool.isEmpty else { return nil }
            return WorkActivityBlock(id: live.id, items: [], activeToolName: live.activeToolName)
        }

        if items.count == live.items.count {
            return live
        }
        return WorkActivityBlock(id: live.id, items: items, activeToolName: live.activeToolName)
    }

    /// When structured primary steps already own the rail, reconstruct is only
    /// needed for uncovered tools/answers — never for thinking-only turns.
    static func primaryRailNeedsTranscriptFallback(
        primary: [TurnStepSnapshot],
        turnHasToolMaterial: Bool
    ) -> Bool {
        guard !primary.isEmpty else { return true }
        if turnHasToolMaterial { return true }
        return primary.contains { $0.kind == .tool || $0.kind == .answer }
    }
}
