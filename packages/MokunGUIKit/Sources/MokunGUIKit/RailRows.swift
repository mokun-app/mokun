import Foundation

/// One display row of a tool-rail group. Mirrors `contracts/rail-rows.json`.
public struct RailRow: Sendable, Equatable, Identifiable {
    public enum Kind: Sendable, Equatable {
        case tool, thought, agent, run
    }

    public var kind: Kind
    /// Every step the row stands for, in order.
    public var stepIds: [String]
    /// Finished thoughts that led up to this tool row.
    public var thoughtIds: [String]
    /// Base title of a tool row (without a count); empty for a thought row.
    public var title: String
    /// Non-empty subtitles in order, de-duplicated, at most `RailRows.maxTargets`.
    public var targets: [String]
    /// Distinct subtitles beyond `targets`.
    public var moreTargets: Int
    /// Steps without a subtitle.
    public var missingTargets: Int
    public var phase: RailStep.Phase
    /// The sub-agent an `agent` row stands for; nil for every other kind.
    public var agentId: String?
    /// The `TurnGroup.Run` a `run` row stands for; nil for every other kind.
    public var runId: String?
    /// Failed steps a later step retried with success: no rows of their own, drawn as a quiet retry.
    public var retryIds: [String] = []

    public var count: Int { stepIds.count }
    /// Stable while later steps merge in.
    public var id: String { stepIds[0] }

    /// Title with the localized repeat count when several steps merged.
    public var displayTitle: String {
        kind == .tool && count > 1 ? TurnStepCoalesce.repeatedTitle(title, count: count) : title
    }

    /// "a, b, c +1" — nil when no step carried a target.
    public var targetsDetail: String? {
        guard !targets.isEmpty else { return nil }
        let list = targets.joined(separator: ", ")
        return moreTargets > 0 ? "\(list) +\(moreTargets.formatted())" : list
    }
}

public struct RailProjection: Sendable, Equatable {
    public var rows: [RailRow]
    /// The running thought at the end of a live group; it is no row.
    public var liveThoughtId: String?
    /// Index of the first open row; earlier rows fold into "N earlier steps".
    public var visibleFrom: Int
    /// Tool steps in the rows before `visibleFrom`.
    public var foldedSteps: Int
}

/// A tool in flight, painted outside the rail as the live line. A finished thought that came
/// before it rides on it (`thoughtIds`) instead of showing as a row of its own.
public struct RailPulse: Sendable, Equatable {
    public var stepId: String
    public var thoughtIds: [String]
}

/// The row projection of the iOS Companion, until it moves to `RailBeats` (then this dies with `RailDisplay`).
public enum RailRows {
    /// Rows a live group keeps open.
    /// @provenance contract
    public static let liveWindow = 4
    /// Targets a merged row names before "+N".
    /// @provenance contract
    public static let maxTargets = 3

    /// The one place steps become rows: thoughts attach to the next tool, consecutive same-title
    /// tools merge across thoughts (never a stopped one, a failure only with failures), a live group opens its tail.
    /// `recoveredStepIds` and `runs` are the runtime group's (`TurnGroup`): retried failures ride on
    /// the row of the call that retried them, each run's steps become one `run` row.
    public static func project(
        steps: [RailStep], live: Bool, recoveredStepIds: [String] = [], runs: [TurnGroup.Run] = []
    ) -> RailProjection {
        let liveThoughtId = live ? runningTailThoughtId(steps) : nil
        let recovered = Set(recoveredStepIds)
        let present = Set(steps.map(\.id))
        let runOfStep = runIndex(runs, present: present)
        var builders: [Builder] = []
        var thoughtIds: [String] = []
        var thoughtPhase: RailStep.Phase = .completed
        var retried: [RailStep] = []

        for step in steps {
            switch step.kind {
            case .answer:
                continue
            case .thinking:
                guard step.id != liveThoughtId else { continue }
                thoughtIds.append(step.id)
                thoughtPhase = step.phase
            case .tool:
                let base = TurnStepCoalesce.toolTitleBase(step.title)
                if let runId = runOfStep[step.id] {
                    if let own = builders.firstIndex(where: { $0.runId == runId }) {
                        builders[own].absorb(step)
                        builders[own].thoughtIds += thoughtIds
                    } else {
                        builders.append(Builder(step: step, base: base, thoughtIds: thoughtIds, runId: runId))
                    }
                } else if recovered.contains(step.id), step.phase == .failed, step.subAgentId == nil {
                    retried.append(step)
                    continue
                } else if let agent = step.subAgentId {
                    if let own = builders.firstIndex(where: { $0.agentId == agent }) {
                        builders[own].absorb(step)
                        builders[own].thoughtIds += thoughtIds
                    } else {
                        builders.append(Builder(step: step, base: base, thoughtIds: thoughtIds))
                    }
                } else if let last = builders.indices.last, builders[last].accepts(step, base: base) {
                    builders[last].absorb(step)
                    builders[last].thoughtIds += thoughtIds
                } else {
                    builders.append(Builder(step: step, base: base, thoughtIds: thoughtIds))
                }
                let carried = retried.filter { retries($0, with: step) }
                if !carried.isEmpty, let landed = builders.firstIndex(where: { $0.stepIds.contains(step.id) }) {
                    builders[landed].retryIds += carried.map(\.id)
                    retried.removeAll { failed in carried.contains { $0.id == failed.id } }
                }
                thoughtIds = []
            }
        }
        builders += retried.map { Builder(step: $0, base: TurnStepCoalesce.toolTitleBase($0.title), thoughtIds: []) }
        if !thoughtIds.isEmpty {
            builders.append(Builder(thoughtStepIds: thoughtIds, phase: thoughtPhase))
        }

        let rows = builders.map(\.row)
        guard live, rows.count > liveWindow else {
            return RailProjection(rows: rows, liveThoughtId: liveThoughtId, visibleFrom: 0, foldedSteps: 0)
        }
        let from = rows.count - liveWindow
        let folded = rows[..<from].reduce(0) { $0 + ($1.kind == .thought ? 0 : $1.count) }
        return RailProjection(rows: rows, liveThoughtId: liveThoughtId, visibleFrom: from, foldedSteps: folded)
    }

