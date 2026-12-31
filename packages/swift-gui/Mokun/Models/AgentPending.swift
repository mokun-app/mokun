import Foundation

/// A trigger that fired and has not started yet (`agentsStatus.agents[].pending`): the runtime keeps trying
/// and says when it tries next and why the last attempt did not start.
struct AgentPending: Codable, Hashable, Sendable {
    /// `schedule`, `folder` or `pull_request`.
    var kind: String
    /// ISO time the occurrence became due.
    var dueSince: String
    var scheduledFor: String?
    /// Files waiting together (folder entries).
    var fileCount: Int?
    /// The pull request that waits (`pull_request` entries).
    var pullRequest: Int?
    var attempts: Int
    var nextAttemptAt: String
    /// Why the last attempt did not start, in the runtime's words; nil before the first attempt.
    var reasonText: String?
}

/// The "why did it not run" line of an agent row and of the editor header, in words.
struct AgentPendingLine: Equatable {
    /// "Due since 08:00 · next try 08:07", led by "#12" for a pull request.
    let headline: String
    /// Why the last attempt did not start, in the runtime's words; nil before the first attempt.
    let reason: String?

    static func make(_ pending: AgentPending, now: Date = Date(), locale: Locale = .current, calendar: Calendar = .current) -> AgentPendingLine? {
        guard let due = AgentTriggerFormat.parseISO(pending.dueSince) else { return nil }
        let dueText = clock(due, now: now, locale: locale, calendar: calendar)
        let next = AgentTriggerFormat.parseISO(pending.nextAttemptAt).map { clock($0, now: now, locale: locale, calendar: calendar) }
        let headline = next.map { String(localized: "Due since \(dueText) · next try \($0)") } ?? String(localized: "Due since \(dueText)")
        let subject = pending.pullRequest.map { "#\($0) · " } ?? ""
        return AgentPendingLine(headline: subject + headline, reason: pending.reasonText?.nilIfEmpty)
    }

    /// The time of day; the weekday and date too when it is not today.
    static func clock(_ date: Date, now: Date, locale: Locale, calendar: Calendar) -> String {
        let formatter = DateFormatter()
        formatter.locale = locale
        formatter.calendar = calendar
        formatter.timeZone = calendar.timeZone
        formatter.timeStyle = .short
        formatter.dateStyle = calendar.isDate(date, inSameDayAs: now) ? .none : .short
        return formatter.string(from: date)
    }

    /// The agent's pending occurrences, soonest due first, as lines.
    static func lines(_ pending: [AgentPending], now: Date = Date()) -> [AgentPendingLine] {
        pending
            .sorted { $0.dueSince < $1.dueSince }
            .compactMap { make($0, now: now) }
    }
}

/// The latest occurrence that did not run and has no later run (`didNotRun` of an agent row or status entry).
struct AgentDidNotRun: Codable, Hashable, Sendable {
    /// A preflight code, or `missed`, `agent_busy`, `lane_busy`, `start_failed`.
    var code: String
    var subject: String?
    /// The runtime's sentence for `code`.
    var text: String?
    /// Epoch milliseconds of the occurrence.
    var at: Double
}

/// "Did not run at 08:00 — The model is unreachable." under an agent row and in the editor header.
struct AgentDidNotRunLine: Equatable {
    let text: String

    static func make(_ didNotRun: AgentDidNotRun, now: Date = Date(), locale: Locale = .current, calendar: Calendar = .current) -> AgentDidNotRunLine {
        let time = AgentPendingLine.clock(Date(timeIntervalSince1970: didNotRun.at / 1000), now: now, locale: locale, calendar: calendar)
        let reason = AgentDiagnosticText.sentence(didNotRun.text)
        return AgentDidNotRunLine(text: String(localized: "Did not run at \(time) — \(reason)"))
    }

    /// The line to show: none while the agent has pending occurrences (pending wins), none without a fact.
    static func shown(_ didNotRun: AgentDidNotRun?, pending: [AgentPending]) -> AgentDidNotRunLine? {
        guard pending.isEmpty, let didNotRun else { return nil }
        return make(didNotRun)
    }
}
