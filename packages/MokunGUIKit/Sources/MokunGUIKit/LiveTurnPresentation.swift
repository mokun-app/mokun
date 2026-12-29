import Foundation

/// Which of the three steps of making a design a live turn is in (runtime `DesignStagePresentation`).
public struct DesignStagePresentation: Codable, Hashable, Sendable {
    public enum Stage: String, Codable, CaseIterable, Sendable {
        case prepare, write, check
    }

    public var stage: Stage
    /// A page of this design existed before the turn.
    public var change: Bool

    public init(stage: Stage, change: Bool) {
        self.stage = stage
        self.change = change
    }
}

/// The rail of one turn (runtime `LiveTurnPresentation`): the in-flight turn of the broadcast and
/// `message.turnPresentation` of a finished one. `collapsePhrases` is not modelled: the header draws
/// the runtime's `collapseSummary`.
public struct LiveTurnPresentation: Codable, Hashable, Sendable {
    public var turnId: String
    public var steps: [TurnStepSnapshot]
    public var startedAt: TimeInterval
    public var collapseSummary: String?
    /// The runtime's step groups (`build-turn-groups.ts`): membership, fold and header text.
    public var groups: [TurnGroup]?
    public var filesChanged: TurnFilesChangedSummary?
    /// Created-file cards the finished turn shows under its answer.
    public var deliverableFiles: [TurnDeliverableFile]?
    /// Wire-only: runtime truncated step bodies for open. Expand must call `fetchTurnDetails`.
    public var bodiesDeferred: Bool?
    /// Live only; a step this client does not know reads as none.
    public var designStage: DesignStagePresentation?

    public init(
        turnId: String, steps: [TurnStepSnapshot], startedAt: TimeInterval, collapseSummary: String? = nil,
        groups: [TurnGroup]? = nil, filesChanged: TurnFilesChangedSummary? = nil,
        deliverableFiles: [TurnDeliverableFile]? = nil, bodiesDeferred: Bool? = nil,
        designStage: DesignStagePresentation? = nil
    ) {
        self.turnId = turnId
        self.steps = steps
        self.startedAt = startedAt
        self.collapseSummary = collapseSummary
        self.groups = groups
        self.filesChanged = filesChanged
        self.deliverableFiles = deliverableFiles
        self.bodiesDeferred = bodiesDeferred
        self.designStage = designStage
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        turnId = try c.decode(String.self, forKey: .turnId)
        steps = try c.decode([TurnStepSnapshot].self, forKey: .steps)
        startedAt = try c.decode(TimeInterval.self, forKey: .startedAt)
        collapseSummary = try c.decodeIfPresent(String.self, forKey: .collapseSummary)
        groups = try c.decodeIfPresent([TurnGroup].self, forKey: .groups)
        filesChanged = try c.decodeIfPresent(TurnFilesChangedSummary.self, forKey: .filesChanged)
        deliverableFiles = c.lenient([TurnDeliverableFile].self, .deliverableFiles)
        bodiesDeferred = try c.decodeIfPresent(Bool.self, forKey: .bodiesDeferred)
        designStage = c.lenient(DesignStagePresentation.self, .designStage)
    }
}
