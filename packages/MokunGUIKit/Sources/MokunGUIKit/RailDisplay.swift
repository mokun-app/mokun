import Foundation

/// What an app's own step snapshot must offer for the kit to bind rail rows to it.
public protocol RailSnapshot {
    var id: String { get }
    var asRailStep: RailStep { get }
    /// The reasoning as the app shows it; empty when there is nothing to show.
    var railThoughtText: String { get }
    func applyingRailStep(_ rail: RailStep) -> Self
}

/// A rail row ready to paint: the contract row plus the snapshots it paints and expands from.
public struct RailDisplayRow<Step: RailSnapshot & Equatable>: Identifiable, Equatable {
    public let row: RailRow
    /// The snapshot the row paints: the one step, the joined thoughts, or for a merged row its
    /// latest step with the summed diff and the merged title.
    public let step: Step
    /// Every step the row stands for, in order.
    public let members: [Step]
    /// Reasoning of the thoughts that led up to this tool row.
    public let thoughts: [String]
    /// Failed steps a later step retried: the quiet "↻ N retry" line under the row, each opening
    /// with the failure detail its own policy resolves.
    public let retried: [Step]
    /// The edit → check loop a `run` row stands for.
    public let run: RailDisplayRun<Step>?

    public var id: String { row.id }

    /// Targets of a merged row; a single step keeps the detail its own policy resolves.
    public var mergedDetail: String? { row.kind == .tool && row.count > 1 ? row.targetsDetail : nil }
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

/// A tool in flight with the thoughts that ride on it, for the app's live line.
public struct RailDisplayPulse<Step: RailSnapshot & Equatable>: Identifiable, Equatable {
    public let step: Step
    public let thoughts: [String]

    public var id: String { step.id }
}

public struct RailDisplayProjection<Step: RailSnapshot & Equatable>: Equatable {
    public let rows: [RailDisplayRow<Step>]
    public let pulses: [RailDisplayPulse<Step>]
    public let visibleFrom: Int
    public let foldedSteps: Int

    /// Rows a live group shows while its earlier rows stay folded.
    public func visibleRows(revealingAll: Bool) -> ArraySlice<RailDisplayRow<Step>> {
        rows[(revealingAll ? 0 : min(visibleFrom, rows.count))...]
    }
}

/// `RailRows` over an app's snapshots: the one place rows and pulses are bound to them.
public enum RailDisplay {
    public static func project<Step: RailSnapshot & Equatable>(
        _ history: [Step], live: Bool, group: TurnGroup? = nil
    ) -> RailDisplayProjection<Step> {
        let byId = index(history)
        let runs = group?.runs ?? []
        let recovered = group?.recoveredStepIds ?? []
        let settled = RailRows.settle(steps: history.map(\.asRailStep), live: live)
        let projection = RailRows.project(
            steps: settled.steps, live: live, recoveredStepIds: recovered, runs: runs
        )
        let recoveredSet = Set(recovered)
        return RailDisplayProjection(
            rows: projection.rows.compactMap { displayRow($0, byId: byId, runs: runs, recovered: recoveredSet) },
            pulses: bindPulses(settled.pulses, byId: byId),
            visibleFrom: projection.visibleFrom,
            foldedSteps: projection.foldedSteps
        )
    }

    /// The tools in flight of a live group, for callers that paint them apart from the rail.
    public static func pulses<Step: RailSnapshot & Equatable>(_ history: [Step]) -> [RailDisplayPulse<Step>] {
        bindPulses(RailRows.settle(steps: history.map(\.asRailStep), live: true).pulses, byId: index(history))
    }

    /// By id without trapping on duplicates: the latest wins.
    static func index<Step: RailSnapshot>(_ steps: [Step]) -> [String: Step] {
        Dictionary(steps.map { ($0.id, $0) }, uniquingKeysWith: { _, latest in latest })
    }

    private static func bindPulses<Step: RailSnapshot & Equatable>(
        _ pulses: [RailPulse], byId: [String: Step]
    ) -> [RailDisplayPulse<Step>] {
        pulses.compactMap { pulse in
            byId[pulse.stepId].map {
                RailDisplayPulse(step: $0, thoughts: thoughtTexts(pulse.thoughtIds, byId: byId))
            }
        }
    }

    static func thoughtTexts<Step: RailSnapshot>(_ ids: [String], byId: [String: Step]) -> [String] {
        ids.compactMap { byId[$0]?.railThoughtText }.filter { !$0.isEmpty }
    }

    private static func displayRow<Step: RailSnapshot & Equatable>(
        _ row: RailRow, byId: [String: Step], runs: [TurnGroup.Run], recovered: Set<String>
    ) -> RailDisplayRow<Step>? {
        let members = row.stepIds.compactMap { byId[$0] }
        guard let first = members.first, let latest = members.last else { return nil }
        let thoughts = thoughtTexts(row.thoughtIds, byId: byId)
        let retried = row.retryIds.compactMap { byId[$0] }
        func make(_ step: Step, _ members: [Step], _ thoughts: [String], run: RailDisplayRun<Step>? = nil) -> RailDisplayRow<Step> {
            RailDisplayRow(row: row, step: step, members: members, thoughts: thoughts, retried: retried, run: run)
        }

        switch row.kind {
        case .thought:
            let joined = TurnStepCoalesce.coalesceThinking(members.map(\.asRailStep)).first
            let step = joined.map(first.applyingRailStep) ?? first
            return make(step, [step], [])
        case .agent:
            return make(first, members, thoughts)
        case .run:
            guard let run = bindRun(row.runId, runs: runs, byId: byId, recovered: recovered) else {
                return make(latest, members, thoughts)
            }
            let painted = members.last { !recovered.contains($0.id) } ?? latest
            return make(painted, members, thoughts, run: run)
        case .tool:
            return make(mergedStep(members, id: row.id, phase: row.phase, title: row.displayTitle), members, thoughts)
        }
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
