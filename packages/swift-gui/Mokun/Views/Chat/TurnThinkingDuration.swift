import Foundation
import MokunGUIKit

/// Thinking duration — the single owner of "how long did this think?" in the GUI.
///
/// Mirrors `runtime/src/agent/presentation/thinking-duration.ts`. A turn
/// interleaves several thoughts (thought → tool → thought → …); deriving a
/// duration per call site with different scopes would flip the rail between
/// the completed sum and a new in-flight thought's own elapsed time.
///
/// The rule: a thinking duration is ALWAYS the total across every thought in
/// scope, in-flight ones included, and it never decreases while a turn runs.
/// Exactly ONE row per group prints it — never a header chip and a step row
/// both. While anything is in flight the label stays present-tense
/// (`Thinking…` / `Thinking for Ns`) so the rail never flickers Thought↔Thinking
/// as the second counter climbs. Extend this file rather than re-deriving.
enum TurnThinkingDuration {
    /// Durations below this read as noise — callers suppress the chip entirely.
    static let minDisplayedMs = ThinkingDurationFormat.minDisplayedMs

    /// Elapsed time of a single thought. In-flight thoughts count up from
    /// `startedAt`; a stamped duration on a running step is stale by
    /// construction and would make the total tick backwards on completion.
    /// `completedAt` wins over phase so a wrongly reopened step stays past-tense.
    static func stepMs(_ step: TurnStepSnapshot, now: Date = Date()) -> Int {
        ThinkingDurationFormat.stepMs(step.asCollapseStep, now: now)
    }

    /// Total thinking time across a step list — in-flight thoughts included.
    static func totalMs(_ steps: [TurnStepSnapshot], now: Date = Date()) -> Int {
        ThinkingDurationFormat.totalMs(steps.map(\.asCollapseStep), now: now)
    }

    /// True when any thought in scope is still in flight — drives the 1s ticker.
    /// A step that already carries `completedAt` stays past-tense even if phase
    /// were wrongly reopened (mirrors runtime `hasRunningThinking`).
    static func hasRunning(_ steps: [TurnStepSnapshot]) -> Bool {
        steps.contains(where: \.isInFlightThinking)
    }

    /// True when the scope contains any thinking at all (running or finished).
    static func hasAny(_ steps: [TurnStepSnapshot]) -> Bool {
        steps.contains { $0.kind == .thinking }
    }

    /// The one label a group may show. `nil` when there is nothing worth printing.
    static func label(for steps: [TurnStepSnapshot], now: Date = Date()) -> String? {
        guard hasAny(steps) else { return nil }
        let ms = totalMs(steps, now: now)
        if hasRunning(steps) {
            if ms >= minDisplayedMs { return formatThinkingDuration(ms) }
            return String(localized: "Thinking…")
        }
        if ms >= minDisplayedMs { return formatThoughtDuration(ms) }
        return String(localized: "Thought briefly")
    }
}

func formatThoughtDuration(_ ms: Int) -> String {
    ThinkingDurationFormat.formatThought(ms)
}

func formatThinkingDuration(_ ms: Int) -> String {
    ThinkingDurationFormat.formatThinking(ms)
}
