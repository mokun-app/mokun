import Foundation

/// The finished words of a failure notice: the part of its `noticeArgs` a client shows as it is.
public struct FailureNoticeArgs: Codable, Hashable, Sendable {
    public var title: String?
    public var summary: String?
    /// The runtime's `FailureIcon`: `alert` | `offline` | `unloaded`.
    public var icon: String?

    public init(title: String? = nil, summary: String? = nil, icon: String? = nil) {
        self.title = title
        self.summary = summary
        self.icon = icon
    }

    /// Other notice kinds share the object, so a value of another type reads as absent.
    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        title = try? container.decodeIfPresent(String.self, forKey: .title)
        summary = try? container.decodeIfPresent(String.self, forKey: .summary)
        icon = try? container.decodeIfPresent(String.self, forKey: .icon)
    }
}

/// A transcript row that reports a failure.
public struct FailureNoticeRow: Equatable, Sendable {
    public var text: String?
    public var args: FailureNoticeArgs?

    /// `NoticeKind` values (runtime `contracts/notice-types.ts`) that report a failure.
    static let kinds: Set<String> = ["run_failed", "start_failed", "compaction_failed", "mcp_prompt_failed"]

    /// Nil for every other row.
    public init?(noticeKind: String?, text: String?, args: FailureNoticeArgs?) {
        guard let noticeKind, Self.kinds.contains(noticeKind) else { return nil }
        self.text = text
        self.args = args
    }

    /// The newest failure row after the last user message.
    public static func ofTurn<Message>(
        _ messages: [Message], isUser: (Message) -> Bool, row: (Message) -> FailureNoticeRow?
    ) -> FailureNoticeRow? {
        let turn = messages.suffix(from: messages.lastIndex(where: isUser) ?? messages.startIndex)
        return turn.reversed().lazy.compactMap(row).first
    }
}

/// Terminal run notice: why the last turn failed or stopped, from the failure row of the turn or the
/// broadcast `generationPhase` + `generationNotice` scalars.
///
/// The runtime finishes a failure's title and summary on its row; `init` splits a `Title: detail`
/// scalar (`contracts/run-presentation.json`) and never re-derives a cause from raw bodies.
public struct GenerationNoticePresentation: Equatable, Sendable {
    public enum Kind: Equatable, Sendable {
        case failed
        case stopped
    }

    public let kind: Kind
    public let title: String
    public let detail: String?
    /// SF Symbol of the card.
    public let symbolName: String

    /// What a client shows: a failed run reads its row's title, summary and icon as they are, and
    /// without them the row's text or else the notice, unsplit. A stopped run reads its notice.
    public static func live(
        phase: String?, notice: String?, generating: Bool, row: FailureNoticeRow?
    ) -> GenerationNoticePresentation? {
        guard let scalar = GenerationNoticePresentation(phase: phase, notice: notice, generating: generating) else {
            return nil
        }
        guard scalar.kind == .failed else { return scalar }
        if let title = row?.args?.title, !title.isEmpty {
            return GenerationNoticePresentation(
                failureTitle: title, detail: row?.args?.summary, icon: row?.args?.icon)
        }
        let text = [row?.text, notice]
            .compactMap { $0?.trimmingCharacters(in: .whitespacesAndNewlines) }
            .first { !$0.isEmpty }
        return GenerationNoticePresentation(
            failureTitle: text ?? String(localized: "Response failed", bundle: .module), detail: nil, icon: nil)
    }

    private init(failureTitle: String, detail: String?, icon: String?) {
        kind = .failed
        title = failureTitle
        self.detail = detail?.isEmpty == true ? nil : detail
        symbolName = Self.failureSymbol(icon)
    }

    private static func failureSymbol(_ icon: String?) -> String {
        switch icon {
        case "offline": "wifi.exclamationmark"
        case "unloaded": "bolt.slash"
        default: "exclamationmark.circle"
        }
    }

    /// Nil unless the run is idle in the `failed` or `stopped` phase.
    public init?(phase: String?, notice: String?, generating: Bool) {
        guard !generating else { return nil }
        switch phase {
        case "failed": kind = .failed
        case "stopped": kind = .stopped
        default: return nil
        }
        symbolName = kind == .failed ? Self.failureSymbol(nil) : "stop.circle"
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
