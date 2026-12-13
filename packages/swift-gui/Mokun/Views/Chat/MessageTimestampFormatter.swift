import MokunGUIKit
import Foundation

/// Time of day for today's messages, numeric date plus time for older ones — in the
/// UI language's own order and separators (`UiFormattingLocale`), not a fixed pattern.
func formatMessageTimestamp(
    _ epoch: TimeInterval,
    locale: Locale = UiFormattingLocale.current(),
    calendar: Calendar = .current,
    now: Date = Date()
) -> String {
    let date = Date(timeIntervalSince1970: epochSeconds(epoch))
    let style = Date.FormatStyle(
        date: calendar.isDate(date, inSameDayAs: now) ? .omitted : .numeric,
        time: .shortened,
        locale: locale,
        calendar: calendar,
        timeZone: calendar.timeZone
    )
    return date.formatted(style)
}

func durationString(from start: TimeInterval, to end: TimeInterval) -> String? {
    let diff = epochSeconds(end) - epochSeconds(start)
    guard diff > 1 else { return nil }
    return elapsedLabel(seconds: Int(diff.rounded()))
}

