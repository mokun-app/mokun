import Foundation

// Pure presentation logic of the Agents pages: trigger lines, the handle check,
// the status pill and the starter templates. Views render these; nothing here touches the runtime.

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

/// The runtime's answer about a handle (`suggestAgentName`): a free `name`, and for a typed one that cannot be
/// saved the `reason` in the app's language.
struct AgentHandleCheck: Decodable, Equatable, Sendable {
    let name: String
    var valid: Bool
    var reason: String?

    init(name: String, valid: Bool = true, reason: String? = nil) {
        self.name = name
        self.valid = valid
        self.reason = reason
    }

    private enum CodingKeys: String, CodingKey { case name, valid, reason }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        name = try c.decode(String.self, forKey: .name)
        valid = (try? c.decodeIfPresent(Bool.self, forKey: .valid)) ?? true
        reason = try? c.decodeIfPresent(String.self, forKey: .reason)
    }
}

// MARK: - Trigger kinds

extension AgentTrigger {
    /// What the trigger is, in a word: the line shown until the runtime has worded it.
    var kindTitle: String {
        switch self {
        case .schedule: return String(localized: "Schedule")
        case .folder: return String(localized: "Folder")
        case .pullRequest: return String(localized: "Pull request")
        case .opaque: return String(localized: "Another kind of trigger")
        }
    }
}

// MARK: - Status pill

/// The one status the runtime ranked for an agent row (`AgentSummaryWire.status`); the client keeps only the
/// glyph and tint of its key.
struct AgentRowBadge: Decodable, Hashable, Sendable {
    let key: String
    let label: String

    private enum CodingKeys: String, CodingKey {
        case key = "status"
        case label = "statusLabel"
    }

    var systemImage: String {
        switch key {
        case "waiting": return "hand.raised"
        case "needs_trust": return "lock.shield"
        case "failed", "needs_fix": return "exclamationmark.triangle"
        case "paused": return "pause.circle"
        case "running": return "play.circle"
        case "completed": return "checkmark.circle"
        case "cancelled": return "stop.circle"
        case "idle": return "circle.dashed"
        default: return "questionmark.circle"
        }
    }

    var tone: AgentStatusPill.Tone {
        switch key {
        case "waiting", "needs_trust", "needs_fix": return .attention
        case "failed": return .danger
        default: return .neutral
        }
    }
}

/// The verdict of one run (Results, run history).
enum AgentStatusPill: Equatable {
    enum Tone { case neutral, attention, danger }

    case waiting, running, completed, failed, cancelled, skipped
    /// Inbox verdicts: a quiet run (nothing new), a run that did not start for a reason the user did not choose.
    case quiet, blocked
    /// A status a newer runtime adds.
    case other

    var title: String {
        switch self {
        case .waiting: return String(localized: "Waiting for you")
        case .running: return String(localized: "Running")
        case .completed: return String(localized: "Done")
        case .failed: return String(localized: "Failed")
        case .cancelled: return String(localized: "Ended")
        case .skipped: return String(localized: "Skipped")
        case .quiet: return String(localized: "Nothing new")
        case .blocked: return String(localized: "Blocked")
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
        case .quiet: return "moon.zzz"
        case .blocked: return "exclamationmark.octagon"
        case .other: return "questionmark.circle"
        }
    }

    /// V5: colour marks the minority that needs attention.
    var tone: Tone {
        switch self {
        case .waiting: return .attention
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
    enum Kind: Hashable { case schedule, folder, pullRequest }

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
    /// What on a pull request starts a run; the trigger is incomplete while none is on.
    var occasions: Set<AgentPullRequestOccasion> = [.opened]
    var onlyMine = false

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
        case .pullRequest(let pullRequest):
            kind = .pullRequest
            occasions = Set(pullRequest.on)
            onlyMine = pullRequest.mine ?? false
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
        case .pullRequest:
            guard !occasions.isEmpty else { return nil }
            return .pullRequest(AgentPullRequestTrigger(
                on: AgentPullRequestOccasion.allCases.filter(occasions.contains),
                mine: onlyMine ? true : nil
            ))
        }
    }
}
