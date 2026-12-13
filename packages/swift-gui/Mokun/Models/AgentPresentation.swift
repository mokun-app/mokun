import Foundation

// Pure presentation logic of the Agents pages: trigger lines, handle
// validation, the status pill and the starter templates. Views render these; nothing here touches the runtime.

// MARK: - Trigger summaries

enum AgentTriggerFormat {
    /// The runtime's wording of each trigger, joined (`triggerSummaries` of a listed agent, a preview of a new one).
    /// A trigger the runtime did not word reads as its kind: no sentence is composed here.
    static func line(summaries: [String], triggers: [AgentTrigger]) -> String {
        guard !triggers.isEmpty else { return String(localized: "Only when you start it") }
        return triggers.indices.map { index in
            let said = summaries.indices.contains(index) ? summaries[index] : ""
            return said.isEmpty ? triggers[index].kindTitle : said
        }.joined(separator: " · ")
    }

    /// Last path component of a folder ("~" for the home folder itself).
    static func folderName(_ path: String) -> String {
        let trimmed = path.trimmingCharacters(in: CharacterSet(charactersIn: "/ "))
        if path == "~" || path == "~/" { return "~" }
        return trimmed.split(separator: "/").last.map(String.init) ?? path
    }

    /// Monday first, no duplicates.
    static func orderedDays(_ days: [AgentWeekday]) -> [AgentWeekday] {
        let wanted = Set(days)
        return AgentWeekday.allCases.filter(wanted.contains)
    }

    // MARK: Next run

    static func parseISO(_ value: String) -> Date? {
        if let date = try? Date(value, strategy: .iso8601.year().month().day().time(includingFractionalSeconds: true)) {
            return date
        }
        return try? Date(value, strategy: .iso8601)
    }

    /// "Tomorrow at 08:00" (system relative-date wording), nil for an unparsable time.
    static func nextRunText(_ iso: String?, locale: Locale = .current) -> String? {
        guard let iso, let date = parseISO(iso) else { return nil }
        let formatter = DateFormatter()
        formatter.locale = locale
        formatter.dateStyle = .medium
        formatter.timeStyle = .short
        formatter.doesRelativeDateFormatting = true
        return formatter.string(from: date)
    }
}

// MARK: - Handle (name)

enum AgentNameProblem: Equatable {
    case empty
    case invalid
    case reserved
    case taken
}

extension AgentTrigger {
    /// What the trigger is, in a word: the line shown until the runtime has worded it.
    var kindTitle: String {
        switch self {
        case .schedule: return String(localized: "Schedule")
        case .folder: return String(localized: "Folder")
        case .opaque: return String(localized: "Another kind of trigger")
        }
    }
}

enum AgentNaming {
    /// `agent-definitions.ts` `NAME_RE`.
    static let pattern = "^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$"
    static let maxLength = 64
    /// The two built-in kinds the runtime keeps for itself.
    static let reserved: Set<String> = ["explore", "general"]

    static func isValid(_ name: String) -> Bool {
        name.range(of: pattern, options: .regularExpression) != nil
    }

    /// `base`, or `base-2`, `base-3`… when a handle is already taken.
    static func unique(_ base: String, taken: [String]) -> String {
        func isTaken(_ name: String) -> Bool { taken.contains { $0.caseInsensitiveCompare(name) == .orderedSame } }
        guard isTaken(base) else { return base }
        return (2...).lazy.map { "\(base)-\($0)" }.first { !isTaken($0) } ?? base
    }

    /// What is wrong with `name`, nil when it can be saved. `existing` are the handles already taken.
    static func problem(_ name: String, existing: [String] = []) -> AgentNameProblem? {
        if name.isEmpty { return .empty }
        if !isValid(name) { return .invalid }
        if reserved.contains(name.lowercased()) { return .reserved }
        if existing.contains(where: { $0.caseInsensitiveCompare(name) == .orderedSame }) { return .taken }
        return nil
    }
}

// MARK: - Status pill

enum AgentStatusPill: Equatable {
    enum Tone { case neutral, attention, danger }

