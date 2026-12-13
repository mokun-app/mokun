// App/MokunRelativeAge.swift
// How long ago something happened, as the short coarse reading Settings and
// the memory list share: the largest whole unit among minutes, hours, days.

import Foundation

enum MokunRelativeAge {
    enum Style {
        /// "just now", "5m ago", "3h ago", "2d ago".
        case sentence
        /// "now", "5m", "3h", "2d" for rows that keep the room for a title.
        case compact
    }

    static func text(sinceMilliseconds ms: Double, now: Date = Date(), style: Style = .sentence) -> String {
        text(since: Date(timeIntervalSince1970: ms / 1000), now: now, style: style)
    }

    static func text(since date: Date, now: Date = Date(), style: Style = .sentence) -> String {
        let diff = now.timeIntervalSince(date)
        switch (style, diff) {
        case (.sentence, ..<60): return String(localized: "just now")
        case (.sentence, ..<3600): return String(localized: "\(Int(diff / 60))m ago")
        case (.sentence, ..<86400): return String(localized: "\(Int(diff / 3600))h ago")
        case (.sentence, _): return String(localized: "\(Int(diff / 86400))d ago")
        case (.compact, ..<60): return String(localized: "now", comment: "Memory age: just now")
        case (.compact, ..<3600): return String(localized: "\(Int(diff / 60))m", comment: "Memory age in minutes, abbreviated")
        case (.compact, ..<86400): return String(localized: "\(Int(diff / 3600))h", comment: "Memory age in hours, abbreviated")
        case (.compact, _): return String(localized: "\(Int(diff / 86400))d", comment: "Memory age in days, abbreviated")
        }
    }
}
