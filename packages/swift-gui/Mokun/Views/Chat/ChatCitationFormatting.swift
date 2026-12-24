import MokunGUIKit
import Foundation

enum ChatCitationFormatter {
    static func markdownWithInlineCitations(
        _ input: String,
        citations: [MessageCitation]
    ) -> String {
        guard !citations.isEmpty else { return stripOrphanCitationMarkers(from: input) }
        let normalized = collapseMalformedCitationLinks(in: input)
        let linked: String
        if containsProcessedCitationLinks(in: normalized, citations: citations) {
            linked = normalized
        } else if containsValidCitationMarkers(in: normalized, citations: citations) {
            linked = applyExplicitCitationLinks(to: normalized, citations: citations)
        } else {
            linked = autoInsertCitationLinks(to: normalized, citations: citations)
        }
        return replaceBareSourceUrls(in: linked, citations: citations)
    }

    static func applyExplicitCitationLinks(
        to input: String,
        citations: [MessageCitation]
    ) -> String {
        guard !citations.isEmpty else { return input }
        return mapOutsideCode(input) { replaceCitationMarkers(in: $0, citations: citations) }
    }

    /// Code is never citation text: fenced blocks pass through untouched, and so does every
    /// inline code span (closed by a backtick run of the same length). `transform` sees only
    /// the remaining prose pieces, in order.
    static func mapOutsideCode(_ input: String, _ transform: (String) -> String) -> String {
        codeSegments(in: input).map { $0.isCode ? $0.text : transform($0.text) }.joined()
    }

    private static func codeSegments(in input: String) -> [(text: String, isCode: Bool)] {
        guard input.contains("`") || input.contains("~~~") else { return [(input, false)] }
        let lines = input.components(separatedBy: "\n")
        var segments: [(text: String, isCode: Bool)] = []
        var prose: [String] = []
        func flushProse() {
            guard !prose.isEmpty else { return }
            segments.append(contentsOf: inlineCodeSegments(in: prose.joined(separator: "\n")))
            prose = []
        }
        var index = 0
        while index < lines.count {
            guard let open = MarkdownText.fenceRun(in: lines[index], maxIndent: MarkdownText.fenceIndentLimit),
                  !(open.marker == "`" && open.info.contains("`")) else {
                prose.append(lines[index])
                index += 1
                continue
            }
            let close = MarkdownText.closingFenceIndex(lines: lines, after: index, open: (open.marker, open.length))
                ?? (lines.count - 1)
            // The newline that ends the preceding prose line belongs to that prose.
            if !prose.isEmpty { prose[prose.count - 1] += "\n" }
            flushProse()
            let fenced = lines[index...close].joined(separator: "\n")
            segments.append((close < lines.count - 1 ? fenced + "\n" : fenced, true))
            index = close + 1
        }
        flushProse()
        return segments
    }

    private static func inlineCodeSegments(in text: String) -> [(text: String, isCode: Bool)] {
        let scalars = Array(text.unicodeScalars)
        var segments: [(text: String, isCode: Bool)] = []
        var plainStart = 0
        var cursor = 0
        func slice(_ from: Int, _ to: Int) -> String {
            var view = String.UnicodeScalarView()
            view.append(contentsOf: scalars[from..<to])
            return String(view)
        }
        func runLength(at start: Int) -> Int {
            var end = start
            while end < scalars.count, scalars[end] == "`" { end += 1 }
            return end - start
        }
        while cursor < scalars.count {
            guard scalars[cursor] == "`" else { cursor += 1; continue }
            let openLength = runLength(at: cursor)
            var search = cursor + openLength
            var closeEnd: Int?
            while search < scalars.count {
                guard scalars[search] == "`" else { search += 1; continue }
                let length = runLength(at: search)
                if length == openLength { closeEnd = search + length; break }
                search += length
            }
            guard let closeEnd else { cursor += openLength; continue }
            if cursor > plainStart { segments.append((slice(plainStart, cursor), false)) }
            segments.append((slice(cursor, closeEnd), true))
            cursor = closeEnd
            plainStart = closeEnd
        }
        if plainStart < scalars.count { segments.append((slice(plainStart, scalars.count), false)) }
        return segments
    }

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

