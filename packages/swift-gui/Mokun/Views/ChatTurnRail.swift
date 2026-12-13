// ChatTurnRail.swift
// What a conversation turn derives from its blocks and the live presentation:
// rail steps, header summary and the tool / message ids the rail already
// paints. The trailing live turn is re-read per token,
// so its derivation is memoised on exactly the inputs it reads.

import SwiftUI

struct TurnRailDerivation {
    let steps: [TurnStepSnapshot]
    let summary: String
    let coveredToolIds: Set<String>
    let paintedMessageIds: Set<String>

    /// The messages whose prose the steps paint: an answer step names its message.
    static func paintedMessageIds(in steps: [TurnStepSnapshot]) -> Set<String> {
        Set(steps.compactMap { $0.kind == .answer ? $0.messageId : nil })
    }
}

/// Single-entry memo for the trailing live turn. Everything the derivation
/// reads is in the key, so a token that only grows the streaming text hits.
@MainActor
final class TurnRailMemo {
    struct Key: Equatable {
        let blocksVersion: Int
        let turnId: String
        let itemCount: Int
        let liveHasToolMaterial: Bool
        let presentation: LiveTurnPresentation?
    }

    private var entry: (key: Key, value: TurnRailDerivation)?
    private(set) var computeCount = 0

    func derive(key: Key, compute: () -> TurnRailDerivation) -> TurnRailDerivation {
        if let entry, entry.key == key { return entry.value }
        computeCount += 1
        let value = compute()
        entry = (key, value)
        return value
    }
}

extension ChatView {
    func turnRail(
        _ turn: ConversationTurnPresentation,
        liveWork: WorkActivityBlock?,
        isLiveTurn: Bool,
        live: ChatLiveContext?
    ) -> TurnRailDerivation {
        let compute = {
            let steps = conversationTurnSteps(turn, liveWork: liveWork, isLiveTurn: isLiveTurn, live: live)
            return TurnRailDerivation(
                steps: steps,
                summary: conversationTurnSummary(turn, liveWork: liveWork, isLiveTurn: isLiveTurn, live: live),
                coveredToolIds: steps.isEmpty ? [] : ChatChromePolicy.coveredToolCallIds(from: steps),
                paintedMessageIds: TurnRailDerivation.paintedMessageIds(in: steps)
            )
        }
        guard isLiveTurn else { return compute() }
        let key = TurnRailMemo.Key(
            blocksVersion: timeline.cachedBlocksVersion,
            turnId: turn.id,
            itemCount: turn.items.count,
            liveHasToolMaterial: liveWork?.items.contains(where: {
                if case .tools = $0 { return true }
                return false
            }) == true,
            presentation: live?.state.liveTurnPresentation
        )
        return timeline.turnRailMemo.derive(key: key, compute: compute)
    }
}
