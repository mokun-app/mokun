import Foundation

/// A run of non-answer steps between answer steps, as the runtime forms it
/// (`runtime/src/agent/presentation/build-turn-groups.ts`). Text arrives in the
/// connection's language; a client lays steps out by `stepIds`, folds at `collapses`
/// and prints the header — it never counts or classifies steps itself.
public struct TurnGroup: Codable, Hashable, Sendable, Identifiable {
    public struct Chip: Codable, Hashable, Sendable {
        /// Only the catalog key is read: a client branches on it, never on the words.
        public struct Phrase: Codable, Hashable, Sendable {
            public let key: String

            public init(key: String) {
                self.key = key
            }
        }

        public let phrase: Phrase
        public let text: String
        public let failed: Bool?

        public init(key: String, text: String, failed: Bool = false) {
            self.phrase = Phrase(key: key)
            self.text = text
            self.failed = failed ? true : nil
        }

        public var isFailed: Bool { failed == true }

        /// The thought-in-flight chip carries no seconds; the client draws its clock.
        public var isRunningThought: Bool { phrase.key == "collapse.thinking" }
    }

    public struct HeaderPart: Hashable, Sendable {
        public let text: String
        /// Failed-count chips draw in the danger tone.
        public let isFailed: Bool

        public init(text: String, isFailed: Bool = false) {
            self.text = text
            self.isFailed = isFailed
        }
    }

    /// A plan item (`update_todo_list`) the group ran under; its content is the group's headline.
    public struct Todo: Codable, Hashable, Sendable {
        public let id: String
        public let content: String

        public init(id: String, content: String) {
            self.id = id
            self.content = content
        }
    }

    /// An edit → check loop on one file that folds into one rail row (`runtime/.../build-turn-runs.ts`).
    public struct Run: Codable, Hashable, Sendable, Identifiable {
        /// One round: the steps up to and including the checks that close it.
        public struct Round: Codable, Hashable, Sendable {
            public let stepIds: [String]
            public let edits: Int
            /// Reads and searches between the edits.
            public let lookups: Int
            public let checks: Int
            /// Failed steps of the round a later step retried with success.
            public let retries: Int
            /// Finished thoughts that led into the round's steps.
            public let thoughts: Int
            /// The round ends with a successful check; false for a trailing round nobody checked yet.
            public let checked: Bool
            public let checkMs: Int?

            public init(
                stepIds: [String], edits: Int = 0, lookups: Int = 0, checks: Int = 0, retries: Int = 0,
                thoughts: Int = 0, checked: Bool = false, checkMs: Int? = nil
            ) {
                self.stepIds = stepIds
                self.edits = edits
                self.lookups = lookups
                self.checks = checks
                self.retries = retries
                self.thoughts = thoughts
                self.checked = checked
                self.checkMs = checkMs
            }
        }

        public let id: String
        /// Every tool step of the run in rail order.
        public let stepIds: [String]
        public let targetPath: String
        /// The file as every row of the turn names it.
        public let targetLabel: String
        /// What the run did: the title of its last edit.
        public let title: String
        public let rounds: [Round]

        public init(
            id: String, stepIds: [String], targetPath: String = "", targetLabel: String = "",
            title: String = "", rounds: [Round] = []
        ) {
            self.id = id
            self.stepIds = stepIds
            self.targetPath = targetPath
            self.targetLabel = targetLabel
            self.title = title
            self.rounds = rounds
        }

        public var edits: Int { rounds.reduce(0) { $0 + $1.edits } }
    }

    public let id: String
    public let stepIds: [String]
    /// Two or more tool steps. Every group draws one header line; this only says whether it counts tools.
    public let collapses: Bool
    /// The model's own description of the step now running, else of the group's only step.
    public let headlineText: String?
    public let chips: [Chip]
    public let runs: [Run]?
    /// Failed tool steps a later step of the group retried with success.
    public let recoveredStepIds: [String]?
    public let todo: Todo?
    /// The run was stopped in the group's last step: its work is not done.
    public let stopped: Bool?

    public init(
        id: String,
        stepIds: [String],
        collapses: Bool,
        headlineText: String? = nil,
        chips: [Chip] = [],
        runs: [Run]? = nil,
        recoveredStepIds: [String]? = nil,
        todo: Todo? = nil,
        stopped: Bool? = nil
    ) {
        self.runs = runs
        self.recoveredStepIds = recoveredStepIds
        self.todo = todo
        self.stopped = stopped
        self.id = id
        self.stepIds = stepIds
        self.collapses = collapses
        self.headlineText = headlineText
        self.chips = chips
    }
}

/// What a folding group's header prints (`contracts/rail-header.json`): the title, the trailing
/// text beside the diff and the chips line that heads an expanded group.
public struct RailHeader: Hashable, Sendable {
    public let title: [TurnGroup.HeaderPart]
    /// A thought in flight: its clock, drawn right after the title.
    public let clock: String?
    public let trailing: String?
    public let chipsLine: [TurnGroup.HeaderPart]
    /// Whether the header draws the summed diff of its steps beside `trailing`.
    public let showsDiff: Bool

    /// Open with every row visible, each row shows its own diff; the header's sum would say it twice.
    public static func showsDiff(expanded: Bool, hasFoldedRows: Bool) -> Bool { !expanded || hasFoldedRows }