    private static func stripOrphanCitationMarkers(from input: String) -> String {
        mapOutsideCode(input, removeCitationMarkers)
    }

    private static func removeCitationMarkers(in input: String) -> String {
        guard let markerRegex = citationMarkerRegex else {
            return input
        }
        let ns = input as NSString
        var output = markerRegex.stringByReplacingMatches(
            in: input,
            range: NSRange(location: 0, length: ns.length),
            withTemplate: ""
        )
        if let spaceRegex = spaceBeforePunctuationRegex {
            let nsOutput = output as NSString
            output = spaceRegex.stringByReplacingMatches(
                in: output,
                range: NSRange(location: 0, length: nsOutput.length),
                withTemplate: "$1"
            )
        }
        return output
    }

    private static func containsValidCitationMarkers(in input: String, citations: [MessageCitation]) -> Bool {
        codeSegments(in: input).contains { !$0.isCode && hasValidCitationMarker(in: $0.text, citations: citations) }
    }

    private static func hasValidCitationMarker(in input: String, citations: [MessageCitation]) -> Bool {
        guard let regex = citationMarkerRegex else {
            return false
        }
        let ns = input as NSString
        let matches = regex.matches(in: input, range: NSRange(location: 0, length: ns.length))
        return matches.contains { match in
            guard match.numberOfRanges > 1,
                  let numberRange = Range(match.range(at: 1), in: input),
                  let number = Int(input[numberRange]) else {
                return false
            }
            return number >= 1 && number <= citations.count
        }
    }

    private static func autoInsertCitationLinks(to input: String, citations: [MessageCitation]) -> String {
        var lines = input.components(separatedBy: "\n")
        guard !lines.isEmpty else { return input }

        let originalLines = lines
        let annotatableLines = rankedCitationLineCandidates(in: originalLines)
        guard !annotatableLines.isEmpty else { return input }

        let limit = Swift.min(citations.count, 8)
        var citedSources = Set<Int>()
        var citedLines = Set<Int>()

        let tokensBySource = distinctiveCitationTokens(for: Array(citations.prefix(limit)))
        for sourceIndex in 0..<limit {
            let tokens = tokensBySource[sourceIndex]
            guard !tokens.isEmpty,
                  let lineIndex = bestCitationLineIndex(
                    for: tokens,
                    in: originalLines,
                    candidates: annotatableLines,
                    usedLines: citedLines
                  ) else {
                continue
            }
            appendCitationLink(sourceIndex: sourceIndex, citation: citations[sourceIndex], to: &lines[lineIndex])
            citedSources.insert(sourceIndex)
            citedLines.insert(lineIndex)
        }

        if !citedSources.isEmpty {
            return lines.joined(separator: "\n")
        }

        var nextSource = 0
        for lineIndex in annotatableLines {
            guard nextSource < limit else { break }
            appendCitationLink(sourceIndex: nextSource, citation: citations[nextSource], to: &lines[lineIndex])
            nextSource += 1
        }
        return lines.joined(separator: "\n")
    }

    private static func appendCitationLink(sourceIndex: Int, citation: MessageCitation, to line: inout String) {
        let link = citationMarkdownLink(number: sourceIndex + 1, url: citation.url)
        let trimmed = line.trimmingCharacters(in: .whitespaces)
        guard !trimmed.contains("](<\(citation.url)>)") else { return }
        if line.hasSuffix("  ") {
            line = String(line.dropLast(2)) + " \(link)  "
        } else {
            line += " \(link)"
        }
    }

    /// Plain digits — InlineMarkdown replaces these link runs with round accent chips.
    private static func citationMarkdownLink(number: Int, url: String) -> String {
        CitationMarkers.link(number: number, url: url)
    }

    private static func annotatableLineIndexes(in lines: [String]) -> [Int] {
        var indexes: [Int] = []
        var index = 0
        while index < lines.count {
            if let open = MarkdownText.fenceRun(in: lines[index], maxIndent: MarkdownText.fenceIndentLimit),
               !(open.marker == "`" && open.info.contains("`")) {
                let close = MarkdownText.closingFenceIndex(lines: lines, after: index, open: (open.marker, open.length))
                index = (close ?? lines.count - 1) + 1
                continue
            }
            if isAnnotatableCitationLine(lines[index].trimmingCharacters(in: .whitespaces)) {
                indexes.append(index)
            }
            index += 1
        }
        return indexes
    }

