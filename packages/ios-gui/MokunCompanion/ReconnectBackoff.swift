import Foundation

/// The pause before the next reconnect attempt: doubling from two seconds up to a ceiling, spread by
/// jitter so phones that lost the same Mac together do not knock on it in step.
enum ReconnectBackoff {
    /// Longest pause between two attempts.
    /// @provenance design
    static let ceiling: TimeInterval = 20
    /// The jitter's reach: a pause varies by this fraction up or down.
    /// @provenance design
    static let jitterFraction = 0.2

    /// `attempt` counts failures so far (1 = first retry). `unit` is a uniform random number in 0...1.
    static func delay(attempt: Int, unit: Double = .random(in: 0...1)) -> TimeInterval {
        let steps = Double(min(max(attempt, 1), 8))
        let base = min(ceiling, pow(2, steps))
        return base * (1 + jitterFraction * (2 * min(max(unit, 0), 1) - 1))
    }
}
