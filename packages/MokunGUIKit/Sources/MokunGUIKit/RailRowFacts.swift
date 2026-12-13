import Foundation

/// What one collapsed tool-rail row prints besides its title (`contracts/rail-row-facts.json`):
/// a row says each fact once.
public struct RailRowFacts: Hashable, Sendable {
    public static let maxPrograms = 3

    public let detail: String?
    public let programs: [String]
    public let morePrograms: Int
    public let outcome: String?

    public init(detail: String?, programs: [String], morePrograms: Int, outcome: String?) {
        self.detail = detail
        self.programs = programs
        self.morePrograms = morePrograms
        self.outcome = outcome
    }

    public static func resolve(
        title: String, detail: String?, programs: [String], outcome: String?,
        running: Bool, failed: Bool, merged: Bool, maxPrograms: Int = RailRowFacts.maxPrograms
    ) -> RailRowFacts {
        let titleKey = normalized(title)
        let keptDetail = normalized(detail ?? "").isEmpty || titleKey.contains(normalized(detail ?? ""))
            ? nil : detail?.trimmingCharacters(in: .whitespacesAndNewlines)
        let detailKey = keptDetail.map(normalized) ?? ""

        var words = Set(wordSet(titleKey))
        words.formUnion(wordSet(detailKey))
        var seen = Set<String>()
        var distinct: [String] = []
        for program in programs {
            let trimmed = program.trimmingCharacters(in: .whitespacesAndNewlines)
            let key = normalized(trimmed)
            guard !key.isEmpty, !words.contains(key), seen.insert(key).inserted else { continue }
            distinct.append(trimmed)
        }

        var keptOutcome: String?
        let outcomeText = outcome?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if !running, !failed, !merged, !outcomeText.isEmpty {
            let key = normalized(outcomeText)
            if !titleKey.contains(key), !detailKey.contains(key) { keptOutcome = outcomeText }
        }
        return RailRowFacts(
            detail: keptDetail, programs: Array(distinct.prefix(maxPrograms)),
            morePrograms: max(0, distinct.count - maxPrograms), outcome: keptOutcome
        )
    }

    /// Case-insensitive, whitespace-collapsed.
    private static func normalized(_ text: String) -> String {
        text.lowercased().split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }

    /// Maximal runs of letters, digits, `.`, `_` and `-`.
    private static func wordSet(_ text: String) -> [String] {
        text.split(whereSeparator: { !($0.isLetter || $0.isNumber || $0 == "." || $0 == "_" || $0 == "-") })
            .map(String.init)
    }
}
