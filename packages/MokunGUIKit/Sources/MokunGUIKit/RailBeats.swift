import Foundation

/// One tool-rail call of a beat, or several folded into one. Mirrors `contracts/rail-beats.json`.
public struct RailChip: Sendable, Equatable, Identifiable {
    public enum Kind: Sendable, Equatable {
        case tool, explore, agent, run
    }

    public var kind: Kind
    /// Every step the chip stands for, in order.
    public var stepIds: [String]
    /// Base title of a tool chip (without a count); nil for explore, agent and run chips.
    public var title: String?
    /// Non-empty subtitles in order, de-duplicated, at most `RailBeats.maxTargets`.
    public var targets: [String]
    /// Distinct subtitles beyond `targets`.
    public var moreTargets: Int
    /// Steps without a subtitle.
    public var missingTargets: Int
    public var phase: RailStep.Phase
    /// The sub-agent an `agent` chip stands for; nil for every other kind.
    public var agentId: String?
    /// The `TurnGroup.Run` a `run` chip stands for; nil for every other kind.
    public var runId: String?
    /// Failed steps a later step retried with success: no chips of their own, drawn as a quiet retry.
    public var retryIds: [String] = []

    public var count: Int { stepIds.count }
    /// Stable while later steps merge in.
    public var id: String { stepIds[0] }

    /// "a, b, c and 1 more" in the reader's language, never a bare "+1" beside a diff count; nil when no
    /// step carried a target.
    public var targetsDetail: String? {
        guard !targets.isEmpty else { return nil }
        let list = targets.joined(separator: ", ")
        guard moreTargets > 0 else { return list }
        return String(
            localized: "\(list) and \(moreTargets) more", bundle: .module,
            comment: "Rail chip: the targets it names and how many other distinct ones it stands for"
        )
    }
}

/// A thought and the calls it led to.
public struct RailBeat: Sendable, Equatable, Identifiable {
    /// The thinking steps of the beat, in order; empty for the calls that came before any thought.
    public var thoughtIds: [String]
    public var chips: [RailChip]

    /// Stable while later steps join.
    public var id: String { thoughtIds.first ?? chips.first?.id ?? "" }
}

public struct RailBeatProjection: Sendable, Equatable {
    public var beats: [RailBeat]
    /// The running thought at the end of a live group; it is in the last beat.
    public var liveThoughtId: String?
    /// Index of the first open beat; earlier beats fold into "N earlier steps".
    public var visibleFrom: Int
    /// Tool steps in the chips of the beats before `visibleFrom`.
    public var foldedSteps: Int
}

public enum RailBeats {
    /// Beats a live group keeps open.
    /// @provenance contract
    public static let liveWindow = 4
    /// Targets a chip names before "+N".
    /// @provenance contract
    public static let maxTargets = 3
    /// Icons whose calls fold into one explore chip.
    /// @provenance contract
    public static let exploreIcons: Set<RailStep.Icon> = [.read, .search]

    /// The title of an explore chip.
    public static var exploredTitle: String {
        String(localized: "Explored", bundle: .module, comment: "Rail chip: several reads and searches of one thought folded into one")
    }

    /// The one place steps become beats: each thought starts a beat and the calls after it become its
    /// chips (same-title calls merge, reads and searches fold into one explore chip), a live group opens
    /// its last beats. `recoveredStepIds` and `runs` are the runtime group's (`TurnGroup`).
    public static func project(
        steps: [RailStep], live: Bool, recoveredStepIds: [String] = [], runs: [TurnGroup.Run] = []
    ) -> RailBeatProjection {
        let liveThoughtId = live ? runningTailThoughtId(steps) : nil
        var builder = Builder(
            recovered: Set(recoveredStepIds),
            runOfStep: runIndex(runs, present: Set(steps.map(\.id)))
        )
        for step in steps { builder.add(step) }
        let beats = builder.finish()

        guard live, beats.count > liveWindow else {
            return RailBeatProjection(beats: beats, liveThoughtId: liveThoughtId, visibleFrom: 0, foldedSteps: 0)
        }
        let from = beats.count - liveWindow
        let folded = beats[..<from].reduce(0) { $0 + $1.chips.reduce(0) { $0 + $1.count } }
        return RailBeatProjection(beats: beats, liveThoughtId: liveThoughtId, visibleFrom: from, foldedSteps: folded)
    }

