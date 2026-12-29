import Foundation

/// What a delta says about one field: absent (`unchanged`), explicit `null` (`cleared`) or a value.
public enum DeltaField<Value: Codable & Sendable & Hashable>: Hashable, Sendable {
    case unchanged
    case cleared
    case value(Value)

    func applied(to held: Value?) -> Value? {
        switch self {
        case .unchanged: return held
        case .cleared: return nil
        case .value(let value): return value
        }
    }
}

/// Incremental live-rail update, the inverse of runtime `ipc/live-turn-delta.ts`. Each field decodes
/// on its own: one that does not decode leaves the held value and is named in `undecodableKeys`,
/// so a client can drop the delta or apply the rest and ask for a full state.
public struct LiveTurnDelta: Codable, Hashable, Sendable {
    public var turnId: String
    public var upsertSteps: [TurnStepSnapshot]
    public var removeStepIds: [String]?
    public var startedAt: TimeInterval?
    public var collapseSummary: DeltaField<String> = .unchanged
    public var groups: DeltaField<[TurnGroup]> = .unchanged
    public var filesChanged: DeltaField<TurnFilesChangedSummary> = .unchanged
    public var deliverableFiles: DeltaField<[TurnDeliverableFile]> = .unchanged
    public var bodiesDeferred: DeltaField<Bool> = .unchanged
    public var designStage: DeltaField<DesignStagePresentation> = .unchanged
    public private(set) var undecodableKeys: Set<String> = []

    private enum CodingKeys: String, CodingKey {
        case turnId, upsertSteps, removeStepIds, startedAt, collapseSummary, groups, filesChanged
        case deliverableFiles, bodiesDeferred, designStage
    }

    public init(
        turnId: String, upsertSteps: [TurnStepSnapshot] = [], removeStepIds: [String]? = nil,
        startedAt: TimeInterval? = nil
    ) {
        self.turnId = turnId
        self.upsertSteps = upsertSteps
        self.removeStepIds = removeStepIds
        self.startedAt = startedAt
    }

    /// Throws only without a turn to apply to.
    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        turnId = try c.decode(String.self, forKey: .turnId)
        guard !turnId.isEmpty else {
            throw DecodingError.dataCorruptedError(forKey: .turnId, in: c, debugDescription: "empty turnId")
        }
        var failed: Set<String> = []
        func read<Value: Decodable>(_ type: Value.Type, _ key: CodingKeys) -> Value? {
            do { return try c.decodeIfPresent(type, forKey: key) } catch {
                failed.insert(key.stringValue)
                return nil
            }
        }
        func field<Value>(_ key: CodingKeys) -> DeltaField<Value> {
            guard c.contains(key) else { return .unchanged }
            if (try? c.decodeNil(forKey: key)) == true { return .cleared }
            return read(Value.self, key).map(DeltaField.value) ?? .unchanged
        }
        upsertSteps = read([TurnStepSnapshot].self, .upsertSteps) ?? []
        removeStepIds = c.lenient([LossyElement<String>].self, .removeStepIds)?.compactMap(\.value)
        startedAt = read(TimeInterval.self, .startedAt)
        collapseSummary = field(.collapseSummary)
        groups = field(.groups)
        filesChanged = field(.filesChanged)
        deliverableFiles = field(.deliverableFiles)
        bodiesDeferred = field(.bodiesDeferred)
        designStage = field(.designStage)
        // A step this client does not know is no step, and nothing to resync for.
        if failed.remove(CodingKeys.designStage.stringValue) != nil { designStage = .cleared }
        undecodableKeys = failed
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        func write<Value>(_ field: DeltaField<Value>, _ key: CodingKeys) throws {
            switch field {
            case .unchanged: break
            case .cleared: try c.encodeNil(forKey: key)
            case .value(let value): try c.encode(value, forKey: key)
            }
        }
        try c.encode(turnId, forKey: .turnId)
        try c.encode(upsertSteps, forKey: .upsertSteps)
        try c.encodeIfPresent(removeStepIds, forKey: .removeStepIds)
        try c.encodeIfPresent(startedAt, forKey: .startedAt)
        try write(collapseSummary, .collapseSummary)
        try write(groups, .groups)
        try write(filesChanged, .filesChanged)
        try write(deliverableFiles, .deliverableFiles)
        try write(bodiesDeferred, .bodiesDeferred)
        try write(designStage, .designStage)
    }

    /// Steps are removed, then upserted by id. A delta for a turn that is not held starts an empty
    /// rail, so nothing of another turn's rail survives it; without a start time it takes `now` (ms).
    public func applied(
        to current: LiveTurnPresentation?, now: TimeInterval = Date().timeIntervalSince1970 * 1000
    ) -> LiveTurnPresentation {
        var next = current.flatMap { $0.turnId == turnId ? $0 : nil }
            ?? LiveTurnPresentation(turnId: turnId, steps: [], startedAt: now)
        next.steps = mergedSteps(next.steps)
        if let startedAt { next.startedAt = startedAt }
        next.collapseSummary = collapseSummary.applied(to: next.collapseSummary)
        next.groups = groups.applied(to: next.groups)
        next.filesChanged = filesChanged.applied(to: next.filesChanged)
        next.deliverableFiles = deliverableFiles.applied(to: next.deliverableFiles)
        next.bodiesDeferred = bodiesDeferred.applied(to: next.bodiesDeferred)
        next.designStage = designStage.applied(to: next.designStage)
        return next
    }

    private func mergedSteps(_ held: [TurnStepSnapshot]) -> [TurnStepSnapshot] {
        var steps = held
        if let removeStepIds, !removeStepIds.isEmpty {
            let remove = Set(removeStepIds)
            steps.removeAll { remove.contains($0.id) }
        }
        for step in upsertSteps {
            if let index = steps.firstIndex(where: { $0.id == step.id }) {
                steps[index] = step
            } else {
                steps.append(step)
            }
        }
        return steps
    }
}
