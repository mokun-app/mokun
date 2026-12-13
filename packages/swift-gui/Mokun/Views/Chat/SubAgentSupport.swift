// Chat/SubAgentSupport.swift
// Pure helpers for sub-agent lifecycle notices and display chrome.

import MokunGUIKit
import SwiftUI

/// Parsed system notice for a sub-agent start / end row.
struct SubAgentLifecycleNotice: Equatable {
    enum Kind: Equatable {
        case started
        case completed
        case failed
        case interrupted
    }

    let kind: Kind
    let name: String
    /// Present on start notices when the bridge includes the spawn goal.
    let goal: String?
}

func parseSubAgentLifecycleNotice(_ text: String) -> SubAgentLifecycleNotice? {
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
    let kind: SubAgentLifecycleNotice.Kind
    let remainder: String
    if trimmed.hasPrefix("▶ Sub-agent started:") {
        kind = .started
        remainder = String(trimmed.dropFirst("▶ Sub-agent started:".count))
    } else if trimmed.hasPrefix("✓ Sub-agent completed:") {
        kind = .completed
        remainder = String(trimmed.dropFirst("✓ Sub-agent completed:".count))
    } else if trimmed.hasPrefix("✗ Sub-agent failed:") {
        kind = .failed
        remainder = String(trimmed.dropFirst("✗ Sub-agent failed:".count))
    } else if trimmed.hasPrefix("⚠ Sub-agent interrupted:") {
        kind = .interrupted
        remainder = String(trimmed.dropFirst("⚠ Sub-agent interrupted:".count))
    } else if trimmed.hasPrefix("▶ Sub-agent") {
        // Legacy: "▶ Sub-agent [Name]" / "▶ Sub-agent Name …"
        kind = .started
        remainder = String(trimmed.dropFirst("▶ Sub-agent".count))
    } else {
        return nil
    }

    let body = remainder.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !body.isEmpty else { return nil }

    if body.hasPrefix("["), let end = body.firstIndex(of: "]") {
        let name = String(body[body.index(after: body.startIndex)..<end])
            .trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { return nil }
        return SubAgentLifecycleNotice(kind: kind, name: name, goal: nil)
    }

    if let sep = body.range(of: " — ") {
        let name = String(body[..<sep.lowerBound]).trimmingCharacters(in: .whitespacesAndNewlines)
        let goal = String(body[sep.upperBound...]).trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { return nil }
        return SubAgentLifecycleNotice(
            kind: kind,
            name: name,
            goal: goal.isEmpty ? nil : goal
        )
    }

    let name = body.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !name.isEmpty else { return nil }
    return SubAgentLifecycleNotice(kind: kind, name: name, goal: nil)
}

func extractSubAgentName(from text: String) -> String {
    parseSubAgentLifecycleNotice(text)?.name
        ?? text.trimmingCharacters(in: .whitespacesAndNewlines)
}

/// Agent name when `message` opens a sub-agent run. The runtime run record
/// (`StoreMessage.subAgentRun`) marks a start; the `▶ Sub-agent` text is read
/// only for transcripts written before the record existed, so the start
/// line's wording can change (or be localized) without breaking grouping.
func subAgentRunStartName(_ message: StoreMessage) -> String? {
    guard message.isSystem else { return nil }
    if let record = message.subAgentRun { return record.name }
    guard let notice = parseSubAgentLifecycleNotice(message.text), notice.kind == .started else { return nil }
    return notice.name
}

func parseSubAgentContent(_ text: String) -> (name: String, content: String)? {
    guard text.hasPrefix("▸ [") else { return nil }
    guard let bracketEnd = text.firstIndex(of: "]") else { return nil }
    let nameStart = text.index(text.startIndex, offsetBy: 3)
    guard nameStart < bracketEnd else { return nil }
    let name = String(text[nameStart..<bracketEnd])
    let afterBracket = text.index(after: bracketEnd)
    guard afterBracket < text.endIndex, text[afterBracket...].hasPrefix(": ") else { return nil }
    let contentStart = text.index(afterBracket, offsetBy: 2)
    guard contentStart <= text.endIndex else { return nil }
    return (name, String(text[contentStart...]).trimmingCharacters(in: .whitespacesAndNewlines))
}

