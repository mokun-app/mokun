// DesignGeneratingSourceLines.swift
// The last lines of the page source as the generating stage's code panel
// shows them. The runtime sends only the end of the source, so the number
// of the last line is estimated from how much of it has been streamed
// unless the caller keeps count (`DesignGeneratingSourceFlow`).

import Foundation

enum DesignGeneratingSourceLines {
    struct Line: Identifiable, Equatable {
        /// Text plus how often that text came before in the window: stable while the window slides.
        let id: String
        let number: Int
        let text: String
        /// Where the line starts in the tail, in characters.
        let startOffset: Int
    }

    static let maxLineLength = 160

    static func visible(tail: String, chars: Int, limit: Int, lastNumber: Int? = nil) -> [Line] {
        guard limit > 0, !tail.isEmpty else { return [] }
        var lines = tail.split(separator: "\n", omittingEmptySubsequences: false).map(String.init)
        var offsets: [Int] = []
        var cursor = 0
        for line in lines {
            offsets.append(cursor)
            cursor += line.count + 1
        }
        let isWholeSource = chars <= tail.count
        if !isWholeSource, lines.count > 1 {
            lines.removeFirst()
            offsets.removeFirst()
        }
        let average = max(1, Double(tail.count) / Double(max(1, lines.count)))
        let last = lastNumber ?? (isWholeSource ? lines.count : max(lines.count, Int((Double(chars) / average).rounded())))
        let firstNumber = last - lines.count + 1
        var seen: [String: Int] = [:]
        let all = lines.enumerated().map { position, raw -> Line in
            let text = String(raw.replacingOccurrences(of: "\t", with: "  ").prefix(maxLineLength))
            seen[text, default: 0] += 1
            return Line(id: "\(text)#\(seen[text] ?? 0)", number: firstNumber + position, text: text, startOffset: offsets[position])
        }
        return Array(all.suffix(limit))
    }
}
