import MokunGUIKit
import Foundation

/// Elapsed run time as `42s`, `3m 5s`, `1h 2m` — the unit letters and spacing
/// follow the UI language, never a hand-rolled pattern. Negative input reads as zero.
func elapsedLabel(seconds: Int, locale: Locale = UiFormattingLocale.current()) -> String {
    Duration.seconds(max(0, seconds)).formatted(
        .units(allowed: [.hours, .minutes, .seconds], width: .narrow, maximumUnitCount: 2)
            .locale(locale)
    )
}

/// Epoch stamps arrive in seconds or milliseconds; anything past this is milliseconds.
func epochSeconds(_ stamp: TimeInterval) -> TimeInterval {
    stamp > 1_000_000_000_000 ? stamp / 1000 : stamp
}
