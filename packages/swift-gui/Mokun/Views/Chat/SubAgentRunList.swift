// Chat/SubAgentRunList.swift
// Pure projections for the surfaces that list sub-agents (inspector Agents tab,
// chat Overview, pet cups): the runs of a transcript, grouped, plus the report.

import Foundation

extension SubAgentInfo {
    var isRunning: Bool { status == "running" || status == "pending" }
}

extension SubAgentRunStatus {
    /// Shown after a finished run's title; nil while it runs or when it simply completed.
    var outcomeLabel: String? {
        switch self {
        case .failed: return String(localized: "Failed")
        case .interrupted: return String(localized: "Stopped")
        case .running, .completed: return nil
        }
    }

    /// One word for the detail header: "Running" · "Done" · "Failed" · "Stopped".
    var summaryLabel: String {
        switch self {
        case .running: return String(localized: "Running")
        case .completed: return String(localized: "Done")
        case .failed: return String(localized: "Failed")
        case .interrupted: return String(localized: "Stopped")
        }
    }
}

struct SubAgentListEntry: Identifiable {
    let run: SubAgentRun
    let display: SubAgentRunDisplay
    var id: String { run.startMessage.id }
}

struct SubAgentListing {
    var running: [SubAgentListEntry] = []
    var done: [SubAgentListEntry] = []

    var isEmpty: Bool { running.isEmpty && done.isEmpty }
    var all: [SubAgentListEntry] { running + done }
}

/// Every run that has a runtime record, oldest running first and newest done first.
func subAgentListing(in messages: [StoreMessage]) -> SubAgentListing {
    var listing = SubAgentListing()
    for message in messages where message.isSystem && message.subAgentRun != nil {
        guard let name = subAgentRunStartName(message) else { continue }
        let run = SubAgentRun(name: name, startMessage: message, content: [], endMessage: nil)
        let entry = SubAgentListEntry(run: run, display: subAgentRunDisplay(run, roster: nil))
        if entry.display.status == .running {
            listing.running.append(entry)
        } else {
            listing.done.append(entry)
        }
    }
    listing.running.sort { $0.display.startedAtMs < $1.display.startedAtMs }
    listing.done.sort { ($0.display.endedAtMs ?? $0.display.startedAtMs) > ($1.display.endedAtMs ?? $1.display.startedAtMs) }
    return listing
}

/// The report the run handed the main agent (runtime `SubAgentRunPresentation.report`).
func subAgentReport(for run: SubAgentRun) -> String? {
    run.startMessage.subAgentRun?.report?.nilIfEmpty
}

/// Start notice of the run a roster entry stands for: the record with its id, else the newest one of its name.
func subAgentStartMessageId(of agent: SubAgentInfo, in messages: [StoreMessage]) -> String? {
    let starts = messages.filter { $0.isSystem && $0.subAgentRun != nil }
    return (starts.last { $0.subAgentRun?.agentId == agent.id }
        ?? starts.last { $0.subAgentRun?.name.caseInsensitiveCompare(agent.name) == .orderedSame })?.id
}

/// Tooltip of a cup: "Name · current activity · N steps".
func subAgentCupSummary(name: String, activity: String?, stepCount: Int) -> String {
    [name, activity, subAgentStepCountLabel(stepCount)]
        .compactMap { $0 }
        .joined(separator: " · ")
}
