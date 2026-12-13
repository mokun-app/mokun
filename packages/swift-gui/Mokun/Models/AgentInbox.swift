import Foundation

// Pure decisions of the run inbox ("Results"), the editor's run history, the
// sidebar badge, the notify choice and "caught up". Views render them; the
// runtime owns what is unread, quiet or a problem (`agent-runs/`).

// MARK: - Inbox

enum AgentInboxFilter: String, CaseIterable, Hashable, Sendable {
    case all, unread, problems

    var title: String {
        switch self {
        case .all: return String(localized: "All")
        case .unread: return String(localized: "Unread")
        case .problems: return String(localized: "Problems")
        }
    }
}

/// One run of the cross-agent inbox (`AgentInboxRunWire`).
struct AgentInboxRun: Decodable, Hashable, Sendable, Identifiable {
    let sessionId: String
    let agent: String
    let title: String
    let projectId: String
    let trigger: AgentRunTrigger
    let status: AgentRunStatus
    /// Epoch milliseconds.
    let startedAt: Double
    var endedAt: Double?
    var quiet: Bool
    var unread: Bool
    var problem: Bool
    var reason: String?
    /// A blocked run: the facts the preflight found.
    var problems: [AgentDiagnostic]
    /// `deliver: [file]` could not write the answer.
    var deliveryError: String?
    /// Library ref of the file the answer was delivered to.
    var deliveredFile: String?
    /// A skip record stands for this many identical skips in a row (absent = 1).
    var skipCount: Int?
    /// A chat exists behind the record; nil from a runtime that does not say (`AgentRunStatus.hasChat` then).
    var hasChat: Bool?

    var id: String { sessionId }

    /// Whether the row can open a chat: the wire's fact, else the status.
    var opensChat: Bool { hasChat ?? status.hasChat }

    private enum CodingKeys: String, CodingKey {
        case sessionId, agent, title, projectId, trigger, status, startedAt, endedAt
        case quiet, unread, problem, reason, problems, deliveryError, deliveredFile, skipCount, hasChat
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        sessionId = try c.decode(String.self, forKey: .sessionId)
        agent = try c.decode(String.self, forKey: .agent)
        title = (try? c.decodeIfPresent(String.self, forKey: .title)) ?? agent
        projectId = (try? c.decodeIfPresent(String.self, forKey: .projectId)) ?? ""
        // A kind or status a newer runtime adds must not drop the whole list.
        trigger = AgentRunTrigger(rawValue: (try? c.decodeIfPresent(String.self, forKey: .trigger)) ?? "") ?? .unknown
        status = AgentRunStatus(rawValue: (try? c.decodeIfPresent(String.self, forKey: .status)) ?? "") ?? .unknown
        startedAt = try c.decode(Double.self, forKey: .startedAt)
        endedAt = try? c.decodeIfPresent(Double.self, forKey: .endedAt)
        quiet = (try? c.decodeIfPresent(Bool.self, forKey: .quiet)) ?? false
        unread = (try? c.decodeIfPresent(Bool.self, forKey: .unread)) ?? false
        problem = (try? c.decodeIfPresent(Bool.self, forKey: .problem)) ?? false
        reason = (try? c.decodeIfPresent(String.self, forKey: .reason)).flatMap { $0.isEmpty ? nil : $0 }
        problems = AgentDiagnostic.lossy(try? c.decodeIfPresent([Lossy<AgentDiagnostic>].self, forKey: .problems))
        deliveryError = (try? c.decodeIfPresent(String.self, forKey: .deliveryError)).flatMap { $0.isEmpty ? nil : $0 }
        deliveredFile = (try? c.decodeIfPresent(String.self, forKey: .deliveredFile)).flatMap { $0.isEmpty ? nil : $0 }
        skipCount = try? c.decodeIfPresent(Int.self, forKey: .skipCount)
        hasChat = try? c.decodeIfPresent(Bool.self, forKey: .hasChat)
    }

    init(
        sessionId: String,
        agent: String,
        title: String,
        projectId: String = "",
        trigger: AgentRunTrigger = .schedule,
        status: AgentRunStatus = .completed,
        startedAt: Double,
        endedAt: Double? = nil,
        quiet: Bool = false,
        unread: Bool = false,
        problem: Bool = false,
        reason: String? = nil,
        problems: [AgentDiagnostic] = [],
        deliveryError: String? = nil,
        deliveredFile: String? = nil,
        skipCount: Int? = nil,
        hasChat: Bool? = nil
    ) {
        self.hasChat = hasChat
        self.sessionId = sessionId
        self.agent = agent
        self.title = title
        self.projectId = projectId
        self.trigger = trigger
        self.status = status
        self.startedAt = startedAt
        self.endedAt = endedAt
        self.quiet = quiet
        self.unread = unread
        self.problem = problem
        self.reason = reason
        self.problems = problems
        self.deliveryError = deliveryError
        self.deliveredFile = deliveredFile
        self.skipCount = skipCount
    }
}

