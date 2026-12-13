import Foundation

/// The UI language this app draws its own chrome in, sent to the runtime so
/// its display text (step labels, notices, stop lines) arrives in the same
/// language (`contracts/ui-locale.json`). It is the localization the bundle
/// actually resolved — never the OS language — so runtime text never mixes
/// into a differently-languaged UI: a language reaches the runtime only once
/// the app ships a catalog for it.
public enum UiLocaleHeader {
    public static let name = "X-Mokun-Ui-Locale"

    /// `en`, `de`, `zh-Hans` … — the bundle's first resolved localization.
    public static func value(bundle: Bundle = .main) -> String {
        bundle.preferredLocalizations.first ?? "en"
    }

    /// Adds the header to every request and WebSocket upgrade of a session
    /// built from `config`.
    public static func apply(to config: URLSessionConfiguration, bundle: Bundle = .main) {
        var headers = config.httpAdditionalHeaders ?? [:]
        headers[name] = value(bundle: bundle)
        config.httpAdditionalHeaders = headers
    }
}