    /// Whether `later` is the call that made the failed step good: the runtime's own test, the same tool
    /// on the same file. A step without a tool name, or either without a target path, matches.
    static func retries(_ failed: RailStep, with later: RailStep) -> Bool {
        guard let name = failed.toolName, let laterName = later.toolName else { return true }
        let lookups = exploreIcons.contains(failed.icon) && exploreIcons.contains(later.icon)
        guard name == laterName || lookups else { return false }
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
    /// one call are one failed chip and a success is never hidden among them.
    static func merges(_ open: RailStep.Phase, _ next: RailStep.Phase) -> Bool {
        open != .cancelled && next != .cancelled && (open == .failed) == (next == .failed)
    }

    /// "N earlier steps" for the beats a live group keeps folded — not "+N more", which the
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

    private struct ChipBuilder {
        var kind: RailChip.Kind
        var steps: [RailStep]
        var agentId: String?
        var runId: String?
        var retryIds: [String] = []

        init(step: RailStep, runId: String? = nil) {
            kind = runId != nil ? .run : (step.subAgentId == nil ? .tool : .agent)
            agentId = step.subAgentId
            self.runId = runId
            steps = [step]
        }

        var base: String { TurnStepCoalesce.toolTitleBase(steps[0].title) }

        func accepts(_ step: RailStep) -> Bool {
            guard kind == .tool, let last = steps.last else { return false }
            return base == TurnStepCoalesce.toolTitleBase(step.title) && RailBeats.merges(last.phase, step.phase)
        }

        /// Reads and searches that all succeeded or are still running: the calls an explore chip may take in.
        var explorable: Bool {
            kind == .tool && steps.allSatisfy {
                RailBeats.exploreIcons.contains($0.icon) && $0.phase != .failed && $0.phase != .cancelled
            }
        }

        var phase: RailStep.Phase {
            if kind == .run { return steps.contains { $0.phase == .running } ? .running : .completed }
            let inFlight = steps.contains { $0.phase == .running || $0.phase == .pending }
            return inFlight ? .running : (steps.last?.phase ?? .completed)
        }

        var chip: RailChip {
            let counted = kind == .tool || kind == .explore ? RailTargetCount(steps: steps) : RailTargetCount()
            return RailChip(
                kind: kind, stepIds: steps.map(\.id), title: kind == .tool ? base : nil,
                targets: counted.shown, moreTargets: counted.more, missingTargets: counted.missing,
                phase: phase, agentId: agentId, runId: runId, retryIds: retryIds
            )
        }
    }

    private struct BeatBuilder {
        var thoughtIds: [String]
        var chips: [ChipBuilder] = []
    }

    /// A failed step waiting for the later call that retries it, and where it stood.
    private struct Pending {
        var step: RailStep
        var beat: Int
        var chipCount: Int
    }

    private struct Builder {
        let recovered: Set<String>
        let runOfStep: [String: String]
        var beats: [BeatBuilder] = []
        var pending: [Pending] = []
        var afterThought = false

        mutating func add(_ step: RailStep) {
            switch step.kind {
            case .answer:
                return
            case .thinking:
                if afterThought, !beats.isEmpty {
                    beats[beats.count - 1].thoughtIds.append(step.id)
                } else {
                    beats.append(BeatBuilder(thoughtIds: [step.id]))
                }
                afterThought = true
            case .tool:
                afterThought = false
                if beats.isEmpty { beats.append(BeatBuilder(thoughtIds: [])) }
                addTool(step)
            }
        }

        private mutating func addTool(_ step: RailStep) {
            if let runId = runOfStep[step.id] {
                foldOrStart(step, where: { $0.runId == runId }, runId: runId)
            } else if recovered.contains(step.id), step.phase == .failed, step.subAgentId == nil {
                pending.append(Pending(step: step, beat: beats.count - 1, chipCount: beats[beats.count - 1].chips.count))
                return
            } else if let agent = step.subAgentId {
                foldOrStart(step, where: { $0.agentId == agent })
            } else if let last = beats[beats.count - 1].chips.last, last.accepts(step) {
                beats[beats.count - 1].chips[beats[beats.count - 1].chips.count - 1].steps.append(step)
            } else {
                beats[beats.count - 1].chips.append(ChipBuilder(step: step))
            }
            attachRetries(to: step)
        }

        /// The step joins the chip that already stands for its agent or run, in whatever beat that is.
        private mutating func foldOrStart(_ step: RailStep, where matches: (ChipBuilder) -> Bool, runId: String? = nil) {
            for (b, beat) in beats.enumerated() {
                if let c = beat.chips.firstIndex(where: matches) {
                    beats[b].chips[c].steps.append(step)
                    return
                }
            }
            beats[beats.count - 1].chips.append(ChipBuilder(step: step, runId: runId))
        }

        private mutating func attachRetries(to step: RailStep) {
            let carried = pending.filter { RailBeats.retries($0.step, with: step) }
            guard !carried.isEmpty else { return }
            for (b, beat) in beats.enumerated() {
                guard let c = beat.chips.firstIndex(where: { $0.steps.contains { $0.id == step.id } }) else { continue }
                beats[b].chips[c].retryIds += carried.map(\.step.id)
                break
            }
            pending.removeAll { entry in carried.contains { $0.step.id == entry.step.id } }
        }

        /// Failures nothing retried stay chips of their own where they happened; then explore chips fold.
        mutating func finish() -> [RailBeat] {
            for entry in pending.reversed() {
                let at = min(entry.chipCount, beats[entry.beat].chips.count)
                beats[entry.beat].chips.insert(ChipBuilder(step: entry.step), at: at)
            }
            return beats.map { RailBeat(thoughtIds: $0.thoughtIds, chips: Self.foldExplore($0.chips).map(\.chip)) }
        }

        private static func foldExplore(_ chips: [ChipBuilder]) -> [ChipBuilder] {
            var out: [ChipBuilder] = []
            var run: [ChipBuilder] = []
            func flush() {
                if run.count > 1 {
                    var merged = ChipBuilder(step: run[0].steps[0])
                    merged.kind = .explore
                    merged.steps = run.flatMap(\.steps)
                    merged.retryIds = run.flatMap(\.retryIds)
                    out.append(merged)
                } else {
                    out += run
                }
                run = []
            }
            for chip in chips {
                if chip.explorable {
                    run.append(chip)
                } else {
                    flush()
                    out.append(chip)
                }
            }
            flush()
            return out
        }
    }
}

/// The targets a chip names: distinct non-empty subtitles in order, the rest counted.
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

    var shown: [String] { Array(distinct.prefix(RailBeats.maxTargets)) }
    var more: Int { max(0, distinct.count - RailBeats.maxTargets) }
}
