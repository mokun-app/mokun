import SwiftUI
import MokunGUIKit

/// The collapsed reason of a failed step that arrived without a `detail`: the first line of its
/// message, summary or subtitle, else a stock sentence.
func turnToolFailureFallback(raw: String?, step: TurnStepSnapshot) -> String {
    for candidate in [raw, step.summary, step.subtitle] {
        let line = candidate?.split(whereSeparator: \.isNewline).first
            .map { $0.trimmingCharacters(in: .whitespaces) }
        if let line, !line.isEmpty, !looksLikeTechnicalDump(line) { return line }
    }
    return String(localized: "Something went wrong.")
}

/// True for text that is a machine payload rather than a sentence: JSON, a stack trace, a minified blob,
/// or mostly identifiers such as a leaked tool name. Decided from structure, never from words, so a prose
/// sentence that mentions a file like `report_builder.py` stays readable.
func looksLikeTechnicalDump(_ text: String) -> Bool {
    let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
    if t.isEmpty { return true }
    if t.hasPrefix("{") { return true }
    if t.hasPrefix("["), let next = t.dropFirst().first(where: { !$0.isWhitespace }), "{[\"".contains(next) {
        return true
    }
    if TechnicalDumpShape.jsonKey.firstMatch(in: t, range: NSRange(t.startIndex..., in: t)) != nil { return true }
    let lines = t.split(whereSeparator: \.isNewline)
    if lines.count >= 3, lines.filter({ $0.trimmingCharacters(in: .whitespaces).hasPrefix("at ") }).count * 2 >= lines.count {
        return true
    }
    let tokens = t.split(whereSeparator: \.isWhitespace)
    if t.count > 200, tokens.count * 20 < t.count { return true }
    let identifiers = tokens.filter { TechnicalDumpShape.isIdentifier($0) }.count
    return identifiers * 5 >= tokens.count * 2
}

private enum TechnicalDumpShape {
    /// A quoted key followed by a colon: the signature of a JSON object, in any language.
    static let jsonKey: NSRegularExpression = {
        guard let regex = try? NSRegularExpression(pattern: #""[^"\s]{1,40}"\s*:"#) else {
            preconditionFailure("technical-dump key pattern")
        }
        return regex
    }()

    /// A snake_case name such as `workspace_edit`: lowercase words joined by underscores, no extension or path.
    static func isIdentifier(_ token: Substring) -> Bool {
        let word = token.trimmingCharacters(in: CharacterSet(charactersIn: ".,:;()\"'`"))
        guard word.contains("_"), let first = word.first, first.isLowercase, first.isASCII else { return false }
        let parts = word.split(separator: "_", omittingEmptySubsequences: false)
        return parts.count >= 2 && parts.allSatisfy { part in
            !part.isEmpty && part.allSatisfy { $0.isASCII && ($0.isLowercase || $0.isNumber) }
        }
    }
}

/// How a rail row sets its facts: the snapshot feeds `RailRowFacts` (one rule for the title, detail,
/// program chips and outcome), plus the monospace rule for paths and hosts.
enum TurnRailRowFacts {
    static func resolve(
        step: TurnStepSnapshot, members: [TurnStepSnapshot], title: String, detail: String?, running: Bool
    ) -> RailRowFacts {
        RailRowFacts.resolve(
            title: title, detail: detail,
            programs: (members.isEmpty ? [step] : members).compactMap(\.program),
            outcome: step.phase == .completed || step.phase == .cancelled ? step.outcome : nil,
            running: running, failed: step.phase == .failed, merged: members.count > 1
        )
    }

    /// A detail that is a file path (the step carries one) or a URL / host reads in the monospace face.
    static func detailIsMonospace(_ detail: String, step: TurnStepSnapshot, members: [TurnStepSnapshot]) -> Bool {
        let sources = members.isEmpty ? [step] : members
        if sources.allSatisfy({ !($0.targetPath ?? "").isEmpty }) { return true }
        return looksLikeUrlOrHost(detail)
    }

    static func looksLikeUrlOrHost(_ text: String) -> Bool {
        let value = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !value.isEmpty, !value.contains(where: \.isWhitespace) else { return false }
        if let url = URL(string: value), let scheme = url.scheme?.lowercased(),
           scheme == "http" || scheme == "https", url.host != nil { return true }
        return value.range(
            of: #"^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(:\d+)?(/\S*)?$"#, options: .regularExpression
        ) != nil
    }

    /// One combined VoiceOver sentence: title, detail, program, outcome.
    static func accessibilityText(title: String, facts: RailRowFacts) -> String {
        ([title] + [facts.detail].compactMap { $0 } + facts.programs + [facts.outcome].compactMap { $0 })
            .joined(separator: ", ")
    }
}

/// The program of a shell row as a small monospace tag; `+N` stands for programs past the cap.
struct TurnProgramTags: View {
    let facts: RailRowFacts

    var body: some View {
        HStack(spacing: CompanionSpace.s4) {
            ForEach(Array(facts.programs.enumerated()), id: \.offset) { _, program in
                Text(program)
                    .companionFont(MokunType.railMono)
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .lineLimit(1)
                    .padding(.horizontal, CompanionSpace.s6)
                    .padding(.vertical, CompanionSpace.s1)
                    .background(
                        RoundedRectangle(cornerRadius: CompanionRadius.badge, style: .continuous)
                            .fill(MokunTheme.inlineCodeFill)
                    )
            }
            if facts.morePrograms > 0 {
                Text("+\(facts.morePrograms)")
                    .companionFont(MokunType.railDetail)
                    .monospacedDigit()
                    .foregroundStyle(MokunTheme.railInk)
            }
        }
        .fixedSize()
    }
}