func subAgentDisplayTitle(_ agent: SubAgentInfo) -> String {
    let name = agent.name.trimmingCharacters(in: .whitespacesAndNewlines)
    if !name.isEmpty { return name }
    return subAgentTypeLabel(agent.type) ?? String(localized: "Sub-agent")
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

/// One sub-agent run as the transcript records it: start notice, tool-progress
/// rows, and the end notice once the agent finished.
struct SubAgentRun {
    let name: String
    let startMessage: StoreMessage
    let content: [StoreMessage]
    let endMessage: StoreMessage?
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

    init(endMessage: StoreMessage?) {
        guard let endMessage else { self = .running; return }
        switch parseSubAgentLifecycleNotice(endMessage.text)?.kind {
        case .failed: self = .failed
        case .interrupted: self = .interrupted
        default: self = .completed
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

/// Resolves the run that `startMessageId` opened, live from the transcript, so
/// the detail dialog keeps updating while the agent works. Mirrors the claim
/// rule of `groupMessages`: rows after the first end notice belong to a rerun.
func resolveSubAgentRun(startMessageId: String, in messages: [StoreMessage]) -> SubAgentRun? {
    guard let start = messages.first(where: { $0.id == startMessageId }),
          let name = subAgentRunStartName(start) else { return nil }
    if start.subAgentRun != nil {
        return SubAgentRun(name: name, startMessage: start, content: [], endMessage: nil)
    }
    let key = name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    var content: [StoreMessage] = []
    var end: StoreMessage?
    for message in messages where message.role == .system && message.order > start.order {
        if let progress = parseSubAgentContent(message.text) {
            if progress.name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() == key {
                content.append(message)
            }
            continue
        }
        if let rerun = subAgentRunStartName(message),
           rerun.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() == key {
            break
        }
        if let lifecycle = parseSubAgentLifecycleNotice(message.text),
           lifecycle.name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() == key {
            end = message
            break
        }
    }
    return SubAgentRun(name: name, startMessage: start, content: content, endMessage: end)
}

/// Live `currentAction` as one human line: a tool stub (`workspace_read…`) or
/// call (`workspace_read(a/b.ts)`) reads like a rail row; prose stays prose.
func subAgentLiveActionLabel(_ action: String?) -> String? {
    guard var text = action?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else {
        return nil
    }
    for suffix in ["…", "..."] where text.hasSuffix(suffix) {
        text = String(text.dropLast(suffix.count)).trimmingCharacters(in: .whitespaces)
    }
    if parseSubAgentToolProgress(text) != nil {
        return parseSubAgentRailStep(text).label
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

// MARK: - Display projection (run record first, legacy notices as fallback)

struct SubAgentDisplayStep: Identifiable, Hashable {
    enum Phase: Hashable { case running, completed, failed }
    let id: String
    let title: String
    let subtitle: String?
    let symbol: String
    let phase: Phase
    let startedAtMs: TimeInterval?
}

/// What the row and the detail dialog show for one run. The runtime's run
/// record (`StoreMessage.subAgentRun`) is the source; sessions written before
/// it existed fall back to the `▸ [Name]:` progress notices.
struct SubAgentRunDisplay {
    let name: String
    /// Drink key of the agent's cup (`SubAgentIcon`).
    let icon: String?
    let title: String
    let brief: String
    let agentType: String?
    let status: SubAgentRunStatus
    let startedAtMs: TimeInterval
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
}

func subAgentRunDisplay(_ run: SubAgentRun, roster: SubAgentInfo?) -> SubAgentRunDisplay {
    if let record = run.startMessage.subAgentRun {
        let status = SubAgentRunStatus(recordStatus: record.status)
        let steps = record.steps.map { step in
            SubAgentDisplayStep(
                id: step.id,
                title: step.title,
                subtitle: step.subtitle,
                symbol: presentationSymbolName(step.icon),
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
        let title = subAgentGoalPreview(record.title)
        return SubAgentRunDisplay(
            name: record.name,
            icon: record.icon ?? roster?.icon,
            title: title.isEmpty ? record.name : title,
            brief: record.brief,
            agentType: record.agentType,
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

    let status = SubAgentRunStatus(endMessage: run.endMessage)
    let running = status == .running
    let steps = run.content.map { message in
        let step = parseSubAgentRailStep(message.text)
        return SubAgentDisplayStep(
            id: message.id,
            title: step.label,
            subtitle: nil,
            symbol: toolIconName(for: step.toolName ?? ""),
            phase: .completed,
            startedAtMs: message.createdAt
        )
    }
    let live = running ? subAgentLiveActionLabel(roster?.currentAction) : nil
    let activity = running ? (live ?? steps.last?.title ?? String(localized: "Starting…")) : nil
    let pending: String? = running
        ? (live.map { $0 == steps.last?.title ? nil : $0 } ?? (steps.isEmpty ? String(localized: "Starting…") : nil))
        : nil
    let rosterGoal = roster?.goal.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    let noticeGoal = parseSubAgentLifecycleNotice(run.startMessage.text)?.goal ?? ""
    let titleGoal = subAgentGoalPreview(noticeGoal)
    return SubAgentRunDisplay(
        name: run.name,
        icon: roster?.icon,
        title: titleGoal.isEmpty ? run.name : titleGoal,
        brief: !rosterGoal.isEmpty && rosterGoal != "(goal unavailable)" ? rosterGoal : noticeGoal,
        agentType: roster?.type,
        status: status,
        startedAtMs: run.startMessage.createdAt,
        endedAtMs: run.endMessage?.createdAt,
        steps: steps,
        omittedSteps: 0,
        activity: activity,
        pendingActivity: pending,
        turns: nil,
        usage: nil
    )
}

/// `12.4k tokens` — prompt + completion the host reported for the run.
func subAgentUsageLabel(_ usage: SubAgentRunUsage?) -> String? {
    guard let usage else { return nil }
    let total = (usage.promptTokens ?? 0) + (usage.completionTokens ?? 0)
    guard total > 0 else { return nil }
    if total < 1_000 { return String(localized: "\(total) tokens") }
    return String(localized: "\((Double(total) / 1_000).formatted(.number.precision(.fractionLength(1)).locale(UiFormattingLocale.current())))k tokens")
}