extension AgentRunStatus {
    /// The fallback for a runtime that sends no `hasChat`: a skipped or blocked record never started a run.
    var hasChat: Bool { self != .skipped && self != .blocked }
}

extension AgentRunInfo {
    /// Whether the row can open a chat: the wire's fact, else the status.
    var opensChat: Bool { hasChat ?? status.hasChat }
}

extension AgentRunTrigger {
    var systemImage: String {
        switch self {
        case .schedule: return "clock"
        case .folder: return "folder"
        case .mention: return "at"
        case .manual, .test: return "play"
        case .external: return "arrow.up.forward.app"
        case .unknown: return "questionmark.circle"
        }
    }

    var title: String {
        switch self {
        case .schedule: return String(localized: "Schedule")
        case .folder: return String(localized: "Folder")
        case .mention: return String(localized: "Mention")
        case .manual: return String(localized: "Started by you")
        case .external: return String(localized: "Started from outside Mokun")
        case .test: return String(localized: "Test run")
        case .unknown: return String(localized: "Other")
        }
    }
}

/// A row of the Results list, ready to render.
struct AgentInboxRow: Equatable, Identifiable {
    let id: String
    let title: String
    let triggerSystemImage: String
    let pill: AgentStatusPill
    /// Why it failed or did not run; nil otherwise.
    let reason: String?
    let time: String
    let unread: Bool
    /// "Skipped 12×" when one record stands for several identical skips.
    var skipNote: String? = nil
    /// The Markdown file the answer was saved to (library ref); the row links to the Library.
    var deliveredFile: String? = nil
    /// False for a skipped or blocked record: the row opens the agent's editor instead of a chat.
    var opensChat = true

    static func make(_ run: AgentInboxRun, locale: Locale = .current, timeZone: TimeZone = .current) -> AgentInboxRow {
        let skip = run.status == .skipped ? AgentDiagnosticText.skipText(count: run.skipCount) : nil
        let reason = [AgentDiagnosticText.reason(for: run), skip].compactMap { $0 }.joined(separator: " ")
        return AgentInboxRow(
            id: run.sessionId,
            title: run.title,
            triggerSystemImage: run.trigger.systemImage,
            pill: AgentStatusPill.make(for: run),
            reason: reason.isEmpty ? nil : reason,
            time: AgentRunTime.text(epochMs: run.startedAt, locale: locale, timeZone: timeZone),
            unread: run.unread,
            skipNote: skip,
            deliveredFile: run.deliveredFile,
            opensChat: run.opensChat
        )
    }
}

enum AgentRunTime {
    /// "Today at 8:12 AM" (system relative-date wording) for an epoch-millisecond time.
    static func text(epochMs: Double, locale: Locale = .current, timeZone: TimeZone = .current) -> String {
        let formatter = DateFormatter()
        formatter.locale = locale
        formatter.timeZone = timeZone
        formatter.dateStyle = .medium
        formatter.timeStyle = .short
        formatter.doesRelativeDateFormatting = true
        return formatter.string(from: Date(timeIntervalSince1970: epochMs / 1000))
    }

    /// "12 s", "3 min 4 s"; nil while the run has no end.
    static func duration(startedAt: Double, endedAt: Double?) -> String? {
        guard let endedAt else { return nil }
        let seconds = max((endedAt - startedAt) / 1000, 0).rounded()
        return Duration.seconds(seconds).formatted(.units(allowed: [.hours, .minutes, .seconds], width: .narrow))
    }
}

extension AgentStatusPill {
    /// The inbox reads the runtime's verdicts: quiet and problem outrank the bare status.
    static func make(for run: AgentInboxRun) -> AgentStatusPill {
        switch run.status {
        case .running: return .running
        case .waiting: return .waiting
        case .failed: return .failed
        case .cancelled: return .cancelled
        case .skipped: return run.problem ? .blocked : .skipped
        case .blocked: return .blocked
        case .completed: return run.quiet ? .quiet : .completed
        case .unknown: return .other
        }
    }

    static func make(for run: AgentRunInfo) -> AgentStatusPill {
        switch run.status {
        case .running: return .running
        case .waiting: return .waiting
        case .failed: return .failed
        case .cancelled: return .cancelled
        case .skipped: return .skipped
        case .blocked: return .blocked
        case .completed: return run.quiet == true ? .quiet : .completed
        case .unknown: return .other
        }
    }
}

// MARK: - Sidebar badge

/// The Agents row's count: runs that wait for the user plus finished runs nobody opened.
struct AgentsBadge: Equatable {
    enum Tone: Equatable { case waiting, unread }

    let count: Int
    let tone: Tone

    /// Amber while any run waits (the user must act), the accent for results only.
    static func make(_ status: AgentsStatus?) -> AgentsBadge {
        let waiting = status?.waiting.count ?? 0
        let unread = max(status?.unreadCount ?? 0, 0)
        return AgentsBadge(count: waiting + unread, tone: waiting > 0 ? .waiting : .unread)
    }
}