    private static func isAnnotatableCitationLine(_ trimmed: String) -> Bool {
        guard trimmed.count >= 24 else { return false }
        if trimmed.hasPrefix("#") { return false }
        if trimmed.hasPrefix("|") { return false }
        if trimmed.hasPrefix("![") { return false }
        if trimmed.hasPrefix("<") && trimmed.hasSuffix(">") { return false }
        if trimmed.localizedCaseInsensitiveCompare("sources") == .orderedSame { return false }
        if isIntroHeaderLine(trimmed) { return false }
        return true
    }

    private static func rankedCitationLineCandidates(in lines: [String]) -> [Int] {
        let annotatable = annotatableLineIndexes(in: lines)
        let numbered = annotatable.filter { isNumberedListLine(lines[$0]) }
        let body = annotatable.filter { !isNumberedListLine(lines[$0]) }
        return numbered + body
    }

    private static func isNumberedListLine(_ line: String) -> Bool {
        MarkdownText.numberedListPrefix(line.trimmingCharacters(in: .whitespaces)) != nil
    }

    private static func isIntroHeaderLine(_ trimmed: String) -> Bool {
        trimmed.hasSuffix(":") && !trimmed.contains(".")
    }

    private static func bestCitationLineIndex(
        for tokens: [String],
        in lines: [String],
        candidates: [Int],
        usedLines: Set<Int>
    ) -> Int? {
        var best: (index: Int, score: Int)?
        for index in candidates where !usedLines.contains(index) {
            let haystack = normalizedCitationSearchText(lines[index])
            let score = tokens.reduce(0) { partial, token in
                guard haystack.contains(token) else { return partial }
                return partial + Swift.max(6, Swift.min(token.count, 24))
            }
            guard score >= 8 else { continue }
            if best == nil || score > best!.score {
                best = (index, score)
            }
        }
        return best?.index
    }

    /// Match tokens per citation, minus any token two sources share: a word
    /// that names several sources (a common host label, a generic title word)
    /// says nothing about which one a sentence cites. Language-free — the
    /// sources themselves decide what is generic, no stop-word list.
    private static func distinctiveCitationTokens(for citations: [MessageCitation]) -> [[String]] {
        let perSource = citations.map(citationMatchTokens(for:))
        var sourceCount: [String: Int] = [:]
        for tokens in perSource {
            for token in tokens { sourceCount[token, default: 0] += 1 }
        }
        return perSource.map { $0.filter { sourceCount[$0] == 1 } }
    }

    private static func citationMatchTokens(for citation: MessageCitation) -> [String] {
        var tokens: [String] = []
        let host = normalizedHost(citation.domain)
        if !host.isEmpty {
            tokens.append(host)
            tokens.append(host.replacingOccurrences(of: ".", with: ""))
            let labels = host.split(separator: ".").map(String.init)
            if labels.count >= 2 {
                tokens.append(labels.suffix(2).joined(separator: "."))
                if let registrable = labels.dropLast().last, registrable.count >= 5 {
                    tokens.append(registrable)
                }
            }
        }
        if let title = citation.title {
            let titleTokens = normalizedCitationSearchText(title)
                .split(separator: " ")
                .map(String.init)
                .filter { $0.count >= 5 }
            tokens.append(contentsOf: titleTokens.prefix(4))
        }
        var seen = Set<String>()
        return tokens.filter { token in
            guard !token.isEmpty, !seen.contains(token) else { return false }
            seen.insert(token)
            return true
        }
    }

    private static func normalizedHost(_ host: String) -> String {
        let lower = host.lowercased()
        if lower.hasPrefix("www.") { return String(lower.dropFirst(4)) }
        return lower
    }

