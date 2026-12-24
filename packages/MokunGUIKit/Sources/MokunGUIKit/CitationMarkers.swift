import Foundation

/// An answer's citation markers as links (Mac + Companion). The runtime writes each marker as the
/// turn-wide `[n]` and carries the sources it indexes on the answer (`StoreMessage.citations`), so
/// source `n` is `urls[n - 1]`. A marker becomes `[n](<url>)`, which the renderers paint as a chip.
public enum CitationMarkers {
    /// A standalone `[n]` / `[Sn]` (1–99): not after a word character or `[`, not already a link.
    public static let pattern = #"(?<![\w\[])\[(?:S)?([1-9][0-9]?)\](?!\()"#

    // Compiled once: the timeline formats every assistant message per delta.
    public static let regex = try? NSRegularExpression(pattern: pattern)

    public static func link(number: Int, url: String) -> String { "[\(number)](<\(url)>)" }

    /// Every marker whose source has a URL becomes its link; the rest stay as written. A `nil` URL is a
    /// source the reader cannot open (a Mac file seen from the phone). Fenced blocks and inline code
    /// spans keep their text.
    public static func linked(_ text: String, urls: [String?]) -> String {
        guard regex != nil, !urls.isEmpty, text.contains("[") else { return text }
        var open: MarkdownFence?
        return text.components(separatedBy: "\n").map { line -> String in
            let trimmed = line.drop { $0 == " " }
            if let opening = open {
                if MarkdownFence(trimmed)?.closes(opening) == true { open = nil }
                return line
            }
            if let fence = MarkdownFence.opening(trimmed) {
                open = fence
                return line
            }
            return line.components(separatedBy: "`").enumerated()
                .map { index, part in index.isMultiple(of: 2) ? linkedProse(part, urls: urls) : part }
                .joined(separator: "`")
        }.joined(separator: "\n")
    }

    private static func linkedProse(_ text: String, urls: [String?]) -> String {
        guard let regex, text.contains("[") else { return text }
        let matches = regex.matches(in: text, range: NSRange(text.startIndex..., in: text))
        var output = text
        for match in matches.reversed() {
            guard let markerRange = Range(match.range, in: output),
                  let numberRange = Range(match.range(at: 1), in: text),
                  let number = Int(text[numberRange]),
                  number <= urls.count,
                  let url = urls[number - 1] else { continue }
            output.replaceSubrange(markerRange, with: link(number: number, url: url))
        }
        return output
    }
}
