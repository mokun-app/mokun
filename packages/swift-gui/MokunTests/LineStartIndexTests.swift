import XCTest
@testable import Mokun

final class LineStartIndexTests: XCTestCase {
    private struct SeededGenerator: RandomNumberGenerator {
        var state: UInt64
        mutating func next() -> UInt64 {
            state = state &* 6364136223846793005 &+ 1442695040888963407
            return state
        }
    }

    func testPatchedIndexEqualsAFullRescanAfterRandomEdits() {
        var rng = SeededGenerator(state: 42)
        let alphabet = ["a", "b", "\n", "\n", "é", "😀", "xyz", "\n\n", " "]
        var text = NSMutableString(string: (0..<400).map { "line \($0) 😀\n" }.joined())
        var index = LineStartIndex(text)
        for _ in 0..<500 {
            let location = Int.random(in: 0...text.length, using: &rng)
            let length = Int.random(in: 0...min(40, text.length - location), using: &rng)
            let replacement = (0..<Int.random(in: 0...5, using: &rng))
                .map { _ in alphabet.randomElement(using: &rng)! }.joined()
            let replaced = NSRange(location: location, length: length)
            // Edits never split a surrogate pair, as NSTextView guarantees.
            guard text.substring(with: replaced).utf16.count == length,
                  !splitsSurrogate(text, at: location), !splitsSurrogate(text, at: location + length) else { continue }
            text.replaceCharacters(in: replaced, with: replacement)
            index.applyEdit(replaced: replaced, newLength: (replacement as NSString).length, in: text)
            XCTAssertEqual(index, LineStartIndex(text))
        }
    }

    func testLineLookupAndCount() {
        let index = LineStartIndex("ab\ncd\n\nef" as NSString)
        XCTAssertEqual(index.lineCount, 4)
        XCTAssertEqual(index.line(containing: 0), 0)
        XCTAssertEqual(index.line(containing: 3), 1)
        XCTAssertEqual(index.line(containing: 6), 2)
        XCTAssertEqual(index.line(containing: 8), 3)
    }

    func testStatusBarPositionMatchesTheUnitByUnitScanOnEmojiText() {
        let text = (0..<2_000).map { "row \($0) 😀 é\n" }.joined()
        let ns = text as NSString
        for location in stride(from: 0, through: ns.length, by: 37) where !splitsSurrogate(ns, at: location) {
            var line = 1
            var lineStart = 0
            for i in 0..<location where ns.character(at: i) == 0x0A { line += 1; lineStart = i + 1 }
            XCTAssertEqual(
                EditorTextCommands.position(in: text, at: location),
                .init(line: line, column: location - lineStart + 1)
            )
        }
    }

    /// The gutter follows typing through the storage's edit notification, not a rescan.
    @MainActor
    func testGutterLineCountFollowsEditsInTheTextStorage() {
        let scroll = EditorScrollView(frame: NSRect(x: 0, y: 0, width: 400, height: 300))
        let textView = WorkspaceCodeTextView(usingTextLayoutManager: false)
        textView.font = .monospacedSystemFont(ofSize: 13, weight: .regular)
        scroll.documentView = textView
        let ruler = EditorLineNumberRuler(textView: textView)
        scroll.verticalRulerView = ruler
        scroll.hasVerticalRuler = true
        XCTAssertEqual(ruler.lineCount, 1)

        textView.string = "one\ntwo\nthree"
        XCTAssertEqual(ruler.lineCount, 3)
        textView.insertText("\nx\ny", replacementRange: NSRange(location: 3, length: 0))
        XCTAssertEqual(ruler.lineCount, 5)
        textView.insertText("", replacementRange: NSRange(location: 0, length: 6))
        XCTAssertEqual(ruler.lineCount, textView.string.components(separatedBy: "\n").count)
    }

    private func splitsSurrogate(_ text: NSString, at location: Int) -> Bool {
        guard location > 0, location < text.length else { return false }
        return UTF16.isLeadSurrogate(text.character(at: location - 1))
    }
}