    public init(
        title: [TurnGroup.HeaderPart], clock: String? = nil, trailing: String?, chipsLine: [TurnGroup.HeaderPart],
        showsDiff: Bool = true
    ) {
        self.title = title
        self.clock = clock
        self.trailing = trailing
        self.chipsLine = chipsLine
        self.showsDiff = showsDiff
    }
}

extension TurnGroup {
    private static let timeKeys: Set<String> = [
        "collapse.worked", "collapse.thought_for", "collapse.thought_for_minutes", "collapse.thought_briefly"
    ]

    /// A thought's own duration: once its row is visible, the row says it and the header does not.
    private static let thoughtTimeKeys: Set<String> = [
        "collapse.thought_for", "collapse.thought_for_minutes", "collapse.thought_briefly"
    ]

    /// The runtime gave the header words of its own (a headline or an activity chip); without them the
    /// client names the group by its single call or its thinking, and the time chip alone is no title.
    public var namesItsWork: Bool {
        if !(headlineText?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true) { return true }
        return chips.contains { !Self.timeKeys.contains($0.phrase.key) && !$0.isRunningThought }
    }

    /// The headline is always the title; a thought in flight puts its clock right after it instead of
    /// replacing it, and the time chip trails only while none runs. The chips line only summarizes rows
    /// hidden behind the fold row.
    public func header(runningThoughtLabel: String?, expanded: Bool, hasFoldedRows: Bool) -> RailHeader {
        let timeChip = chips.first { Self.timeKeys.contains($0.phrase.key) }
        let thoughtRowsShown = expanded && !hasFoldedRows
        let timeText = timeChip.flatMap { thoughtRowsShown && Self.thoughtTimeKeys.contains($0.phrase.key) ? nil : $0.text }
        let activity = chips
            .filter { !Self.timeKeys.contains($0.phrase.key) && !$0.isRunningThought }
            .map { HeaderPart(text: $0.text, isFailed: $0.isFailed) }
        let clock = runningThoughtLabel
        let trailing = clock == nil ? timeText : nil
        let headline = headlineText?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let showsDiff = RailHeader.showsDiff(expanded: expanded, hasFoldedRows: hasFoldedRows)
        if !headline.isEmpty {
            return RailHeader(
                title: [HeaderPart(text: headline)] + activity.filter(\.isFailed),
                clock: clock,
                trailing: trailing,
                chipsLine: expanded && hasFoldedRows ? activity : [],
                showsDiff: showsDiff
            )
        }
        if !activity.isEmpty {
            return RailHeader(title: activity, clock: clock, trailing: trailing, chipsLine: [], showsDiff: showsDiff)
        }
        return RailHeader(
            title: (clock ?? timeText).map { [HeaderPart(text: $0)] } ?? [], trailing: nil, chipsLine: [],
            showsDiff: showsDiff
        )
    }
}

/// One run of a laid-out rail: the steps a group holds (in rail order), whether it folds, and the
/// runtime group behind it — absent for steps the runtime formed no group for (a rail rebuilt from
/// a transcript), which stay plain rows.
public struct TurnRailGroup<Step> {
    public let id: String
    public let steps: [Step]
    public let collapses: Bool
    public let group: TurnGroup?
}

public enum TurnRailSegment<Step>: Identifiable {
    case group(TurnRailGroup<Step>)
    case answer(id: String, step: Step)

    public var id: String {
        switch self {
        case .group(let group): return group.id
        case .answer(let id, _): return id
        }
    }
}

public enum TurnRailLayout {
    /// Lays the turn's steps out along the runtime's groups: a group sits where its first step
    /// does, answers stay between groups, and a run of steps no group names becomes one plain
    /// group anchored like the runtime's (`group_<first step id>`).
    public static func segments<Step>(
        steps: [Step],
        groups: [TurnGroup],
        id stepId: (Step) -> String,
        isAnswer: (Step) -> Bool
    ) -> [TurnRailSegment<Step>] {
        var groupOfStep: [String: TurnGroup] = [:]
        for group in groups {
            for id in group.stepIds { groupOfStep[id] = group }
        }
        let stepById = Dictionary(steps.map { (stepId($0), $0) }, uniquingKeysWith: { _, last in last })

        var segments: [TurnRailSegment<Step>] = []
        var placed = Set<String>()
        var unowned: [Step] = []

        func flushUnowned() {
            guard let first = unowned.first else { return }
            segments.append(.group(TurnRailGroup(
                id: "group_\(stepId(first))", steps: unowned, collapses: false, group: nil
            )))
            unowned = []
        }

        for step in steps {
            if isAnswer(step) {
                flushUnowned()
                segments.append(.answer(id: stepId(step), step: step))
            } else if let group = groupOfStep[stepId(step)] {
                flushUnowned()
                guard placed.insert(group.id).inserted else { continue }
                let members = group.stepIds.compactMap { stepById[$0] }.filter { !isAnswer($0) }
                segments.append(.group(TurnRailGroup(
                    id: group.id, steps: members, collapses: group.collapses, group: group
                )))
            } else {
                unowned.append(step)
            }
        }
        flushUnowned()
        return segments
    }
}
