import Foundation

/// `suggest_followups` row (`presentation.followUps`): prompts the user may send
/// next, drawn as chips under the newest turn. Wire shape owned by the runtime
/// (`agent/presentation/follow-ups.ts`).
struct FollowUpsPresentation: Codable, Hashable {
    let suggestions: [String]
}

/// When the chips under a turn are offered. They belong to the newest turn only:
/// a later user message, or a run in progress, retires them.
enum FollowUpChipsPolicy {
    static func isVisible(rowOrder: Int, lastUserOrder: Int?, isGenerating: Bool) -> Bool {
        guard !isGenerating else { return false }
        guard let lastUserOrder else { return true }
        return rowOrder > lastUserOrder
    }

    static func isVisible(row: StoreMessage, in messages: [StoreMessage], isGenerating: Bool) -> Bool {
        isVisible(
            rowOrder: row.order,
            lastUserOrder: messages.last(where: \.isUser)?.order,
            isGenerating: isGenerating
        )
    }
}
