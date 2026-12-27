import MokunGUIKit
import Foundation

/// A transcript row the runtime marks as outline material instead of a tool
/// step: a chapter divider (`presentation.chapter`), a side-task card
/// (`presentation.sideTask`), an e-mail draft card (`presentation.emailDraft`),
/// follow-up chips (`presentation.followUps`) or a map card (`presentation.places`).
/// None of them ever renders as a rail step.
struct OutlineRowPresentation: Identifiable {
    enum Kind {
        case chapter(ChapterPresentation)
        case sideTask(SideTaskPresentation)
        case emailDraft(EmailDraftPresentation)
        case followUps(FollowUpsPresentation)
        case places(PlacesPresentation)
    }

    let message: StoreMessage
    let kind: Kind

    var id: String { message.id }

    init?(message: StoreMessage) {
        guard message.isTool || message.toolName != nil, let presentation = message.presentation else { return nil }
        if let chapter = presentation.chapter {
            kind = .chapter(chapter)
        } else if let sideTask = presentation.sideTask {
            kind = .sideTask(sideTask)
        } else if let emailDraft = presentation.emailDraft {
            kind = .emailDraft(emailDraft)
        } else if let followUps = presentation.followUps {
            kind = .followUps(followUps)
        } else if let places = presentation.places {
            kind = .places(places)
        } else {
            return nil
        }
        self.message = message
    }

    var isChapter: Bool {
        if case .chapter = kind { return true }
        return false
    }

    /// A card that belongs to the answer (side task, e-mail draft, map): the
    /// turn draws it inside the footer-bearing assistant row, above its actions.
    /// Chapter dividers are structure and follow-up chips are the next prompt,
    /// so both stay separate rows.
    var isAnswerCard: Bool {
        switch kind {
        case .sideTask, .emailDraft, .places: return true
        case .chapter, .followUps: return false
        }
    }

    /// Row-height guess before the row has been measured.
    var estimatedHeight: CGFloat {
        switch kind {
        case .chapter: return 36
        case .followUps: return 48
        case .places: return 360
        case .sideTask, .emailDraft: return 96
        }
    }
}

extension StoreMessage {
    /// True for `mark_chapter` / `suggest_side_task` / `draft_email` / `suggest_followups` /
    /// `show_places` rows (structured, not by tool name).
    var isOutlineRow: Bool {
        guard let presentation else { return false }
        return presentation.chapter != nil || presentation.sideTask != nil || presentation.emailDraft != nil
            || presentation.followUps != nil || presentation.places != nil
    }
}

extension ChatToolMessageIndex {
    /// A rail step whose tool row is outline material — dropped from the rail,
    /// drawn as a divider / card instead.
    func isOutlineStep(_ step: TurnStepSnapshot) -> Bool {
        message(forToolCallId: step.toolCallId)?.isOutlineRow == true
    }
}

enum ChatOutlinePlacement {
    /// Items that join the assistant turn around them (the turn chrome hosts them).
    static func belongsToTurn(_ item: ChatTimelineItem) -> Bool {
        switch item {
        case .assistant, .workActivity, .subAgent:
            return true
        case .outline(let presentation):
            return !presentation.isChapter
        case .user, .system:
            return false
        }
    }

    /// `belongsToTurn` for the item at `index`: a system row in the middle of a turn (a compaction, a discarded
    /// reply) stays in it. The turn's `turnPresentation` sits on its last answer, so a row after that answer,
    /// before the next user message or at the end is between turns.
    static func joinsTurn(at index: Int, in items: [ChatTimelineItem]) -> Bool {
        guard items[index].isSystem else { return belongsToTurn(items[index]) }
        let before = items[..<index].last { item in
            if case .outline(let row) = item { return row.isChapter }
            return !item.isSystem
        }
        guard let before, belongsToTurn(before),
              let after = items[(index + 1)...].first(where: { !$0.isSystem }), belongsToTurn(after)
        else { return false }
        if case .assistant(let answer) = before { return answer.message.turnPresentation == nil }
        return true
    }

    /// The answer cards among a turn's items, in transcript order.
    static func answerCards(in items: [ChatTimelineItem]) -> [OutlineRowPresentation] {
        items.compactMap { item in
            guard case .outline(let row) = item, row.isAnswerCard else { return nil }
            return row
        }
    }