    /// Splits the tools in flight off a live group: they are painted below the answer, not in the
    /// rail, and the finished thoughts right before one move with it. `steps` is what to project.
    public static func settle(steps: [RailStep], live: Bool) -> (steps: [RailStep], pulses: [RailPulse]) {
        guard live else { return (steps, []) }
        var kept: [RailStep] = []
        var held: [RailStep] = []
        var pulses: [RailPulse] = []
        for step in steps {
            guard step.kind == .tool, step.subAgentId == nil, step.phase == .running || step.phase == .pending else {
                if step.kind != .thinking {
                    kept += held
                    held = []
                    kept.append(step)
                } else {
                    held.append(step)
                }
                continue
            }
            pulses.append(RailPulse(stepId: step.id, thoughtIds: held.filter(isFinishedThought).map(\.id)))
            kept += held.filter { !isFinishedThought($0) }
            held = []
        }
        return (kept + held, pulses)
    }

    /// Whether `later` is the call that made the failed step good: the runtime's own test, the same tool
    /// on the same file. A step without a tool name, or either without a target path, matches.
    static func retries(_ failed: RailStep, with later: RailStep) -> Bool {
        guard let name = failed.toolName, let laterName = later.toolName else { return true }
        guard name == laterName else { return false }
        guard let path = failed.targetPath, let laterPath = later.targetPath, !path.isEmpty, !laterPath.isEmpty
        else { return true }
        return path == laterPath
    }

    /// Step id → run id for runs with at least one step present; the first run claiming a step wins.
    static func runIndex(_ runs: [TurnGroup.Run], present: Set<String>) -> [String: String] {
        var index: [String: String] = [:]
        for run in runs where run.stepIds.contains(where: present.contains) {
            for id in run.stepIds where present.contains(id) && index[id] == nil { index[id] = run.id }
        }
        return index
    }

    /// A stop never merges; a failure merges only with a failure, so repeated failed attempts of
    /// one call are one failed chip or row and a success is never hidden among them.
    static func merges(_ open: RailStep.Phase, _ next: RailStep.Phase) -> Bool {
        open != .cancelled && next != .cancelled && (open == .failed) == (next == .failed)
    }

    private static func isFinishedThought(_ step: RailStep) -> Bool {
        step.phase != .running && step.phase != .pending || step.completedAt != nil
    }

    /// "N earlier steps" for the rows a live group keeps folded — not "+N more", which the
    /// group header already uses for its overflowing categories.
    public static func foldedLabel(_ count: Int) -> String {
        String(
            localized: "\(count) earlier steps", bundle: .module,
            comment: "Rail: steps of a live group folded above its last rows; tapping shows them"
        )
    }

    static func runningTailThoughtId(_ steps: [RailStep]) -> String? {
        guard let last = steps.last, last.kind == .thinking,
              last.phase == .running || last.phase == .pending, last.completedAt == nil
        else { return nil }
        return last.id
    }

    private struct Builder {
        var kind: RailRow.Kind
        var stepIds: [String]
        var thoughtIds: [String]
        var base: String
        var targets = RailTargetCount()
        var anyRunning = false
        var phase: RailStep.Phase
        var agentId: String?
        var runId: String?
        var retryIds: [String] = []

        init(step: RailStep, base: String, thoughtIds: [String], runId: String? = nil) {
            kind = runId != nil ? .run : (step.subAgentId == nil ? .tool : .agent)
            agentId = step.subAgentId
            self.runId = runId
            stepIds = []
            self.thoughtIds = thoughtIds
            self.base = base
            phase = step.phase
            absorb(step)
        }

        init(thoughtStepIds: [String], phase: RailStep.Phase) {
            kind = .thought
            stepIds = thoughtStepIds
            thoughtIds = []
            base = ""
            self.phase = phase
        }

        func accepts(_ step: RailStep, base: String) -> Bool {
            kind == .tool && self.base == base && RailRows.merges(phase, step.phase)
        }

        mutating func absorb(_ step: RailStep) {
            stepIds.append(step.id)
            anyRunning = anyRunning || step.phase == .running
            phase = anyRunning ? .running : (kind == .run ? .completed : step.phase)
            if kind != .agent, kind != .run { targets.add(step) }
        }

        var row: RailRow {
            RailRow(
                kind: kind,
                stepIds: stepIds,
                thoughtIds: thoughtIds,
                title: base,
                targets: targets.shown,
                moreTargets: targets.more,
                missingTargets: targets.missing,
                phase: phase,
                agentId: agentId,
                runId: runId,
                retryIds: retryIds
            )
        }
    }
}

/// The targets a chip or row names: distinct non-empty subtitles in order, the rest counted.
struct RailTargetCount {
    private var distinct: [String] = []
    private(set) var missing = 0

    init(steps: [RailStep] = []) {
        steps.forEach { add($0) }
    }

    mutating func add(_ step: RailStep) {
        let target = step.subtitle?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if target.isEmpty {
            missing += 1
        } else if !distinct.contains(target) {
            distinct.append(target)
        }
    }

    var shown: [String] { Array(distinct.prefix(RailRows.maxTargets)) }
    var more: Int { max(0, distinct.count - RailRows.maxTargets) }
}
