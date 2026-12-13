import Foundation

/// Lightweight step shape for thinking-duration math — apps map their wire
/// `TurnStepSnapshot` into this so Mac + Companion share one algorithm.
public struct CollapseStep: Sendable, Equatable {
    public enum Kind: Sendable, Equatable {
        case thinking, tool, answer
    }

    public enum Phase: Sendable, Equatable {
        case pending, running, completed, failed, cancelled
    }

    public var kind: Kind
    public var phase: Phase
    public var thinkingDurationMs: Int?
    public var startedAt: TimeInterval?
    public var completedAt: TimeInterval?

    public init(
        kind: Kind,
        phase: Phase,
        thinkingDurationMs: Int? = nil,
        startedAt: TimeInterval? = nil,
        completedAt: TimeInterval? = nil
    ) {
        self.kind = kind
        self.phase = phase
        self.thinkingDurationMs = thinkingDurationMs
        self.startedAt = startedAt
        self.completedAt = completedAt
    }
}