    case waiting, running, completed, failed, cancelled, skipped, idle
    /// Inbox verdicts: a quiet run (nothing new), a run that did not start for a reason the user did not choose, a paused agent.
    case quiet, blocked, paused
    /// The preflight found something that stops an unattended start.
    case misconfigured
    /// The file's grants, script or triggers wait for the user's trust.
    case needsTrust
    /// A status a newer runtime adds.
    case other

    static func make(for agent: AgentSummary, globalPaused: Bool = false) -> AgentStatusPill {
        if agent.waiting { return .waiting }
        if agent.trust.needsTrust { return .needsTrust }
        // A failed last run outranks the pause: the row's switch and the missing "Next:" already say it is paused.
        if agent.paused || globalPaused { return agent.lastRun?.status == .failed ? .failed : .paused }
        if !agent.diagnostics.isEmpty { return .misconfigured }
        guard let last = agent.lastRun else { return .idle }
        switch last.status {
        case .waiting: return .waiting
        case .running: return .running
        case .completed: return .completed
        case .failed: return .failed
        case .cancelled: return .cancelled
        case .skipped: return .skipped
        case .blocked: return .blocked
        case .unknown: return .other
        }
    }

    var title: String {
        switch self {
        case .waiting: return String(localized: "Waiting for you")
        case .running: return String(localized: "Running")
        case .completed: return String(localized: "Done")
        case .failed: return String(localized: "Failed")
        case .cancelled: return String(localized: "Ended")
        case .skipped: return String(localized: "Skipped")
        case .idle: return String(localized: "Not run yet")
        case .quiet: return String(localized: "Nothing new")
        case .blocked: return String(localized: "Blocked")
        case .paused: return String(localized: "Paused")
        case .misconfigured: return String(localized: "Needs a fix")
        case .needsTrust: return String(localized: "Needs your trust")
        case .other: return String(localized: "Other")
        }
    }

    var systemImage: String {
        switch self {
        case .waiting: return "hand.raised"
        case .running: return "play.circle"
        case .completed: return "checkmark.circle"
        case .failed: return "exclamationmark.triangle"
        case .cancelled: return "stop.circle"
        case .skipped: return "forward.end"
        case .idle: return "circle.dashed"
        case .quiet: return "moon.zzz"
        case .blocked: return "exclamationmark.octagon"
        case .paused: return "pause.circle"
        case .misconfigured: return "exclamationmark.triangle"
        case .needsTrust: return "lock.shield"
        case .other: return "questionmark.circle"
        }
    }

    /// V5: colour marks the minority that needs attention.
    var tone: Tone {
        switch self {
        case .waiting, .misconfigured, .needsTrust: return .attention
        case .failed, .blocked: return .danger
        default: return .neutral
        }
    }
}

// MARK: - Grants

enum AgentGrantRules {
    /// Tool names (in first-use order, unique) out of a session's tool messages.
    static func toolNames(_ names: [String?]) -> [String] {
        var seen = Set<String>()
        var ordered: [String] = []
        for case let name? in names {
            let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty, seen.insert(trimmed).inserted { ordered.append(trimmed) }
        }
        return ordered
    }

    /// Adds a free-entry rule when it is new and non-empty.
    static func adding(_ rule: String, to grants: [String]) -> [String] {
        let trimmed = rule.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, !grants.contains(trimmed) else { return grants }
        return grants + [trimmed]
    }
}

// MARK: - Trigger chips (describe field)

/// A chip under the describe field: it only pre-fills the new agent's trigger.
struct AgentTriggerChip: Identifiable, Hashable {
    let id: String
    let title: String
    let trigger: AgentTrigger

    static var all: [AgentTriggerChip] {
        [
            AgentTriggerChip(
                id: "morning",
                title: String(localized: "Every morning"),
                trigger: .schedule(AgentSchedule(every: .day, at: "08:00"))
            ),
            AgentTriggerChip(
                id: "weekly",
                title: String(localized: "Every week"),
                trigger: .schedule(AgentSchedule(every: .week, at: "09:00", days: [.mon]))
            ),
            AgentTriggerChip(
                id: "hourly",
                title: String(localized: "Every hour"),
                trigger: .schedule(AgentSchedule(every: .hour, at: "00:00", hours: 1))
            ),
            AgentTriggerChip(
                id: "folder",
                title: String(localized: "New file in a folder"),
                trigger: .folder(AgentFolderTrigger(path: "", pattern: nil, recursive: false))
            )
        ]
    }
}

