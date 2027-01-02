import Foundation

/// Pure text operations behind the workspace editor's keyboard commands.
///
/// Everything works on `NSString` / UTF-16 offsets because that is what
/// `NSTextView` hands out; the view layer only applies the returned edit
/// (through `shouldChangeText`, so it stays on the undo stack).
enum EditorTextCommands {
    /// One replacement plus the selection to restore afterwards.
    struct Edit: Equatable {
        let range: NSRange
        let replacement: String
        let selection: NSRange
    }

    enum LineEnding: String, Equatable {
        case lf = "LF"
        case crlf = "CRLF"
        /// Both styles in one file: the buffer keeps the raw text so a save writes back exactly what was read.
        case mixed = "Mixed"

        /// The buffer text for a file's raw text: CRLF is held as LF, everything else verbatim.
        func decode(_ raw: String) -> String {
            self == .crlf ? raw.replacingOccurrences(of: "\r\n", with: "\n") : raw
        }

        /// The file text for a buffer.
        func encode(_ buffer: String) -> String {
            self == .crlf ? buffer.replacingOccurrences(of: "\n", with: "\r\n") : buffer
        }
    }

    struct Indentation: Equatable {
        let usesTabs: Bool
        let width: Int

        static let defaultSpaces = Indentation(usesTabs: false, width: 4)

        var unit: String { usesTabs ? "\t" : String(repeating: " ", count: width) }
        var label: String { usesTabs ? String(localized: "Tabs") : String(localized: "Spaces: \(width)") }
    }

    struct Position: Equatable {
        /// 1-based.
        let line: Int
        /// 1-based, in UTF-16 units from the line start (a tab counts as one).
        let column: Int
    }

    // MARK: - Position

    static func position(in text: String, at location: Int) -> Position {
        let utf16 = text.utf16
        let clamped = min(max(0, location), utf16.count)
        let end = utf16.index(utf16.startIndex, offsetBy: clamped)
        let endByte = text.utf8.distance(from: text.utf8.startIndex, to: end)
        // memchr over the UTF-8 prefix: the status bar asks on every caret move,
        // and a per-unit Swift loop over a multi-megabyte buffer is the cost.
        let counted = text.utf8.withContiguousStorageIfAvailable { bytes -> (line: Int, lastLineStartByte: Int) in
            guard let base = bytes.baseAddress else { return (1, 0) }
            var line = 1
            var lineStartByte = 0
            var searched = 0
            while searched < endByte,
                  let hit = memchr(base + searched, Int32(0x0A), endByte - searched) {
                let index = base.distance(to: hit.assumingMemoryBound(to: UInt8.self))
                line += 1
                lineStartByte = index + 1
                searched = index + 1
            }
            return (line, lineStartByte)
        }
        guard let counted else { return positionByUnits(in: text, at: clamped) }
        let lineStart = utf16.distance(
            from: utf16.startIndex,
            to: text.utf8.index(text.utf8.startIndex, offsetBy: counted.lastLineStartByte)
        )
        return Position(line: counted.line, column: clamped - lineStart + 1)
    }

    private static func positionByUnits(in text: String, at clamped: Int) -> Position {
        var line = 1
        var lineStart = 0
        for (offset, unit) in text.utf16.prefix(clamped).enumerated() where unit == 0x0A {
            line += 1
            lineStart = offset + 1
        }
        return Position(line: line, column: clamped - lineStart + 1)
    }

    /// The caret's place at a single line's start, or the whole text of several lines.
    static func range(of lines: ClosedRange<Int>, in text: String) -> NSRange {
        let start = locationOfLine(max(1, lines.lowerBound), in: text)
        guard lines.count > 1 else { return NSRange(location: start, length: 0) }
        let lastStart = locationOfLine(lines.upperBound, in: text)
        let last = (text as NSString).lineRange(for: NSRange(location: lastStart, length: 0))
        return NSRange(location: start, length: max(0, NSMaxRange(last) - start))
    }

    /// The 1-based lines `selection` touches; a selection that ends at a line's start leaves that line out.
    static func lines(of selection: NSRange, in text: String) -> ClosedRange<Int> {
        let index = LineStartIndex(text as NSString)
        let first = index.line(containing: selection.location)
        let last = index.line(containing: max(selection.location, NSMaxRange(selection) - 1))
        return (first + 1)...(last + 1)
    }

