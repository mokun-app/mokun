import MokunGUIKit
import Foundation

/// Which run a detail page shows: a start notice is addressed by its agent and the call that spawned it
/// (a resume of the same agent has its own call).
struct SubAgentRunKey: Hashable {
    let agentId: String
    let spawnToolCallId: String?

    init(_ run: SubAgentRunPresentation) {
        agentId = run.agentId
        spawnToolCallId = run.spawnToolCallId
    }
}

/// What the Sub-Agents slot derives from a run record: the live lookup, the status line and the durations.
enum SubAgentRunFacts {
    /// The newest record of the run, so a running agent keeps updating the open page; nil once it left the chat.
    static func resolve(_ key: SubAgentRunKey, in runs: [SubAgentRunPresentation]) -> SubAgentRunPresentation? {
        runs.last { SubAgentRunKey($0) == key }
    }

    /// The run's wall time: start to end, or to `now` while it works. nil without a start.
    static func elapsed(_ run: SubAgentRunPresentation, now: Date = Date()) -> TimeInterval? {
        guard let startedAt = run.startedAt else { return nil }
        let end = run.endedAt ?? (run.isRunning ? now.timeIntervalSince1970 * 1000 : nil)
        guard let end else { return nil }
        return max(0, (end - startedAt) / 1000)
    }

    /// The start of a running run, for a ticking system timer.
    static func runningSince(_ run: SubAgentRunPresentation) -> Date? {
        guard run.isRunning, let startedAt = run.startedAt else { return nil }
        return Date(timeIntervalSince1970: startedAt / 1000)
    }

    /// A settled run's duration in the system's abbreviated unit style; nil when the record has no times.
    static func durationText(_ run: SubAgentRunPresentation) -> String? {
        guard !run.isRunning, let seconds = elapsed(run) else { return nil }
        return Duration.seconds(seconds.rounded()).formatted(
            .units(allowed: [.hours, .minutes, .seconds], width: .abbreviated, maximumUnitCount: 2)
        )
    }

    /// What the agent does right now, trimmed; nil when it says nothing.
    static func activity(_ run: SubAgentRunPresentation) -> String? {
        let text = run.activity?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return text.isEmpty ? nil : text
    }

    static func trimmed(_ text: String?) -> String? {
        let value = text?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return value.isEmpty ? nil : value
    }

    /// The quiet turns / tokens / cost parts of a finished or running run, in that order.
    static func usageParts(_ run: SubAgentRunPresentation) -> [String] {
        var parts: [String] = []
        if let turns = run.turns, turns > 0 { parts.append(String(localized: "Turns") + " " + turns.formatted()) }
        if let tokens = run.usage?.totalTokens, tokens > 0 { parts.append(String(localized: "\(tokens) tokens")) }
        if let cost = run.usage?.costUsd, cost > 0 { parts.append(cost.formatted(.currency(code: "USD"))) }
        return parts
    }
}
