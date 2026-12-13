import Foundation

/// The images of a markdown paragraph: `![alt](src "title")`, also wrapped in
/// a link (`[![alt](src)](href)`), split out of the prose around them so a
/// client draws each one as its own block.
public enum MarkdownProseMedia {
    public enum Segment: Equatable, Sendable {
        case text(String)
        case image(alt: String, url: String)
    }

    private static let imageRegex = try? NSRegularExpression(
        pattern: #"(?:\[(?=!\[))?!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)(?:\]\([^)\s]*\))?"#
    )

    /// The paragraph as text and image segments in source order; one text segment when it has no image.
    public static func split(_ text: String) -> [Segment] {
        guard text.contains("!["), let regex = imageRegex else { return [.text(text)] }
        let ns = text as NSString
        let matches = regex.matches(in: text, range: NSRange(location: 0, length: ns.length))
        guard !matches.isEmpty else { return [.text(text)] }

        var result: [Segment] = []
        var cursor = 0
        for match in matches {
            if match.range.location > cursor {
                result.append(.text(ns.substring(with: NSRange(location: cursor, length: match.range.location - cursor))))
            }
            let alt = match.range(at: 1).location == NSNotFound ? "" : ns.substring(with: match.range(at: 1))
            let url = match.range(at: 2).location == NSNotFound ? "" : ns.substring(with: match.range(at: 2))
            result.append(.image(alt: alt, url: url))
            cursor = match.range.location + match.range.length
        }
        if cursor < ns.length {
            result.append(.text(ns.substring(from: cursor)))
        }
        return result
    }
}