    /// Where a selection of `old` lies after the file became `new` outside the editor: on the same text,
    /// around what changed within it, else a caret where the change begins.
    static func carried(_ selection: NSRange, from old: String, to new: String) -> NSRange {
        let before = Array(old.utf16), after = Array(new.utf16)
        let end = NSMaxRange(selection)
        guard end <= before.count else { return NSRange(location: 0, length: 0) }
        let head = zip(before, after).prefix { $0 == $1 }.count
        let tail = zip(before.reversed(), after.reversed())
            .prefix(min(before.count, after.count) - head).prefix { $0 == $1 }.count
        let moved = after.count - before.count, changeEnd = before.count - tail
        if selection.location >= changeEnd { return NSRange(location: selection.location + moved, length: selection.length) }
        if end <= head { return selection }
        let text = new as NSString
        let marked = (old as NSString).substring(with: selection)
        let found = text.range(of: marked, options: .literal)
        if found.location != NSNotFound {
            let rest = NSRange(location: found.location + 1, length: text.length - found.location - 1)
            if text.range(of: marked, options: .literal, range: rest).location == NSNotFound { return found }
        }
        if selection.location <= head, end >= changeEnd {
            return NSRange(location: selection.location, length: selection.length + moved)
        }
        return NSRange(location: min(selection.location, head), length: 0)
    }

    /// How a message names `selection` of a file: `@path:12-18`.
    static func mention(of selection: NSRange, in text: String, path: String) -> String {
        let lines = lines(of: selection, in: text)
        return lines.count == 1
            ? "@\(path):\(lines.lowerBound)"
            : "@\(path):\(lines.lowerBound)-\(lines.upperBound)"
    }

    /// Offset of the first character of 1-based `line`, clamped to the document.
    static func locationOfLine(_ line: Int, in text: String) -> Int {
        let ns = text as NSString
        guard line > 1 else { return 0 }
        var current = 1
        for index in 0..<ns.length where ns.character(at: index) == newlineUnit {
            current += 1
            if current == line { return index + 1 }
        }
        return ns.length
    }

    static func lineCount(of text: String) -> Int {
        1 + text.utf8.reduce(0) { $1 == 0x0A ? $0 + 1 : $0 }
    }

    // MARK: - Detection

    static func lineEnding(of text: String) -> LineEnding {
        var crlf = 0
        var bareLF = 0
        var previous: UInt8 = 0
        for byte in text.utf8 {
            if byte == 0x0A {
                if previous == 0x0D { crlf += 1 } else { bareLF += 1 }
            }
            previous = byte
        }
        if crlf == 0 { return .lf }
        return bareLF == 0 ? .crlf : .mixed
    }

    /// Dominant indentation over the first lines; 4 spaces when undecidable.
    static func detectIndentation(in text: String, sampleLines: Int = 400) -> Indentation {
        var tabLines = 0
        var spaceLines = 0
        var steps: [Int: Int] = [:]
        var previousSpaces = 0
        let lines = text.split(separator: "\n", omittingEmptySubsequences: false).prefix(sampleLines)
        for line in lines where !line.trimmingCharacters(in: .whitespaces).isEmpty {
            if line.hasPrefix("\t") {
                tabLines += 1
                continue
            }
            let spaces = line.prefix { $0 == " " }.count
            if spaces > 0 { spaceLines += 1 }
            let step = abs(spaces - previousSpaces)
            if step == 2 || step == 4 || step == 8 { steps[step, default: 0] += 1 }
            previousSpaces = spaces
        }
        if tabLines > spaceLines { return Indentation(usesTabs: true, width: 4) }
        let best = steps.max { lhs, rhs in
            lhs.value != rhs.value ? lhs.value < rhs.value : lhs.key > rhs.key
        }
        guard spaceLines > 0, let best else { return .defaultSpaces }
        return Indentation(usesTabs: false, width: best.key)
    }

    // MARK: - Commands

    /// Newline that keeps the current indentation, goes one level deeper after
    /// an opening bracket or a trailing colon, and splits `{|}` onto three lines.
    static func newline(in text: String, selection: NSRange, indentation: Indentation) -> Edit {
        let ns = text as NSString
        let lineRange = ns.lineRange(for: NSRange(location: selection.location, length: 0))
        let beforeCaret = ns.substring(with: NSRange(
            location: lineRange.location,
            length: selection.location - lineRange.location
        ))
        let leading = String(beforeCaret.prefix { $0 == " " || $0 == "\t" })
        let lastChar = beforeCaret.trimmingCharacters(in: .whitespaces).last
        let afterSelection = NSMaxRange(selection)
        let nextChar: Character? = afterSelection < ns.length
            ? Character(ns.substring(with: NSRange(location: afterSelection, length: 1)))
            : nil
        let opensBlock = lastChar.map { "{[(".contains($0) || $0 == ":" } ?? false
        let deeper = opensBlock ? leading + indentation.unit : leading

        if let lastChar, let nextChar, closing(for: lastChar) == nextChar {
            let replacement = "\n" + deeper + "\n" + leading
            let caret = selection.location + 1 + (deeper as NSString).length
            return Edit(range: selection, replacement: replacement, selection: NSRange(location: caret, length: 0))
        }
        let replacement = "\n" + deeper
        let caret = selection.location + (replacement as NSString).length
        return Edit(range: selection, replacement: replacement, selection: NSRange(location: caret, length: 0))
    }

