import MokunGUIKit
import Foundation

/// One call of an assistant row (`StoreMessage.toolCalls`); only its presence matters here.
struct ChatToolCallRef: Codable, Hashable {
    var id: String? = nil
}

/// Mid-turn prose that the turn's rail already paints. The runtime puts the prose of an assistant
/// row into its turn's rail as an answer step that names the row (`messageId`), so drawing the row
/// too shows the same sentence twice. The row that carries the rail is never hidden: it draws the
/// rail, so hiding it would hide the whole turn.
enum RailNarration {
    /// Ids of rows an answer step names: on a finished rail of any row, or on `liveSteps` for the
    /// turn still running. A row that carries a rail stays.
    static func coveredIds(in messages: [ChatMessage], liveSteps: [TurnStepSnapshot]) -> Set<String> {
        var painted = paintedIds(liveSteps)
        for row in messages { painted.formUnion(paintedIds(row.turnPresentation?.steps ?? [])) }
        let carriers = Set(messages.filter { $0.turnPresentation != nil }.map(\.id))
        return painted.subtracting(carriers)
    }

    /// The rail steps a row draws above its own text: its own answer step is the text itself,
    /// drawn once below the rail.
    static func railSteps(_ steps: [TurnStepSnapshot], ownId: String) -> [TurnStepSnapshot] {
        steps.filter { $0.kind != .answer || $0.messageId != ownId }
    }

    private static func paintedIds(_ steps: [TurnStepSnapshot]) -> Set<String> {
        Set(steps.compactMap { $0.kind == .answer ? $0.messageId : nil })
    }
}
