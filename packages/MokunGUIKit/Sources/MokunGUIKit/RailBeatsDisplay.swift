import Foundation

/// What an app's own step snapshot must offer for the kit to bind rail beats to it.
public protocol RailSnapshot {
    var id: String { get }
    var asRailStep: RailStep { get }
    /// The reasoning as the app shows it; empty when there is nothing to show.
    var railThoughtText: String { get }
    func applyingRailStep(_ rail: RailStep) -> Self
}

/// A run bound to its snapshots: what a client needs to paint the run row and its rounds.
public struct RailDisplayRun<Step: RailSnapshot & Equatable>: Equatable {
    /// One round: the wire round plus the snapshots of its steps that are present.
    public struct Round: Equatable, Identifiable {
        /// 1-based, as the round is numbered on screen.
        public let number: Int
        public let round: TurnGroup.Run.Round
        public let steps: [Step]
        /// Steps of the round that failed and were retried (also in `steps`).
        public let retried: [Step]

        public var id: Int { number }
    }

    public let run: TurnGroup.Run
    public let rounds: [Round]
}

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
        let byId = RailBeatsDisplay.index(history)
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
            let run = RailBeatsDisplay.bindRun(chip.runId, runs: runs, byId: byId, recovered: recovered)
            return make(members.last { !recovered.contains($0.id) } ?? latest, run: run)
        case .tool, .explore:
            let title = chip.kind == .explore ? RailBeats.exploredTitle : (chip.title ?? latest.asRailStep.title)
            return make(RailBeatsDisplay.mergedStep(members, id: chip.id, phase: chip.phase, title: title))
        }
    }

    /// By id without trapping on duplicates: the latest wins.
    static func index<Step: RailSnapshot>(_ steps: [Step]) -> [String: Step] {
        Dictionary(steps.map { ($0.id, $0) }, uniquingKeysWith: { _, latest in latest })
    }

    /// The run bound to its snapshots, rounds numbered from 1; nil when the group has no such run.
    static func bindRun<Step: RailSnapshot & Equatable>(
        _ runId: String?, runs: [TurnGroup.Run], byId: [String: Step], recovered: Set<String>
    ) -> RailDisplayRun<Step>? {
        guard let run = runs.first(where: { $0.id == runId }) else { return nil }
        let rounds = run.rounds.enumerated().map { offset, round -> RailDisplayRun<Step>.Round in
            let steps = round.stepIds.compactMap { byId[$0] }
            return .init(number: offset + 1, round: round, steps: steps, retried: steps.filter { recovered.contains($0.id) })
        }
        return RailDisplayRun(run: run, rounds: rounds)
    }

    /// What a merged row or chip paints: its latest member, which carries the actions and command,
    /// with the summed diff and the merged title. A single member paints as it is.
    static func mergedStep<Step: RailSnapshot>(
        _ members: [Step], id: String, phase: RailStep.Phase, title: String
    ) -> Step {
        let latest = members[members.count - 1]
        guard members.count > 1 else { return latest }
        let steps = members.map(\.asRailStep)
        var rail = latest.asRailStep
        rail.id = id
        rail.phase = phase
        rail.title = title
        rail.additions = summed(steps.map(\.additions))
        rail.deletions = summed(steps.map(\.deletions))
        return latest.applyingRailStep(rail)
    }

    private static func summed(_ values: [Int?]) -> Int? {
        let total = values.compactMap { $0 }.reduce(0, +)
        return total > 0 ? total : nil
    }
}