    /// Indent or outdent every line the selection touches.
    static func shiftLines(
        in text: String,
        selection: NSRange,
        indentation: Indentation,
        outdent: Bool
    ) -> Edit {
        transformLines(in: text, selection: selection) { lines in
            lines.map { line in
                if outdent { return removingOneLevel(from: line, indentation: indentation) }
                return line.isEmpty ? line : indentation.unit + line
            }
        }
    }

    /// Toggle a line comment over the touched lines. Nil when the language has
    /// no line-comment token (the view then leaves the key to AppKit).
    static func toggleLineComment(in text: String, selection: NSRange, language: String) -> Edit? {
        guard let token = lineCommentToken(for: language) else { return nil }
        return transformLines(in: text, selection: selection) { lines in
            let content = lines.filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }
            let allCommented = !content.isEmpty && content.allSatisfy {
                $0.trimmingCharacters(in: .whitespaces).hasPrefix(token)
            }
            let minIndent = content.map { $0.prefix { $0 == " " || $0 == "\t" }.count }.min() ?? 0
            return lines.map { line in
                if line.trimmingCharacters(in: .whitespaces).isEmpty { return line }
                if allCommented {
                    guard let range = line.range(of: token) else { return line }
                    var end = range.upperBound
                    if end < line.endIndex, line[end] == " " { end = line.index(after: end) }
                    var result = line
                    result.removeSubrange(range.lowerBound..<end)
                    return result
                }
                let split = line.index(line.startIndex, offsetBy: min(minIndent, line.count))
                return String(line[..<split]) + token + " " + String(line[split...])
            }
        }
    }

    static func lineCommentToken(for language: String) -> String? {
        switch SyntaxHighlighter.normalize(language) {
        case "swift", "javascript", "typescript", "rust", "go", "java", "c", "cpp", "kotlin",
             "csharp", "scala", "dart", "php", "scss", "zig", "graphql":
            return "//"
        case "python", "bash", "ruby", "yaml", "toml", "r", "elixir", "powershell",
             "dockerfile", "hcl":
            return "#"
        case "sql", "lua", "haskell":
            return "--"
        case "clojure":
            return ";"
        case "erlang":
            return "%"
        default:
            return nil
        }
    }

    static func closing(for opening: Character) -> Character? {
        switch opening {
        case "{": return "}"
        case "[": return "]"
        case "(": return ")"
        default: return nil
        }
    }

    // MARK: - Helpers

    private static let newlineUnit: unichar = 0x0A

    /// Applies `transform` to the full lines under `selection`. A caret keeps
    /// its place relative to its line; a range selection grows to the block.
    private static func transformLines(
        in text: String,
        selection: NSRange,
        _ transform: ([String]) -> [String]
    ) -> Edit {
        let ns = text as NSString
        let block = ns.lineRange(for: selection)
        let original = ns.substring(with: block)
        let trailingNewline = original.hasSuffix("\n")
        var lines = original.components(separatedBy: "\n")
        if trailingNewline { lines.removeLast() }
        let updated = transform(lines)
        let replacement = updated.joined(separator: "\n") + (trailingNewline ? "\n" : "")

        let newSelection: NSRange
        if selection.length == 0, let firstOld = lines.first, let firstNew = updated.first {
            let delta = (firstNew as NSString).length - (firstOld as NSString).length
            newSelection = NSRange(location: max(block.location, selection.location + delta), length: 0)
        } else {
            let length = (replacement as NSString).length - (trailingNewline ? 1 : 0)
            newSelection = NSRange(location: block.location, length: max(0, length))
        }
        return Edit(range: block, replacement: replacement, selection: newSelection)
    }

    private static func removingOneLevel(from line: String, indentation: Indentation) -> String {
        if line.hasPrefix("\t") { return String(line.dropFirst()) }
        let spaces = line.prefix { $0 == " " }.count
        return String(line.dropFirst(min(spaces, indentation.usesTabs ? 4 : indentation.width)))
    }
}
