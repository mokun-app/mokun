import Foundation

/// Thinking duration formatting — mirrors `runtime/.../thinking-duration.ts`.
public enum ThinkingDurationFormat {
    public static let minDisplayedMs = 500

    public static func stepMs(_ step: CollapseStep, now: Date = Date()) -> Int {
        guard step.kind == .thinking else { return 0 }
        if (step.phase == .running || step.phase == .pending), step.completedAt == nil {
            guard let started = step.startedAt else { return 0 }
            return max(0, Int(now.timeIntervalSince1970 * 1000 - started))
        }
        if let stamped = step.thinkingDurationMs { return max(0, stamped) }
        if let started = step.startedAt, let completed = step.completedAt {
            return max(0, Int(completed - started))
        }
        return 0
    }

    public static func totalMs(_ steps: [CollapseStep], now: Date = Date()) -> Int {
        steps.reduce(0) { $0 + stepMs($1, now: now) }
    }

    public static func formatThought(_ ms: Int) -> String {
        let seconds = max(1, Int((Double(ms) / 1000.0).rounded()))
        if seconds < 60 { return String(localized: "Thought for \(seconds)s", bundle: .module) }
        return String(localized: "Thought for \(seconds / 60)m \(seconds % 60)s", bundle: .module)
    }

    public static func formatThinking(_ ms: Int) -> String {
        let seconds = max(1, Int((Double(ms) / 1000.0).rounded()))
        if seconds < 60 { return String(localized: "Thinking for \(seconds)s", bundle: .module) }
        return String(localized: "Thinking for \(seconds / 60)m \(seconds % 60)s", bundle: .module)
    }
}