    private static func normalizedCitationSearchText(_ text: String) -> String {
        let lower = text.lowercased()
        let allowed = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: ".-"))
        var output = ""
        var previousWasSpace = false
        for scalar in lower.unicodeScalars {
            if allowed.contains(scalar) {
                output.unicodeScalars.append(scalar)
                previousWasSpace = false
            } else if !previousWasSpace {
                output.append(" ")
                previousWasSpace = true
            }
        }
        return output.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static func replaceCitationMarkers(in input: String, citations: [MessageCitation]) -> String {
        CitationMarkers.linked(input, urls: citations.map { $0.url })
    }

    private static let citationMarkerRegex = CitationMarkers.regex
    private static let superscriptLinkRegex = try? NSRegularExpression(
        pattern: #"\[([⁰¹²³⁴⁵⁶⁷⁸⁹]+)\]\(<[^>]+>\)"#
    )
    private static let spaceBeforePunctuationRegex = try? NSRegularExpression(pattern: #"\s+([,.;:!?])"#)
    private static let bareSourceUrlRegex = try? NSRegularExpression(
        pattern: #"https?://[^\s\])<>]+"#,
        options: [.caseInsensitive]
    )
    private static let malformedLinkRegexes: [NSRegularExpression] = [
        #"\[(\d{1,2})\]\(<([^>]+)>\)\(<\2>\)"#,
        #"\[(\d{1,2})\]\(<([^>]+)>\)\(\2\)"#,
        #"(\d{1,2})\((https?://[^)\s]+)\)(?=\s|[,.;:!?)]|$)"#,
    ].compactMap { try? NSRegularExpression(pattern: $0) }

    private static func containsProcessedCitationLinks(
        in input: String,
        citations: [MessageCitation]
    ) -> Bool {
        for (index, citation) in citations.enumerated() {
            if input.contains(citationMarkdownLink(number: index + 1, url: citation.url)) {
                return true
            }
        }
        return false
    }

    private static func collapseMalformedCitationLinks(in input: String) -> String {
        var output = input
        for regex in malformedLinkRegexes {
            let ns = output as NSString
            output = regex.stringByReplacingMatches(
                in: output,
                range: NSRange(location: 0, length: ns.length),
                withTemplate: "[$1](<$2>)"
            )
        }
        return output
    }

    private static func replaceBareSourceUrls(in input: String, citations: [MessageCitation]) -> String {
        guard !citations.isEmpty else { return input }
        return mapOutsideCode(input) { replaceBareSourceUrlsOutsideMarkdownLinks(in: $0, citations: citations) }
    }

    private static func replaceBareSourceUrlsOutsideMarkdownLinks(
        in input: String,
        citations: [MessageCitation]
    ) -> String {
        guard let regex = bareSourceUrlRegex else {
            return input
        }
        let ns = input as NSString
        let matches = regex.matches(in: input, range: NSRange(location: 0, length: ns.length)).reversed()
        var output = input
        for match in matches {
            let urlString = ns.substring(with: match.range)
            guard let range = Range(match.range, in: output) else { continue }

            let start = match.range.location
            if start >= 3, ns.substring(with: NSRange(location: start - 3, length: 3)) == "](<" {
                continue
            }
            if start >= 1, ns.character(at: start - 1) == UInt16(UnicodeScalar("<").value) {
                continue
            }

            guard let citationIndex = citations.firstIndex(where: { CitationURLMatcher.matches($0.url, urlString) }) else {
                continue
            }

            let citation = citations[citationIndex]
            let link = citationMarkdownLink(number: citationIndex + 1, url: citation.url)
            let end = match.range.location + match.range.length
            let hasOpenParen = start > 0 && ns.character(at: start - 1) == UInt16(UnicodeScalar("(").value)
            let hasCloseParen = end < ns.length && ns.character(at: end) == UInt16(UnicodeScalar(")").value)
            if hasOpenParen && hasCloseParen,
               let parenRange = Range(NSRange(location: start - 1, length: match.range.length + 2), in: output) {
                let before = start >= 2 ? ns.substring(with: NSRange(location: start - 2, length: 1)) : ""
                if before != "]" {
                    output.replaceSubrange(parenRange, with: " \(link)")
                    continue
                }
            }

            output.replaceSubrange(range, with: link)
        }
        return output
    }
}
