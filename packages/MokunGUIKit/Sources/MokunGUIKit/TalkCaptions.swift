import Foundation

/// The answer as the talk screen shows it: paragraphs, and the stretch of them being spoken. Offsets
/// are UTF-16, as the runtime counts them (`textStart` / `textEnd` of a chunk).
public enum TalkCaptions {
    /// A paragraph of the answer: its own text and where it sits in the whole.
    public struct Paragraph: Equatable, Identifiable, Sendable {
        public let id: Int
        public let range: Range<Int>
        public let text: String
    }

    /// The answer split only at its own line breaks; blank stretches vanish.
    public static func paragraphs(of text: String) -> [Paragraph] {
        let units = Array(text.utf16)
        var result: [Paragraph] = []
        var start = 0
        func close(at end: Int) {
            var from = start
            var to = end
            while from < to, isSpace(units[from]) { from += 1 }
            while to > from, isSpace(units[to - 1]) { to -= 1 }
            if to > from {
                result.append(Paragraph(id: result.count, range: from..<to, text: String(decoding: units[from..<to], as: UTF16.self)))
            }
            start = end + 1
        }
        for (index, unit) in units.enumerated() where unit == 0x0A || unit == 0x0D { close(at: index) }
        close(at: units.count)
        return result
    }

    private static func isSpace(_ unit: UInt16) -> Bool {
        Unicode.Scalar(unit)?.properties.isWhitespace ?? false
    }

    /// `offset` moved forward to the end of the word it falls in, so a cut never splits a word.
    public static func wordEnd(_ offset: Int, in units: [UInt16]) -> Int {
        var cut = min(max(0, offset), units.count)
        guard cut > 0, cut < units.count, !isSpace(units[cut - 1]) else { return cut }
        while cut < units.count, !isSpace(units[cut]) { cut += 1 }
        return cut
    }

    /// The stretch being spoken: from the end of the last fully heard chunk to the end of the first one
    /// the heard mark has not passed (the text no chunk covers yet counts as the last chunk). Both ends
    /// sit on word ends. Nil once everything is heard.
    public static func currentSpan(text: String, boundaries: [Int], heardEnd: Int) -> Range<Int>? {
        let units = Array(text.utf16)
        let ends = boundaries.sorted().filter { $0 > 0 && $0 < units.count } + [units.count]
        guard let index = ends.firstIndex(where: { $0 > heardEnd }) else { return nil }
        let from = index == 0 ? 0 : wordEnd(ends[index - 1], in: units)
        let to = wordEnd(ends[index], in: units)
        return from < to ? from..<to : nil
    }

    /// `paragraph` cut into the part before `from`, the part up to `to` and the rest (absolute offsets).
    public static func split(_ paragraph: Paragraph, from: Int, to: Int) -> (before: String, within: String, after: String) {
        let units = Array(paragraph.text.utf16)
        let low = min(max(from - paragraph.range.lowerBound, 0), units.count)
        let high = min(max(to - paragraph.range.lowerBound, low), units.count)
        func piece(_ range: Range<Int>) -> String { String(decoding: units[range], as: UTF16.self) }
        return (piece(0..<low), piece(low..<high), piece(high..<units.count))
    }

    /// The paragraph the span starts in.
    public static func paragraph(containing offset: Int, in paragraphs: [Paragraph]) -> Int? {
        paragraphs.first { $0.range.upperBound > offset }?.id
    }
}
