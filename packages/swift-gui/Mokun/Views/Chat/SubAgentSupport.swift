// Chat/SubAgentSupport.swift
// Pure helpers for sub-agent lifecycle notices and display chrome.

import MokunGUIKit
import SwiftUI

/// Agent name when `message` opens a sub-agent run (runtime record `StoreMessage.subAgentRun`).
func subAgentRunStartName(_ message: StoreMessage) -> String? {
    message.isSystem ? message.subAgentRun?.name : nil
}

func subAgentStatusLabel(_ status: String) -> String {
    switch status {
    case "running": return String(localized: "Running")
    case "completed": return String(localized: "Completed")
    case "error": return String(localized: "Failed")
    case "pending": return String(localized: "Queued")
    default: return status.capitalized
    }
}

func subAgentGoalPreview(_ text: String, limit: Int = 96) -> String {
    let cleaned = text
        .replacingOccurrences(of: "\n", with: " ")
        .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
        .trimmingCharacters(in: .whitespacesAndNewlines)
    guard !cleaned.isEmpty else { return "" }
    if cleaned.count <= limit { return cleaned }
    return String(cleaned.prefix(limit)).trimmingCharacters(in: .whitespacesAndNewlines) + "…"
}

/// Runtime roster types: `explore` = read-only investigator, `general` =
/// full-tool worker. Unknown / future types fall back to a neutral glyph.
func subAgentTypeIconName(_ type: String) -> String {
    switch type.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
    case "explore": return "magnifyingglass"
    case "general": return "hammer"
    default: return "person.crop.circle"
    }
}

/// Short display label for a roster type; nil when the runtime sent none.
func subAgentTypeLabel(_ type: String) -> String? {
    let trimmed = type.trimmingCharacters(in: .whitespacesAndNewlines)
    switch trimmed.lowercased() {
    case "": return nil
    case "explore": return String(localized: "Explore")
    case "general": return String(localized: "General")
    default: return trimmed.capitalized
    }
}

// MARK: - Run projection (timeline row + detail dialog)

/// One sub-agent run: the start row and the runtime's run record on it.
struct SubAgentRun {
    let startMessage: StoreMessage
    let record: SubAgentRunPresentation

    var name: String { record.name }

    init?(startMessage: StoreMessage) {
        guard startMessage.isSystem, let record = startMessage.subAgentRun else { return nil }
        self.startMessage = startMessage
        self.record = record
    }
}

enum SubAgentRunStatus: Equatable {
    case running
    case completed
    case failed
    case interrupted

    /// Runtime run-record status (`running` | `completed` | `failed` | `interrupted`).
    init(recordStatus: String) {
        switch recordStatus {
        case "completed": self = .completed
        case "failed": self = .failed
        case "interrupted": self = .interrupted
        default: self = .running
        }
    }

    var label: String {
        switch self {
        case .running: return String(localized: "Running")
        case .completed: return String(localized: "Completed")
        case .failed: return String(localized: "Failed")
        case .interrupted: return String(localized: "Interrupted")
        }
    }
}

/// The run that `startMessageId` opened, read from the transcript so the detail dialog keeps
/// updating while the agent works.
func resolveSubAgentRun(startMessageId: String, in messages: [StoreMessage]) -> SubAgentRun? {
    messages.first(where: { $0.id == startMessageId }).flatMap(SubAgentRun.init(startMessage:))
}

/// The roster's live `currentAction` as one line.
func subAgentLiveActionLabel(_ action: String?) -> String? {
    guard let text = action?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else {
        return nil
    }
    return subAgentGoalPreview(text)
}

/// Elapsed run time from epoch-millisecond stamps.
func subAgentElapsedLabel(fromMs start: TimeInterval, toMs end: TimeInterval) -> String {
    elapsedLabel(seconds: Int(((end - start) / 1000).rounded()))
}

func subAgentStepCountLabel(_ count: Int) -> String {
    String(localized: "\(count) steps")
}

// MARK: - Display projection

struct SubAgentDisplayStep: Identifiable, Hashable {
    enum Phase: Hashable { case running, completed, failed }
    let id: String
    let title: String
    let subtitle: String?
    let symbol: String
    let phase: Phase
    let startedAtMs: TimeInterval?
}

/// What the row and the detail dialog show for one run.
struct SubAgentRunDisplay {
    let name: String
    /// Drink key of the agent's cup (`SubAgentIcon`).
    let icon: String?
    let title: String
    let brief: String
    let agentType: String?
    /// Name of the agent file it runs as.
    let definition: String?
    let status: SubAgentRunStatus
    /// Nil when the record carries no start: no duration is shown then.
    let startedAtMs: TimeInterval?
    let endedAtMs: TimeInterval?
    let steps: [SubAgentDisplayStep]
    let omittedSteps: Int
    /// Live line while running: the current step or the agent's own prose.
    let activity: String?
    /// Activity no step shows yet (the agent's prose) — a pending row in the dialog.
    let pendingActivity: String?
    let turns: Int?
    let usage: SubAgentRunUsage?

    /// The goal beside the name; absent when it is the name itself (the fallback of a run without one).
    var titleBesideName: String? {
        RailRowFacts.resolve(
            title: name, detail: title, programs: [], outcome: nil, running: false, failed: false, merged: false
        ).detail
    }

    var stepCount: Int { steps.count + omittedSteps }

    /// The agent file it runs as, else the built-in kind.
    var typeLabel: String? { definition ?? agentType.flatMap(subAgentTypeLabel) }
}

func subAgentRunDisplay(_ run: SubAgentRun, roster: SubAgentInfo?) -> SubAgentRunDisplay {
    let record = run.record
    let status = SubAgentRunStatus(recordStatus: record.status ?? "")
    let steps = record.steps.map { step in
        SubAgentDisplayStep(
            id: step.id,
            title: step.title,
            subtitle: step.subtitle,
            symbol: presentationSymbolName(step.icon ?? .tool),
            phase: step.phase == "failed" ? .failed : step.phase == "running" ? .running : .completed,
            startedAtMs: step.startedAt
        )
    }
    let running = status == .running
    let activity = running ? (record.activity ?? steps.last?.title ?? String(localized: "Starting…")) : nil
    let pending: String? = {
        guard running, let activity else { return nil }
        if steps.contains(where: { $0.phase == .running && $0.title == activity }) { return nil }
        return activity == steps.last?.title ? nil : activity
    }()
    let title = subAgentGoalPreview(record.title ?? "")
    return SubAgentRunDisplay(
        name: record.name,
        icon: record.icon ?? roster?.icon,
        title: title.isEmpty ? record.name : title,
        brief: record.brief ?? "",
        agentType: record.agentType,
        definition: record.definition,
        status: status,
        startedAtMs: record.startedAt,
        endedAtMs: record.endedAt,
        steps: steps,
        omittedSteps: record.omittedSteps ?? 0,
        activity: activity,
        pendingActivity: pending,
        turns: record.turns,
        usage: record.usage
    )
}

/// `12.4k tokens` — prompt + completion the host reported for the run.
func subAgentUsageLabel(_ usage: SubAgentRunUsage?) -> String? {
    guard let usage else { return nil }
    let total = (usage.promptTokens ?? 0) + (usage.completionTokens ?? 0)
    guard total > 0 else { return nil }
    if total < 1_000 { return String(localized: "\(total) tokens") }
    return String(localized: "\(ContextUsagePresentation.compactTokens(total)) tokens")
}
