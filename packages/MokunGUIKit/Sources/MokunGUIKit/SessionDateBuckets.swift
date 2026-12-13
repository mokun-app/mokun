import Foundation

/// The chat list's date groups: Pinned, then local calendar days of the last update. Pure — callers
/// inject `now` and the calendar and keep their own row type; the runtime's order inside a group is kept.
public enum SessionDateBucket: Int, CaseIterable, Hashable, Sendable {
    case pinned
    case today
    case yesterday
    case previousWeek
    case older

    /// Calendar days between `updated` and `now`: 0 today, 1 yesterday. A future timestamp (clock
    /// skew) counts as today.
    public static func bucket(pinned: Bool, updated: Date, now: Date, calendar: Calendar) -> SessionDateBucket {
        if pinned { return .pinned }
        let days = calendar.dateComponents(
            [.day],
            from: calendar.startOfDay(for: updated),
            to: calendar.startOfDay(for: now)
        ).day ?? 0
        switch days {
        case ..<1: return .today
        case 1: return .yesterday
        case 2...7: return .previousWeek
        default: return .older
        }
    }

    /// Non-empty groups in bucket order; each keeps the order of `items`.
    public static func groups<Item>(
        _ items: [Item],
        now: Date = Date(),
        calendar: Calendar = .current,
        isPinned: (Item) -> Bool,
        updated: (Item) -> Date
    ) -> [(bucket: SessionDateBucket, items: [Item])] {
        let byBucket = Dictionary(grouping: items) {
            bucket(pinned: isPinned($0), updated: updated($0), now: now, calendar: calendar)
        }
        return allCases.compactMap { bucket in byBucket[bucket].map { (bucket, $0) } }
    }
}
