import Foundation

/// Terminal run notice (Mac + Companion): why the last turn failed or stopped,
/// from the broadcast `generationPhase` + `generationNotice` scalars.
///
/// The runtime already humanizes provider failures as `Title: detail`; this
/// splits that shape (same bounds as the Mac `splitHumanProviderNotice`) and
/// never re-derives a cause from raw bodies.
public struct GenerationNoticePresentation: Equatable, Sendable {
    public enum Kind: Equatable, Sendable {
        case failed
        case stopped
    }

    public let kind: Kind
    public let title: String
    public let detail: String?

    /// Nil unless the run is idle in the `failed` or `stopped` phase.
    public init?(phase: String?, notice: String?, generating: Bool) {
        guard !generating else { return nil }
        switch phase {
        case "failed": kind = .failed
        case "stopped": kind = .stopped
        default: return nil
        }
        let text = (notice ?? "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: #"^Error:\s*"#, with: "", options: [.regularExpression, .caseInsensitive])
        let fallbackTitle = kind == .failed
            ? String(localized: "Response failed", bundle: .module)
            : String(localized: "Stopped", bundle: .module)
        if text.isEmpty {
            title = fallbackTitle
            detail = nil
        } else if let split = Self.splitTitle(text) {
            title = split.title
            detail = split.detail
        } else if kind == .stopped, Self.displayWidth(text) <= Self.maxTitleWidth {
            // A short stop notice is its own title, in whatever language the runtime wrote it.
            title = text
            detail = nil
        } else {
            title = fallbackTitle
            detail = text
        }
    }

    /// Bounds of a title in Latin-letter units: a shorter one is an interjection,
    /// a longer one a sentence that stays the detail.
    /// @provenance design
    static let minTitleWidth = 4
    /// @provenance design
    static let maxTitleWidth = 48

    /// `Title: detail` when the title is short prose (not a URL or JSON dump).
    /// The runtime writes the colon of the display language: `: ` (French with
    /// a narrow no-break space before it, trimmed away) or the full-width
    /// `：` of Chinese and Japanese, which takes no space after it.
    public static func splitTitle(_ text: String) -> (title: String, detail: String)? {
        let looksLikeJson = text.contains("{") && (text.contains("\"") || text.contains("'"))
        guard !looksLikeJson else { return nil }
        let colon = [text.range(of: ": "), text.range(of: "：")]
            .compactMap { $0 }
            .min { $0.lowerBound < $1.lowerBound }
        guard let colon else { return nil }
        let title = String(text[..<colon.lowerBound]).trimmingCharacters(in: .whitespacesAndNewlines)
        let detail = String(text[colon.upperBound...]).trimmingCharacters(in: .whitespacesAndNewlines)
        guard (minTitleWidth...maxTitleWidth).contains(displayWidth(title)), !title.contains("://"), !detail.isEmpty,
              !title.contains("\n") else { return nil }
        return (title, detail)
    }

    /// Width in Latin-letter units: a CJK ideograph, kana, hangul or
    /// full-width form counts two, so `额度已用完` measures like a five-letter
    /// word doubled rather than failing a Latin length bound.
    static func displayWidth(_ text: String) -> Int {
        text.unicodeScalars.reduce(0) { width, scalar in
            let value = scalar.value
            let wide = scalar.properties.isIdeographic
                || (0x3040...0x30FF).contains(value)
                || (0xAC00...0xD7AF).contains(value)
                || (0xFF01...0xFF60).contains(value)
            return width + (wide ? 2 : 1)
        }
    }
}