    /// Where a jump to `blocks[index]` lands: the id of a view the transcript
    /// really draws, since `scrollTo` on any other id does nothing. Inside a
    /// turn only the answer (the last assistant message with text, also the
    /// host of the turn's answer cards) and the standalone cards have a row of
    /// their own; tool / work blocks and between-tool sentences live on the
    /// turn's steps rail, so they land on the turn row. `nil` for an index a
    /// rebuilt timeline no longer has.
    static func jumpTargetId(forBlockAt index: Int, in blocks: [ChatTimelineItem]) -> String? {
        guard blocks.indices.contains(index) else { return nil }
        let block = blocks[index]
        guard joinsTurn(at: index, in: blocks) else { return block.id }
        let run = turnRun(around: index, in: blocks)
        let host = blocks[run].last { item in
            guard case .assistant(let presentation) = item else { return false }
            return presentation.message.text.containsNonWhitespace
        }
        switch block {
        case .outline(let row):
            return row.isAnswerCard ? (host?.id ?? block.id) : block.id
        case .assistant where block.id == host?.id, .subAgent, .system:
            return block.id
        default:
            return groupConversationTurns(Array(blocks[run])).first?.id ?? block.id
        }
    }

    /// Place outline rows around the turn that contains their tool row: a
    /// chapter divider right ABOVE that turn, a side-task / e-mail / follow-up / map card at its END (the
    /// card then renders inside the turn, after the answer). A row whose turn
    /// has no visible item yet attaches to the turn that follows its nearest
    /// visible predecessor. `orderedMessages` is the full transcript in order.
    static func place(
        _ outline: [OutlineRowPresentation],
        into items: [ChatTimelineItem],
        orderedMessages: [StoreMessage]
    ) -> [ChatTimelineItem] {
        guard !outline.isEmpty else { return items }
        var itemIndexByMessageId: [String: Int] = [:]
        for (index, item) in items.enumerated() {
            for id in item.messageIds { itemIndexByMessageId[id] = index }
        }
        var positionByMessageId: [String: Int] = [:]
        for (position, message) in orderedMessages.enumerated() {
            positionByMessageId[message.id] = position
        }

        // (insert before item index, rank, row) — at one boundary a closing
        // side task comes before the next turn's chapter.
        var insertions: [(index: Int, rank: Int, order: Int, item: ChatTimelineItem)] = []
        for (order, row) in outline.enumerated() {
            let anchor = anchorItemIndex(
                for: row.message,
                positionByMessageId: positionByMessageId,
                itemIndexByMessageId: itemIndexByMessageId,
                orderedMessages: orderedMessages
            )
            let run = turnRun(around: anchor, in: items)
            let index = row.isChapter ? run.lowerBound : run.upperBound
            insertions.append((index, row.isChapter ? 1 : 0, order, .outline(row)))
        }
        insertions.sort { lhs, rhs in
            if lhs.index != rhs.index { return lhs.index < rhs.index }
            if lhs.rank != rhs.rank { return lhs.rank < rhs.rank }
            return lhs.order < rhs.order
        }

        var result: [ChatTimelineItem] = []
        result.reserveCapacity(items.count + insertions.count)
        var cursor = 0
        for (index, item) in items.enumerated() {
            while cursor < insertions.count, insertions[cursor].index == index {
                result.append(insertions[cursor].item)
                cursor += 1
            }
            result.append(item)
        }
        while cursor < insertions.count {
            result.append(insertions[cursor].item)
            cursor += 1
        }
        return result
    }

    /// Index of the item holding the nearest earlier visible message; -1 when none.
    private static func anchorItemIndex(
        for message: StoreMessage,
        positionByMessageId: [String: Int],
        itemIndexByMessageId: [String: Int],
        orderedMessages: [StoreMessage]
    ) -> Int {
        guard let position = positionByMessageId[message.id] else { return items(before: message, orderedMessages, itemIndexByMessageId) }
        var cursor = position - 1
        while cursor >= 0 {
            if let index = itemIndexByMessageId[orderedMessages[cursor].id] { return index }
            cursor -= 1
        }
        return -1
    }

    /// Fallback when the row is not in `orderedMessages`: compare by store order.
    private static func items(
        before message: StoreMessage,
        _ orderedMessages: [StoreMessage],
        _ itemIndexByMessageId: [String: Int]
    ) -> Int {
        let earlier = orderedMessages.last { $0.order < message.order && itemIndexByMessageId[$0.id] != nil }
        return earlier.flatMap { itemIndexByMessageId[$0.id] } ?? -1
    }

    /// Half-open range of the turn run containing `anchor` (or the run that
    /// starts right after a non-turn anchor; empty at `anchor + 1` when none).
    static func turnRun(around anchor: Int, in items: [ChatTimelineItem]) -> Range<Int> {
        if anchor >= 0, anchor < items.count, joinsTurn(at: anchor, in: items) {
            var start = anchor
            while start > 0, joinsTurn(at: start - 1, in: items) { start -= 1 }
            var end = anchor + 1
            while end < items.count, joinsTurn(at: end, in: items) { end += 1 }
            return start..<end
        }
        let start = min(max(anchor + 1, 0), items.count)
        var end = start
        while end < items.count, joinsTurn(at: end, in: items) { end += 1 }
        return start..<end
    }
}
