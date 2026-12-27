import MokunGUIKit
import Foundation

enum ChatCitationFormatter {
    static func plainText(from markdown: String, citations: [MessageCitation]) -> String {
        var result = markdown
        if let regex = superscriptLinkRegex {
            let ns = result as NSString
            let matches = regex.matches(in: result, range: NSRange(location: 0, length: ns.length)).reversed()
            for match in matches {
                guard match.numberOfRanges > 1,
                      let whole = Range(match.range(at: 0), in: result),
                      let label = Range(match.range(at: 1), in: result) else {
                    continue
                }
                result.replaceSubrange(whole, with: String(result[label]))
            }
        }
        guard !citations.isEmpty else { return result }
        let sourceLines = citations.enumerated().map { index, citation in
            "[\(index + 1)] \(citation.url)"
        }
        return result + "\n\nSources\n" + sourceLines.joined(separator: "\n")
    }

    private static let superscriptLinkRegex = try? NSRegularExpression(
        pattern: #"\[([⁰¹²³⁴⁵⁶⁷⁸⁹]+)\]\(<[^>]+>\)"#
    )
}
