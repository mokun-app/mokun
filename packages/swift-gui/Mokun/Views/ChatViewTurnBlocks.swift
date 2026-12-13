// ChatViewTurnBlocks.swift
// The blocks inside one ConversationTurnChrome: which assistant bubbles the turn
// draws, which of them carries the footer, and the answer cards it hosts.

import SwiftUI

/// What the blocks of one turn need besides the block itself.
struct TurnBlockContext {
    let turn: ConversationTurnPresentation
    let liveWork: WorkActivityBlock?
    let latestAssistantId: String?
    let turnFinalAssistantIds: Set<String>
    let canShowAssistantFooter: Bool
    let isGenerating: Bool
    let harnessInlineNotice: String?
    let awaitingUserInput: Bool
    let isLiveTurn: Bool
    /// The chrome paints a step timeline, so tool rows and in-between sentences
    /// the rail already carries are not drawn a second time.
    let hasStructuredSteps: Bool
    let coveredToolIds: Set<String>
    /// Messages whose prose the rail paints as answer steps (the runtime names them).
    let paintedMessageIds: Set<String>
    let live: ChatLiveContext?
}

extension ChatView {
    func turnFooterVisible(_ block: ChatTimelineItem, _ ctx: TurnBlockContext) -> Bool {
        ChatRenderState.assistantFooterVisible(
            blockId: block.id,
            turnFinalAssistantIds: ctx.turnFinalAssistantIds,
            latestAssistantId: ctx.latestAssistantId,
            canShowAssistantFooter: ctx.canShowAssistantFooter
        )
    }

    /// Whether a structured turn draws this assistant message as a bubble.
    /// Between-tool sentences belong on the rail (`.answer` steps naming their
    /// message), and ask-user prose lives in the composer bar.
    func turnDrawsAssistantBubble(_ presentation: AssistantMessagePresentation, _ ctx: TurnBlockContext) -> Bool {
        guard ctx.hasStructuredSteps else { return true }
        if !presentation.message.text.containsNonWhitespace || ctx.awaitingUserInput { return false }
        return !ctx.paintedMessageIds.contains(presentation.id)
    }

    /// The assistant message whose row hosts the turn's answer cards: the one
    /// that shows the actions footer. Nil when none does (card without answer
    /// text, a still-streaming turn) — the cards then stay standalone rows.
    func answerCardHostId(_ items: [ChatTimelineItem], _ ctx: TurnBlockContext) -> String? {
        guard !ChatOutlinePlacement.answerCards(in: items).isEmpty else { return nil }
        return items.last { block in
            guard case .assistant(let presentation) = block else { return false }
            return presentation.message.text.containsNonWhitespace
                && turnFooterVisible(block, ctx)
                && turnDrawsAssistantBubble(presentation, ctx)
        }?.id
    }

    @ViewBuilder
    func turnBlockViews(_ items: [ChatTimelineItem], _ ctx: TurnBlockContext) -> some View {
        let hostId = answerCardHostId(items, ctx)
        let cards = hostId == nil ? [] : ChatOutlinePlacement.answerCards(in: items)
        let absorbed = Set(cards.map(\.id))
        ForEach(items.filter { block in
            guard case .outline(let row) = block else { return true }
            return !absorbed.contains(row.id)
        }) { block in
            turnBlockView(block, ctx, answerCards: block.id == hostId ? cards : [])
        }
    }

    @ViewBuilder
    private func turnBlockView(
        _ block: ChatTimelineItem,
        _ ctx: TurnBlockContext,
        answerCards: [OutlineRowPresentation]
    ) -> some View {
        switch block {
        case .workActivity(let presentation) where ctx.hasStructuredSteps:
            let widgets = presentation.block.items.flatMap { item -> [StoreMessage] in
                if case .tools(let messages) = item { return messages }
                return []
            }.filter { $0.inlineWidget != nil }
            if !widgets.isEmpty {
                InlineWidgetGroupRow(messages: widgets)
                    .id("widgets_\(block.id)")
            }
            // Uncovered transcript tools stay visible when the volatile live
            // rail is missing or partial mid-run.
            if !ChatChromePolicy.workActivityFullyCovered(
                presentation.block,
                coveredToolCallIds: ctx.coveredToolIds
            ) {
                turnBlock(block, ctx, answerCards: answerCards)
            }
        case .assistant(let presentation) where ctx.hasStructuredSteps:
            if turnDrawsAssistantBubble(presentation, ctx) {
                turnBlock(block, ctx, answerCards: answerCards)
            }
        default:
            turnBlock(block, ctx, answerCards: answerCards)
        }
    }

    private func turnBlock(
        _ block: ChatTimelineItem,
        _ ctx: TurnBlockContext,
        answerCards: [OutlineRowPresentation]
    ) -> some View {
        blockView(
            block,
            liveWork: ctx.liveWork,
            showsAssistantFooter: turnFooterVisible(block, ctx),
            hidesAssistantReasoning: ctx.hasStructuredSteps,
            isGenerating: ctx.isGenerating,
            harnessInlineNotice: ctx.harnessInlineNotice,
            live: ctx.live,
            answerCards: answerCards
        )
        .id(block.id)
    }
}