// MARK: - Once

/// A `once` schedule's `at` is a local "YYYY-MM-DDTHH:MM" without a zone.
enum AgentOnce {
    private static func formatter(calendar: Calendar) -> DateFormatter {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.calendar = calendar
        formatter.timeZone = calendar.timeZone
        formatter.dateFormat = "yyyy-MM-dd'T'HH:mm"
        return formatter
    }

    static func date(from at: String, calendar: Calendar = .current) -> Date? {
        formatter(calendar: calendar).date(from: at)
    }

    static func string(from date: Date, calendar: Calendar = .current) -> String {
        formatter(calendar: calendar).string(from: date)
    }

    /// The next full hour after `now`: where a new "Once" starts.
    static func defaultDate(after now: Date, calendar: Calendar = .current) -> Date {
        let hour = calendar.dateInterval(of: .hour, for: now)?.end ?? now
        return hour > now ? hour : now.addingTimeInterval(3600)
    }
}

// MARK: - Trigger form

/// The trigger sheet's fields. `trigger` is nil while the form is incomplete.
struct AgentTriggerDraft: Equatable {
    enum Kind: Hashable { case schedule, folder }

    var kind: Kind = .schedule
    var every: AgentScheduleEvery = .day
    var hour = 8
    var minute = 0
    /// Interval of an hourly schedule, 1...23.
    var hours = 1
    var days: Set<AgentWeekday> = [.mon]
    /// The single run of `every: once`.
    var onceDate = AgentOnce.defaultDate(after: Date())
    /// The five-field expression of `every: cron`.
    var cron = ""
    var folderPath = ""
    var pattern = ""
    var recursive = false

    init() {}

    /// A new schedule that starts as `every` (the template's "pick a time" hint starts as a single date and time).
    init(startingWith every: AgentScheduleEvery) {
        kind = .schedule
        self.every = every
    }

    init(_ trigger: AgentTrigger?) {
        switch trigger {
        case .schedule(let schedule):
            kind = .schedule
            every = schedule.every
            let parts = schedule.at.split(separator: ":").compactMap { Int($0) }
            if parts.count == 2 {
                hour = min(max(parts[0], 0), 23)
                minute = min(max(parts[1], 0), 59)
            }
            hours = min(max(schedule.hours ?? 1, 1), 23)
            days = Set(schedule.days ?? [.mon])
            if schedule.every == .once, let date = AgentOnce.date(from: schedule.at) { onceDate = date }
            cron = schedule.cron ?? ""
        case .folder(let folder):
            kind = .folder
            folderPath = folder.path
            pattern = folder.pattern ?? ""
            recursive = folder.recursive ?? false
        case .opaque, nil:
            break
        }
    }

    var at: String { String(format: "%02d:%02d", hour, minute) }

    var trigger: AgentTrigger? { trigger(now: Date()) }

    func trigger(now: Date) -> AgentTrigger? {
        switch kind {
        case .schedule:
            switch every {
            case .hour:
                return .schedule(AgentSchedule(every: .hour, at: at, hours: hours))
            case .day, .weekday:
                return .schedule(AgentSchedule(every: every, at: at))
            case .week:
                guard !days.isEmpty else { return nil }
                return .schedule(AgentSchedule(every: .week, at: at, days: AgentTriggerFormat.orderedDays(Array(days))))
            case .once:
                guard onceDate > now else { return nil }
                return .schedule(AgentSchedule(every: .once, at: AgentOnce.string(from: onceDate)))
            case .cron:
                guard !cron.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
                return .schedule(AgentSchedule(every: .cron, at: "", cron: cron.trimmingCharacters(in: .whitespacesAndNewlines)))
            }
        case .folder:
            let path = folderPath.trimmingCharacters(in: .whitespaces)
            guard !path.isEmpty else { return nil }
            let trimmedPattern = pattern.trimmingCharacters(in: .whitespaces)
            return .folder(AgentFolderTrigger(
                path: path,
                pattern: trimmedPattern.isEmpty ? nil : trimmedPattern,
                recursive: recursive ? true : nil
            ))
        }
    }
}