// MARK: - Notify mode

/// What the user hears after a run (`notify.mode`).
enum AgentNotifyMode: String, CaseIterable, Hashable, Sendable {
    case always
    case whenResult = "when_result"
    case never

    var title: String {
        switch self {
        case .always: return String(localized: "Always")
        case .whenResult: return String(localized: "Only when there is something new")
        case .never: return String(localized: "Never")
        }
    }

    var detail: String {
        switch self {
        case .always: return String(localized: "Every finished run sends a notification.")
        case .whenResult: return String(localized: "The agent says when there is nothing new; that run stays quiet.")
        case .never: return String(localized: "Finished runs stay in Results without a notification.")
        }
    }

    /// An unknown wire value reads as the safest default.
    init(wire: String?) {
        self = wire.flatMap(AgentNotifyMode.init(rawValue:)) ?? .always
    }

    /// The mode a saved file declares: `notify.mode`, else the legacy `done` flag; nil when it says nothing.
    static func declared(_ notify: AgentNotify?) -> AgentNotifyMode? {
        if let mode = notify?.mode.flatMap(AgentNotifyMode.init(rawValue:)) { return mode }
        return notify?.done.map { $0 ? .always : .never }
    }
}

// MARK: - Waiting run text

extension AgentsStatus.Waiting {
    /// The tool as a person reads it; the raw name when the runtime sent no label.
    var toolText: String? {
        toolLabel?.nilIfEmpty ?? toolName?.nilIfEmpty
    }

    /// Whether "Always allow" has a rule to remember.
    var canRemember: Bool { rememberRule?.isEmpty == false }

    /// What the run wants, in the runtime's words; the tool when it gave no reason. Nil when the status carries neither.
    var askText: String? {
        if dryRun != nil, let tool = toolLabel?.nilIfEmpty ?? reason?.nilIfEmpty ?? toolName?.nilIfEmpty {
            return AgentDryRunAsk.title(tool: tool)
        }
        return reason?.nilIfEmpty ?? toolText.map { String(localized: "Wants to use \($0).") }
    }
}

// MARK: - Grants

enum AgentGrantText {
    /// Label and raw rule of one grant row. The rule is shown as a caption only when the label differs.
    struct Line: Equatable {
        let primary: String
        let rule: String?
    }

    static func line(for rule: String, labels: [String: String]) -> Line {
        guard let label = labels[rule]?.nilIfEmpty, label != rule else { return Line(primary: rule, rule: nil) }
        return Line(primary: label, rule: rule)
    }

    static func labels(_ list: [AgentGrantLabel]) -> [String: String] {
        Dictionary(list.map { ($0.rule, $0.label) }, uniquingKeysWith: { first, _ in first })
    }
}

// MARK: - Run history (editor "Runs")

/// An earlier run of the agent as the editor lists it.
struct AgentRunHistoryRow: Equatable, Identifiable {
    let id: String
    let pill: AgentStatusPill
    let triggerSystemImage: String
    let triggerTitle: String
    let time: String
    let duration: String?
    var skipNote: String? = nil
    /// False for a skipped or blocked record: there is no chat to open.
    var opensChat = true

    static func make(_ run: AgentRunInfo, locale: Locale = .current, timeZone: TimeZone = .current) -> AgentRunHistoryRow {
        AgentRunHistoryRow(
            id: run.sessionId,
            pill: AgentStatusPill.make(for: run),
            triggerSystemImage: run.trigger.systemImage,
            triggerTitle: run.trigger.title,
            time: AgentRunTime.text(epochMs: run.startedAt, locale: locale, timeZone: timeZone),
            duration: AgentRunTime.duration(startedAt: run.startedAt, endedAt: run.endedAt),
            skipNote: run.status == .skipped ? AgentDiagnosticText.skipText(count: run.skipCount) : nil,
            opensChat: run.opensChat
        )
    }

    /// Tools a run used, as labels where a grant carries one, in first-use order.
    static func toolLabels(_ tools: [String], labels: [String: String]) -> [String] {
        tools.map { AgentGrantText.line(for: $0, labels: labels).primary }
    }
}

// MARK: - Caught up

enum AgentCaughtUp {
    /// A schedule run that started more than two minutes after its slot ran late (the Mac slept).
    static func isCaughtUp(startedAt: Date?, scheduledFor: Date?) -> Bool {
        guard let startedAt, let scheduledFor else { return false }
        return startedAt.timeIntervalSince(scheduledFor) > AgentTriggerBubble.caughtUpAfter
    }

    static func isCaughtUp(origin: SessionRunOrigin) -> Bool {
        guard origin.trigger == "schedule" else { return false }
        return isCaughtUp(
            startedAt: origin.startedAt.flatMap(AgentTriggerFormat.parseISO),
            scheduledFor: origin.scheduledFor.flatMap(AgentTriggerFormat.parseISO)
        )
    }
}
