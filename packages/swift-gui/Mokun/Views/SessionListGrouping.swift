import Foundation
import MokunGUIKit

/// A project home's date groups over the shared `SessionDateBucket` rule (Mac and Companion): Pinned,
/// then local calendar days of the last update. Pure — callers inject `now` and the calendar.
enum SessionListGrouping {
    typealias Bucket = SessionDateBucket

    struct Group: Identifiable, Equatable {
        let bucket: Bucket
        let sessions: [SessionSummary]
        var id: Bucket { bucket }
    }

    static func bucket(for session: SessionSummary, now: Date, calendar: Calendar) -> Bucket {
        Bucket.bucket(pinned: session.isPinned, updated: session.updatedDate, now: now, calendar: calendar)
    }

    /// Non-empty groups in `Bucket` order; each keeps the order of `sessions`.
    static func groups(_ sessions: [SessionSummary], now: Date = Date(), calendar: Calendar = .current) -> [Group] {
        Bucket.groups(sessions, now: now, calendar: calendar, isPinned: \.isPinned, updated: \.updatedDate)
            .map { Group(bucket: $0.bucket, sessions: $0.items) }
    }
}

extension SessionDateBucket {
    var title: String {
        switch self {
        case .pinned: return String(localized: "sessions.group.pinned")
        case .today: return String(localized: "Today")
        case .yesterday: return String(localized: "Yesterday")
        case .previousWeek: return String(localized: "Previous 7 days")
        case .older: return String(localized: "Older")
        }
    }
}

/// The Archive page's rows and project chips, derived from the runtime's
/// `scope: "archived"` hits (newest `archivedAt` first — never re-sorted).
enum ArchiveCatalog {
    /// Project names present in the hits, first-seen order, one chip each.
    static func projectNames(_ hits: [GlobalSearchHit]) -> [String] {
        var seen = Set<String>()
        return hits.compactMap { $0.projectName?.nilIfEmpty }.filter { seen.insert($0).inserted }
    }

    /// `nil` = "All projects".
    static func filtered(_ hits: [GlobalSearchHit], project: String?) -> [GlobalSearchHit] {
        guard let project else { return hits }
        return hits.filter { $0.projectName == project }
    }

    /// A selection that still names rows on the page (a restored or deleted row drops out).
    static func pruned(_ selection: Set<String>, to hits: [GlobalSearchHit]) -> Set<String> {
        selection.intersection(hits.map(\.id))
    }
}
