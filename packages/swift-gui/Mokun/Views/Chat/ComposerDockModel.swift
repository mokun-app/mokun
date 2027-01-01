// Chat/ComposerDockModel.swift
// What the dock above the composer card shows. Several things can wait at
// once (an approval, an agent question, queued follow-ups, notices, the plan);
// only the most urgent one is open and the rest become tabs in the dock header.

import MokunGUIKit
import Foundation

enum ComposerDockKind: Int, CaseIterable, Comparable {
    /// Raw value is the priority: lower is more urgent.
    case permission
    case question
    case queue
    case notices
    /// The todo plan: always there, never urgent.
    case plan

    static func < (lhs: Self, rhs: Self) -> Bool { lhs.rawValue < rhs.rawValue }
}

enum ComposerDockSelection {
    /// The open section: the user's pick while it is still present, else the most urgent.
    static func expanded(present: Set<ComposerDockKind>, pinned: ComposerDockKind?) -> ComposerDockKind? {
        if let pinned, present.contains(pinned) { return pinned }
        return present.min()
    }

    /// Everything present but not open, most urgent first.
    static func tabs(present: Set<ComposerDockKind>, expanded: ComposerDockKind?) -> [ComposerDockKind] {
        present.filter { $0 != expanded }.sorted()
    }

    /// A pick survives until something more urgent than it arrives.
    static func reconcilePin(
        pinned: ComposerDockKind?,
        previous: Set<ComposerDockKind>,
        current: Set<ComposerDockKind>
    ) -> ComposerDockKind? {
        guard let pinned, current.contains(pinned) else { return nil }
        let arrived = current.subtracting(previous)
        return arrived.contains { $0 < pinned } ? nil : pinned
    }
}

/// One line in the dock's notices section.
struct ComposerDockNotice: Identifiable, Equatable {
    enum Source: String {
        case offline
        case provider
        case general
        case mayHaveArrived
        case git
        case dictation
        case talk
    }

    let source: Source
    let message: String

    var id: String { source.rawValue }
    /// The runtime coming back clears an offline notice, the provider answering again a provider notice; the user cannot.
    var isDismissible: Bool { source != .offline && source != .provider }

    var systemImage: String {
        switch source {
        case .offline: return "wifi.slash"
        case .provider: return "wifi.exclamationmark"
        case .general: return "exclamationmark.circle.fill"
        case .mayHaveArrived: return "questionmark.circle.fill"
        case .git: return "arrow.triangle.branch"
        case .dictation: return "mic.slash.fill"
        case .talk: return "waveform.slash"
        }
    }

    /// Offline first (it explains the disabled send), then an unreachable provider, then in the order the errors arise.
    static func rows(isConnected: Bool, providerHealth: ProviderHealth?, general: String?, git: String?, dictation: String?, talk: String? = nil, mayHaveArrived: Bool = false) -> [ComposerDockNotice] {
        var rows: [ComposerDockNotice] = []
        if !isConnected {
            rows.append(ComposerDockNotice(
                source: .offline,
                message: String(localized: "Runtime not connected — reconnecting. Your draft stays here.")
            ))
        }
        if providerHealth == .down {
            rows.append(ComposerDockNotice(
                source: .provider,
                message: String(localized: "The provider is not reachable. Check its settings, then continue.")
            ))
        }
        let unconfirmed = mayHaveArrived
            ? String(localized: "This message may already have arrived. Check the chat before sending it again.")
            : nil
        for (source, message) in [(Source.general, general), (.mayHaveArrived, unconfirmed), (.git, git), (.dictation, dictation), (.talk, talk)] {
            if let message, !message.isEmpty { rows.append(ComposerDockNotice(source: source, message: message)) }
        }
        return rows
    }
}

/// What the plan line shows, derived once from the todos so the line, its tab
/// and the progress bar agree.
struct ComposerPlanSummary: Equatable {
    /// One per segment of the bar (`TodoProgressPresentation`), in plan order.
    let countedStatuses: [String]
    let completed: Int
    let total: Int
    /// Every item settled.
    let allDone: Bool
    /// The step the collapsed line names: the one in progress, else the next open one, else the last.
    let current: String?
    /// The live rail shows the item in play as a folding group's header, so the collapsed line names
    /// what follows instead of repeating it.
    let railShowsCurrent: Bool
    /// The pending item after the one in play; nil when none follows.
    let next: String?

    /// `railTodoId`: the plan item the live turn's last folding group runs under, when there is one.
    init(todos: [TodoItem], railTodoId: String? = nil) {
        let progress = TodoProgressPresentation(statuses: todos.map(\.status), current: todos.map(\.isCurrent))
        countedStatuses = progress.countedStatuses
        completed = progress.completedCount
        total = progress.totalCount
        allDone = progress.allDone
        let index = progress.activeIndex
            ?? todos.firstIndex(where: \.isOpenWork)
            ?? todos.indices.last
        current = index.map { cleanTodoContent(todos[$0].content) }
        railShowsCurrent = progress.activeIndex.map { todos[$0].id == railTodoId } ?? false
        next = progress.activeIndex.flatMap { active in
            todos.indices.first { $0 > active && progress.statuses[$0] == "pending" }
        }.map { cleanTodoContent(todos[$0].content) }
    }

    var progressLabel: String { "\(completed)/\(total)" }

    /// The text the collapsed line shows after the bar. The rail names the step in play, so the line
    /// names what follows it; with nothing following (the last step) it names the step itself.
    var lineStep: String? {
        if railShowsCurrent, let next { return next }
        return allDone ? nil : current
    }

    /// Whether `lineStep` is the step after the one the rail names (it then carries a "next" lead).
    var lineStepIsNext: Bool { railShowsCurrent && next != nil }
}

/// A finished plan leaves the dock when the user sends the next message; a
/// new or changed plan shows again. The plan's identity is its chat, item ids and statuses.
enum ComposerPlanVisibility {
    static func signature(sessionId: String, todos: [TodoItem]) -> String {
        sessionId + "|" + todos.map { "\($0.id):\($0.status)" }.joined(separator: ",")
    }

    /// The signature to hide at send time, or nil while the plan is still in play.
    static func dismissalOnSend(sessionId: String, todos: [TodoItem]) -> String? {
        ComposerPlanSummary(todos: todos).allDone
            ? signature(sessionId: sessionId, todos: todos)
            : nil
    }

    static func isShown(todoCount: Int, planLooksUnsynced: Bool, signature: String, dismissed: String?) -> Bool {
        guard todoCount > 0 || planLooksUnsynced else { return false }
        return dismissed != signature
    }
}
