// ChatTurnRail.swift
// What a conversation turn derives from its blocks and the live presentation:
// rail steps, header summary and the message ids the rail already paints.
// The trailing live turn is re-read per token, so its derivation is memoised on exactly the inputs it reads.

import MokunGUIKit
import SwiftUI

struct TurnRailDerivation {
    let steps: [TurnStepSnapshot]
    let summary: String
    let paintedMessageIds: Set<String>

    /// The messages whose prose the steps paint: an answer step names its message.
    static func paintedMessageIds(in steps: [TurnStepSnapshot]) -> Set<String> {
        Set(steps.compactMap { $0.kind == .answer ? $0.messageId : nil })
    }

    /// The turn's rail. `live` is the running turn's presentation, nil for any other turn:
    /// it owns the rail until the transcript persists it, post-commit handoff included.
    static func steps(of turn: ConversationTurnPresentation, live: LiveTurnPresentation?) -> [TurnStepSnapshot] {
        if let live, !live.steps.isEmpty { return live.steps }
        // Never blank the rail while generating just because live was briefly nil.
        return turn.persistedTurnPresentations.last(where: { !$0.steps.isEmpty })?.steps ?? []
    }

    /// The runtime-owned header label, live and finished alike.
    static func summary(of turn: ConversationTurnPresentation, live: LiveTurnPresentation?) -> String {
        if let live, !live.steps.isEmpty, let summary = live.collapseSummary, !summary.isEmpty {
            return summary
        }
        return turn.persistedTurnPresentations.last?.collapseSummary ?? ""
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
        isLiveTurn: Bool,
        live: ChatLiveContext?
    ) -> TurnRailDerivation {
        let compute = {
            let running = isLiveTurn ? live?.state.liveTurnPresentation : nil
            let steps = TurnRailDerivation.steps(of: turn, live: running)
            return TurnRailDerivation(
                steps: steps,
                summary: TurnRailDerivation.summary(of: turn, live: running),
                paintedMessageIds: TurnRailDerivation.paintedMessageIds(in: steps)
            )
        }
        guard isLiveTurn else { return compute() }
        let key = TurnRailMemo.Key(
            blocksVersion: timeline.cachedBlocksVersion,
            turnId: turn.id,
            itemCount: turn.items.count,
            presentation: live?.state.liveTurnPresentation
        )
        return timeline.turnRailMemo.derive(key: key, compute: compute)
    }
}
