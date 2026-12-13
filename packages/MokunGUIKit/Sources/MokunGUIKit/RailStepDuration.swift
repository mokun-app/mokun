import Foundation

/// How long the steps behind a rail row took: the wall time between a step's start and end
/// stamps (ms since epoch), from the moment its row appeared.
public enum RailStepDuration {
    /// A running row shows its clock from here on; a step that settles sooner never flashes one.
    public static let minRunningSeconds = 3

    /// Whole seconds the settled steps took together; nil while one still runs, when a stamp is
    /// missing, or when the total rounds below the threshold thinking uses for its own time.
    public static func settledSeconds(_ steps: [RailStep]) -> Int? {
        var totalMs = 0.0
        for step in steps {
            guard step.phase != .running, step.phase != .pending,
                  let started = step.startedAt, let completed = step.completedAt else { return nil }
            totalMs += max(0, completed - started)
        }
        guard totalMs >= Double(ThinkingDurationFormat.minDisplayedMs) else { return nil }
        return max(1, Int((totalMs / 1000).rounded()))
    }

    /// When the first step still in flight started; nil when none runs or it has no stamp.
    public static func runningSince(_ steps: [RailStep]) -> Date? {
        steps.first { $0.phase == .running || $0.phase == .pending }?
            .startedAt.map { Date(timeIntervalSince1970: $0 / 1000) }
    }
}
