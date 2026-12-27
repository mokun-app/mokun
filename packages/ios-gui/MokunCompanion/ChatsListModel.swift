import MokunGUIKit
import Foundation

extension SessionSummary {
    /// Last activity; a row without a timestamp sorts as the epoch.
    var updatedDate: Date { Date(timeIntervalSince1970: (updatedAt ?? 0) / 1000) }
}

/// The drawer's rows: every recent chat, or one project's chats, as one run (pinned first, then newest first);
/// archived chats leave the list and are counted for the Archive row. Pure — `now` and the calendar are injected.
struct ChatsListLayout: Equatable {

    /// What a list holds: the drawer's first page lists the chats of every project, code chats included; a
    /// project's page (a repo's, for its code chats) only that project's.
    enum Scope: Equatable {
        case recents
        case project(String)
    }

    let rows: [SessionSummary]
    let archivedCount: Int

    /// The Archive footer shows only for a list that holds an archived chat.
    var showsArchiveRow: Bool { archivedCount > 0 }

    static func make(
        sessions: [SessionSummary], scope: Scope, now: Date = Date(), calendar: Calendar = .current
    ) -> ChatsListLayout {
        // The chat runtime cannot restore or delete code chats, so none is ever archived.
        let inScope = sessions.filter { session in
            switch scope {
            case .recents: return true
            case .project(let id): return session.projectId == id
            }
        }
        .filter { !($0.isCode && $0.isArchived) }
        let active = inScope.filter { !$0.isArchived }
        // The shared buckets only order the run (pinned first, newest first); the list shows no group labels.
        let rows = SessionDateBucket.groups(
            active, now: now, calendar: calendar, isPinned: \.isPinned, updated: \.updatedDate
        ).flatMap(\.items)
        return ChatsListLayout(rows: rows, archivedCount: inScope.count - active.count)
    }

    /// Archived chats of every project, most recently archived first, ties by ascending id
    /// (`contracts/session-list-order.json`).
    static func archived(_ sessions: [SessionSummary]) -> [SessionSummary] {
        sessions.filter { $0.isArchived && !$0.isCode }.sorted { a, b in
            let (first, second) = (a.archivedAt ?? 0, b.archivedAt ?? 0)
            return first != second ? first > second : a.id < b.id
        }
    }
}

/// What a chat row offers, per surface. The full trailing swipe is always reversible; Delete never sits
/// first and always asks.
enum ChatRowAction: Equatable {
    case pin, unpin, archive, restore, rename, delete

    var requiresConfirmation: Bool { self == .delete }
}

/// Where a chat in the recents list comes from, shown as the glyph in front of its title.
enum ChatRowOrigin: Equatable {
    case code
    case project(name: String?, icon: String?, color: String?)
    /// A chat of no project: no glyph, the title starts at the row's edge.
    case none

    static func of(_ session: SessionSummary) -> ChatRowOrigin {
        if session.isCode { return .code }
        if session.hasProject { return .project(name: session.projectName, icon: session.projectIcon, color: session.projectColor) }
        return .none
    }
}

enum ChatRowPolicy {
    /// A code chat is hosted by its repo's own runtime; the chat runtime that lists it cannot pin, archive,
    /// rename or delete it, so its row offers none of those.
    static func leadingSwipe(for session: SessionSummary) -> [ChatRowAction] {
        session.isCode || session.isArchived ? [] : [session.isPinned ? .unpin : .pin]
    }

    /// Declared right to left: the first entry is the one a full swipe runs.
    static func trailingSwipe(for session: SessionSummary) -> [ChatRowAction] {
        session.isCode ? [] : [session.isArchived ? .restore : .archive, .delete]
    }

    static func contextMenu(for session: SessionSummary) -> [ChatRowAction] {
        if session.isCode { return [] }
        return session.isArchived
            ? [.restore, .delete]
            : [.rename, session.isPinned ? .unpin : .pin, .archive, .delete]
    }
}

/// The quiet trailing age of a chat row: "now", "5m", "2h", "3d", then a short date, in the UI locale through the
/// system formatters. Pure — `now`, the calendar and the locale are injected.
enum ChatAge {
    static func text(
        for date: Date, now: Date = Date(), calendar: Calendar = .current, locale: Locale = UiFormattingLocale.current()
    ) -> String {
        var calendar = calendar
        calendar.locale = locale
        let seconds = now.timeIntervalSince(date)
        if seconds < 60 {
            let formatter = RelativeDateTimeFormatter()
            formatter.locale = locale
            formatter.dateTimeStyle = .named
            return formatter.localizedString(for: now, relativeTo: now)
        }
        let days = calendar.dateComponents([.day], from: calendar.startOfDay(for: date), to: calendar.startOfDay(for: now)).day ?? 0
        if days <= 7 {
            let formatter = DateComponentsFormatter()
            formatter.calendar = calendar
            formatter.unitsStyle = .abbreviated
            formatter.allowedUnits = seconds < 3600 ? [.minute] : seconds < 86_400 ? [.hour] : [.day]
            formatter.maximumUnitCount = 1
            formatter.zeroFormattingBehavior = .dropAll
            if seconds >= 86_400 { return formatter.string(from: TimeInterval(max(days, 1)) * 86_400) ?? "" }
            return formatter.string(from: seconds) ?? ""
        }
        let sameYear = calendar.isDate(date, equalTo: now, toGranularity: .year)
        var style = Date.FormatStyle(locale: locale, calendar: calendar).month(.abbreviated).day()
        if !sameYear { style = style.year(.twoDigits) }
        return date.formatted(style)
    }
}
