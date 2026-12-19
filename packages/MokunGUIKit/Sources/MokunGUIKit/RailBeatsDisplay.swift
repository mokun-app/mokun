import Foundation

/// A chip ready to paint: the contract chip plus the snapshots it paints and expands from.
public struct RailDisplayChip<Step: RailSnapshot & Equatable>: Identifiable, Equatable {
    public let chip: RailChip
    /// The snapshot the chip paints: the one step, or for a merged chip its latest step with the
    /// summed diff and the merged title.
    public let step: Step
    /// Every step the chip stands for, in order.
    public let members: [Step]
    /// Failed steps a later step retried: the quiet "retry" line under the beat.
    public let retried: [Step]
    /// The edit → check loop a `run` chip stands for.
    public let run: RailDisplayRun<Step>?

    public var id: String { chip.id }
}

/// A beat ready to paint: its thought as text and its chips.
public struct RailDisplayBeat<Step: RailSnapshot & Equatable>: Identifiable, Equatable {
    public let beat: RailBeat
    /// The beat's thoughts joined as the app shows them; empty when the beat has none worth showing.
    public let thought: String
    /// The beat's thought is the running one.
    public let streaming: Bool
    public let chips: [RailDisplayChip<Step>]

    public var id: String { beat.id }
}

public struct RailBeatsDisplayProjection<Step: RailSnapshot & Equatable>: Equatable {
    public let beats: [RailDisplayBeat<Step>]
    public let visibleFrom: Int
    public let foldedSteps: Int

    /// Beats a live group shows while its earlier beats stay folded.
    public func visibleBeats(revealingAll: Bool) -> ArraySlice<RailDisplayBeat<Step>> {
        beats[(revealingAll ? 0 : min(visibleFrom, beats.count))...]
    }

    /// The newest beat that has a thought: while the turn is live its thought stays open in a window.
    public var newestThoughtBeatId: String? { beats.last { !$0.thought.isEmpty }?.id }
}

/// `RailBeats` over an app's snapshots: the one place beats and chips are bound to them.
public enum RailBeatsDisplay {
    public static func project<Step: RailSnapshot & Equatable>(
        _ history: [Step], live: Bool, group: TurnGroup? = nil
    ) -> RailBeatsDisplayProjection<Step> {
        let byId = RailDisplay.index(history)
        let runs = group?.runs ?? []
        let recovered = group?.recoveredStepIds ?? []
        let projection = RailBeats.project(
            steps: history.map(\.asRailStep), live: live, recoveredStepIds: recovered, runs: runs
        )
        let recoveredSet = Set(recovered)
        return RailBeatsDisplayProjection(
            beats: projection.beats.map { beat in
                RailDisplayBeat(
                    beat: beat,
                    thought: thoughtText(beat.thoughtIds, byId: byId),
                    streaming: projection.liveThoughtId.map(beat.thoughtIds.contains) ?? false,
                    chips: beat.chips.compactMap { displayChip($0, byId: byId, runs: runs, recovered: recoveredSet) }
                )
            },
            visibleFrom: projection.visibleFrom,
            foldedSteps: projection.foldedSteps
        )
    }

    /// The thoughts of a beat as one text: consecutive thoughts coalesce the way a thought row's do.
    private static func thoughtText<Step: RailSnapshot>(_ ids: [String], byId: [String: Step]) -> String {
        let steps = ids.compactMap { byId[$0] }
        guard let first = steps.first else { return "" }
        let joined = TurnStepCoalesce.coalesceThinking(steps.map(\.asRailStep)).first
        return (joined.map(first.applyingRailStep) ?? first).railThoughtText
    }

    private static func displayChip<Step: RailSnapshot & Equatable>(
        _ chip: RailChip, byId: [String: Step], runs: [TurnGroup.Run], recovered: Set<String>
    ) -> RailDisplayChip<Step>? {
        let members = chip.stepIds.compactMap { byId[$0] }
        guard let first = members.first, let latest = members.last else { return nil }
        let retried = chip.retryIds.compactMap { byId[$0] }
        func make(_ step: Step, run: RailDisplayRun<Step>? = nil) -> RailDisplayChip<Step> {
            RailDisplayChip(chip: chip, step: step, members: members, retried: retried, run: run)
        }

        switch chip.kind {
        case .agent:
            return make(first)
        case .run:
            let run = RailDisplay.bindRun(chip.runId, runs: runs, byId: byId, recovered: recovered)
            return make(members.last { !recovered.contains($0.id) } ?? latest, run: run)
        case .tool, .explore:
            let title = chip.kind == .explore ? RailBeats.exploredTitle : (chip.title ?? latest.asRailStep.title)
            return make(RailDisplay.mergedStep(members, id: chip.id, phase: chip.phase, title: title))
        }
    }
}
