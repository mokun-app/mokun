import Foundation

/// The locale dates and numbers are shown in: the UI language the bundle
/// resolved (`UiLocaleHeader`) with the OS region, so a German UI on a US Mac
/// reads `19.10.26` while the region still picks the calendar and units. The
/// language is never a hardcoded `en_US`/`de_DE`.
public enum UiFormattingLocale {
    public static func current(
        uiLanguage: String = UiLocaleHeader.value(),
        system: Locale = .current
    ) -> Locale {
        var components = Locale.Components(identifier: uiLanguage)
        if let region = system.region {
            components.region = region
        }
        return Locale(components: components)
    }
}
