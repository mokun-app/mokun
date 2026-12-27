// Models/AgentStatePatchPlane+LiveTurn.swift
// The `liveTurnDelta` applier: the inverse of runtime `ipc/live-turn-delta.ts`.

import Foundation

extension AgentStatePatchPlane {
    /// Steps upsert by id. Every other field follows the delta by presence (a value sets, `null`
    /// clears, absent keeps). A delta for a turn that is not held starts an empty rail, so nothing
    /// of another turn's rail survives it. `collapsePhrases` is not modelled: the header draws the
    /// runtime's `collapseSummary`.
    static func applyLiveTurnDelta(_ presentation: inout LiveTurnPresentation?, _ value: Any) {
        if value is NSNull { presentation = nil; return }
        guard let delta = value as? [String: Any],
              let turnId = delta["turnId"] as? String,
              !turnId.isEmpty else { return }

        let held = presentation?.turnId == turnId ? presentation : nil
        var next = held ?? LiveTurnPresentation(
            turnId: turnId, steps: [], startedAt: Date().timeIntervalSince1970 * 1000
        )
        next.steps = mergedSteps(next.steps, delta)
        if let startedAt = (delta["startedAt"] as? NSNumber)?.doubleValue { next.startedAt = startedAt }
        follow(&next.collapseSummary, delta["collapseSummary"])
        follow(&next.groups, delta["groups"])
        follow(&next.filesChanged, delta["filesChanged"])
        follow(&next.deliverableFiles, delta["deliverableFiles"])
        follow(&next.bodiesDeferred, delta["bodiesDeferred"])
        presentation = next
    }

    /// A value that does not decode leaves the field and is recorded for a resync.
    private static func follow<T: Decodable>(_ field: inout T?, _ value: Any?) {
        guard let value else { return }
        assignDecodable(&field, value)
    }

    private static func mergedSteps(_ held: [TurnStepSnapshot], _ delta: [String: Any]) -> [TurnStepSnapshot] {
        var steps = held
        if let removeAny = delta["removeStepIds"] as? [Any] {
            let removeIds = Set(removeAny.compactMap { $0 as? String })
            if !removeIds.isEmpty { steps.removeAll { removeIds.contains($0.id) } }
        }
        if let raw = delta["upsertSteps"], let upsert: [TurnStepSnapshot] = decode(raw) {
            for step in upsert {
                if let index = steps.firstIndex(where: { $0.id == step.id }) {
                    steps[index] = step
                } else {
                    steps.append(step)
                }
            }
        }
        return steps
    }
}
