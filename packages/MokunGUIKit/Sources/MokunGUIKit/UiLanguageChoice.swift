import Foundation

/// The UI language picked in Settings › Appearance. It is the app's own
/// `AppleLanguages` — the same per-app setting macOS writes from System
/// Settings › Language & Region › Applications — so the bundle resolves it at
/// the next launch and `UiLocaleHeader` follows without a second owner.
/// `system` leaves the OS language order in charge.
public enum UiLanguageChoice {
    public static let system = "system"
    static let defaultsKey = "AppleLanguages"

    /// The bundle's catalog languages (no `Base`), development language first.
    public static func shippedLocalizations(bundle: Bundle = .main) -> [String] {
        let development = bundle.developmentLocalization ?? "en"
        let others = bundle.localizations.filter { $0 != "Base" && $0 != development }.sorted()
        return [development] + others
    }

    /// The pick stored in the app's own defaults domain — never the global
    /// language list, which `UserDefaults.standard` would fall back to.
    public static func current(defaults: UserDefaults = .standard, bundle: Bundle = .main) -> String {
        let domain = bundle.bundleIdentifier.flatMap { defaults.persistentDomain(forName: $0) }
        return choice(appDomain: domain, shipped: shippedLocalizations(bundle: bundle))
    }

    static func choice(appDomain: [String: Any]?, shipped: [String]) -> String {
        guard let first = (appDomain?[defaultsKey] as? [String])?.first else { return system }
        if shipped.contains(first) { return first }
        // `de-DE`, `zh-Hans-CN` … (what System Settings writes) → the catalog it resolves to.
        let resolved = Bundle.preferredLocalizations(from: shipped, forPreferences: [first]).first
        return resolved.map { shipped.contains($0) ? $0 : system } ?? system
    }

    public static func store(_ choice: String, defaults: UserDefaults = .standard) {
        if choice == system {
            defaults.removeObject(forKey: defaultsKey)
        } else {
            defaults.set([choice], forKey: defaultsKey)
        }
    }

    /// A language's name in that language ("Deutsch", "日本語"), so a user finds
    /// their own language from any UI language. From CLDR, never a word table.
    public static func endonym(_ identifier: String) -> String {
        let locale = Locale(identifier: identifier)
        guard let name = locale.localizedString(forIdentifier: identifier), let head = name.first else {
            return identifier
        }
        return String(head).uppercased(with: locale) + name.dropFirst()
    }
}
