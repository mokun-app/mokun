import XCTest
@testable import Mokun

final class EditorTextCommandsTests: XCTestCase {
    private func apply(_ edit: EditorTextCommands.Edit, to text: String) -> String {
        (text as NSString).replacingCharacters(in: edit.range, with: edit.replacement)
    }

    // MARK: - Position

    func testPositionCountsLinesAndColumnsFromOne() {
        let text = "ab\ncde\n\nf"
        XCTAssertEqual(EditorTextCommands.position(in: text, at: 0), .init(line: 1, column: 1))
        XCTAssertEqual(EditorTextCommands.position(in: text, at: 2), .init(line: 1, column: 3))
        XCTAssertEqual(EditorTextCommands.position(in: text, at: 3), .init(line: 2, column: 1))
        XCTAssertEqual(EditorTextCommands.position(in: text, at: 8), .init(line: 4, column: 1))
        XCTAssertEqual(EditorTextCommands.position(in: text, at: 999), .init(line: 4, column: 2))
    }

    func testLocationOfLineAndLineCount() {
        let text = "one\ntwo\nthree"
        XCTAssertEqual(EditorTextCommands.locationOfLine(1, in: text), 0)
        XCTAssertEqual(EditorTextCommands.locationOfLine(3, in: text), 8)
        XCTAssertEqual(EditorTextCommands.locationOfLine(99, in: text), (text as NSString).length)
        XCTAssertEqual(EditorTextCommands.lineCount(of: text), 3)
        XCTAssertEqual(EditorTextCommands.lineCount(of: "a\n"), 2)
        XCTAssertEqual(EditorTextCommands.lineCount(of: ""), 1)
    }

    // MARK: - Detection

    func testDetectsTwoSpaceIndentation() {
        let text = "func a() {\n  if x {\n    y()\n  }\n}\n"
        XCTAssertEqual(EditorTextCommands.detectIndentation(in: text), .init(usesTabs: false, width: 2))
    }

    func testDetectsTabsAndFallsBackToFourSpaces() {
        XCTAssertTrue(EditorTextCommands.detectIndentation(in: "a {\n\tb\n\tc\n}").usesTabs)
        XCTAssertEqual(EditorTextCommands.detectIndentation(in: "plain\ntext\n"), .defaultSpaces)
    }

    func testLineEnding() {
        XCTAssertEqual(EditorTextCommands.lineEnding(of: "a\r\nb"), .crlf)
        XCTAssertEqual(EditorTextCommands.lineEnding(of: "a\nb"), .lf)
        XCTAssertEqual(EditorTextCommands.lineEnding(of: "a\r\nb\nc"), .mixed)
    }

    // MARK: - Mention

    func testAMentionNamesTheLinesOfTheSelection() {
        let text = "one\ntwo\nthree\n"
        let mention = { EditorTextCommands.mention(of: NSRange(location: $0, length: $1), in: text, path: "src/a.ts") }
        XCTAssertEqual(mention(1, 1), "@src/a.ts:1")
        XCTAssertEqual(mention(4, 4), "@src/a.ts:2")
        XCTAssertEqual(mention(2, 8), "@src/a.ts:1-3")
    }

    // MARK: - Newline

    func testNewlineKeepsIndentation() {
        let text = "    let x = 1"
        let edit = EditorTextCommands.newline(
            in: text,
            selection: NSRange(location: (text as NSString).length, length: 0),
            indentation: .defaultSpaces
        )
        XCTAssertEqual(apply(edit, to: text), "    let x = 1\n    ")
        XCTAssertEqual(edit.selection.location, (apply(edit, to: text) as NSString).length)
    }

    func testNewlineIndentsAfterOpenerAndSplitsEmptyPair() {
        let text = "if x {}"
        let edit = EditorTextCommands.newline(
            in: text,
            selection: NSRange(location: 6, length: 0),
            indentation: .init(usesTabs: false, width: 2)
        )
        XCTAssertEqual(apply(edit, to: text), "if x {\n  \n}")
        XCTAssertEqual(edit.selection, NSRange(location: 9, length: 0))
    }

    func testNewlineAfterColonGoesDeeper() {
        let text = "def f():"
        let edit = EditorTextCommands.newline(
            in: text,
            selection: NSRange(location: 8, length: 0),
            indentation: .defaultSpaces
        )
        XCTAssertEqual(apply(edit, to: text), "def f():\n    ")
    }

    // MARK: - Shift lines

    func testIndentAndOutdentSelectedLines() {
        let text = "a\nb\n\nc"
        let all = NSRange(location: 0, length: (text as NSString).length)
        let indented = EditorTextCommands.shiftLines(in: text, selection: all, indentation: .init(usesTabs: false, width: 2), outdent: false)
        let after = apply(indented, to: text)
        XCTAssertEqual(after, "  a\n  b\n\n  c", "empty lines stay empty")

        let outdented = EditorTextCommands.shiftLines(
            in: after,
            selection: NSRange(location: 0, length: (after as NSString).length),
            indentation: .init(usesTabs: false, width: 2),
            outdent: true
        )
        XCTAssertEqual(apply(outdented, to: after), text)
    }

    func testCaretFollowsItsLineWhenIndenting() {
        let text = "abc"
        let edit = EditorTextCommands.shiftLines(
            in: text,
            selection: NSRange(location: 2, length: 0),
            indentation: .defaultSpaces,
            outdent: false
        )
        XCTAssertEqual(edit.selection, NSRange(location: 6, length: 0))
    }

    // MARK: - Comments

    func testToggleLineCommentRoundTrips() throws {
        let text = "  let a = 1\n  let b = 2\n"
        let range = NSRange(location: 0, length: (text as NSString).length)
        let commented = try XCTUnwrap(EditorTextCommands.toggleLineComment(in: text, selection: range, language: "swift"))
        let after = apply(commented, to: text)
        XCTAssertEqual(after, "  // let a = 1\n  // let b = 2\n")
        let uncommented = try XCTUnwrap(EditorTextCommands.toggleLineComment(
            in: after,
            selection: NSRange(location: 0, length: (after as NSString).length),
            language: "swift"
        ))
        XCTAssertEqual(apply(uncommented, to: after), text)
    }

    func testCommentTokensPerLanguage() {
        XCTAssertEqual(EditorTextCommands.lineCommentToken(for: "py"), "#")
        XCTAssertEqual(EditorTextCommands.lineCommentToken(for: "tsx"), "//")
        XCTAssertEqual(EditorTextCommands.lineCommentToken(for: "sql"), "--")
        XCTAssertNil(EditorTextCommands.lineCommentToken(for: "markdown"))
        XCTAssertNil(EditorTextCommands.toggleLineComment(in: "x", selection: NSRange(location: 0, length: 0), language: "json"))
    }
}

/// The line-number ruler floats over the clip view; the code must open to the
/// right of it (not underneath) and the gutter must stay digit-sized.
@MainActor
final class EditorGutterLayoutTests: XCTestCase {
    func testCodeOpensBesideTheGutterNotUnderIt() {
        let scroll = EditorScrollView(frame: .zero)
        scroll.hasVerticalScroller = true
        scroll.hasHorizontalScroller = true
        let textView = WorkspaceCodeTextView(usingTextLayoutManager: false)
        textView.font = .monospacedSystemFont(ofSize: 13, weight: .regular)
        textView.isVerticallyResizable = true
        textView.isHorizontallyResizable = true
        textView.maxSize = NSSize(width: CGFloat.greatestFiniteMagnitude, height: CGFloat.greatestFiniteMagnitude)
        textView.autoresizingMask = [.width]
        textView.textContainer?.widthTracksTextView = false
        textView.textContainer?.containerSize = NSSize(width: CGFloat.greatestFiniteMagnitude, height: CGFloat.greatestFiniteMagnitude)
        scroll.documentView = textView
        let ruler = EditorLineNumberRuler(textView: textView)
        scroll.verticalRulerView = ruler
        scroll.hasVerticalRuler = true
        scroll.rulersVisible = true
        // Long lines make the document wider than the clip, so x = 0 would be "valid".
        textView.string = (1...40).map { "line \($0) " + String(repeating: "x", count: 200) }.joined(separator: "\n")
        ruler.recalculateLines()

        scroll.frame = NSRect(x: 0, y: 0, width: 500, height: 300)   // SwiftUI sizes after make
        scroll.layoutSubtreeIfNeeded()

        let inset = scroll.contentView.contentInsets.left
        XCTAssertGreaterThan(inset, 0)
        XCTAssertEqual(scroll.contentView.bounds.origin.x, -inset, accuracy: 0.5)
        XCTAssertLessThan(ruler.ruleThickness, 70, "gutter sized by the widest glyph again")
        XCTAssertTrue(ruler.clipsToBounds)

        // Once the user scrolls right, a retile leaves the offset alone.
        scroll.contentView.scroll(to: NSPoint(x: 120, y: 0))
        scroll.tile()
        XCTAssertEqual(scroll.contentView.bounds.origin.x, 120, accuracy: 0.5)
    }

    func testALineRangeSelectsItsWholeLinesAndOneLineTheCaret() {
        let text = "one\ntwo\nthree\nfour"
        XCTAssertEqual(EditorTextCommands.range(of: 2...2, in: text), NSRange(location: 4, length: 0))
        XCTAssertEqual((text as NSString).substring(with: EditorTextCommands.range(of: 2...3, in: text)), "two\nthree\n")
        XCTAssertEqual((text as NSString).substring(with: EditorTextCommands.range(of: 3...99, in: text)), "three\nfour")
    }

    func testSelectionFollowsItsTextWhenTheFileChangesOutside() {
        let old = "a\nprice\ntotal\nz\n"
        let marked = (old as NSString).range(of: "price\ntotal\n")
        func text(after new: String, _ selection: NSRange) -> String {
            (new as NSString).substring(with: EditorTextCommands.carried(selection, from: old, to: new))
        }
        XCTAssertEqual(text(after: "new\n" + old, marked), "price\ntotal\n")
        XCTAssertEqual(text(after: old + "new\n", marked), "price\ntotal\n")
        XCTAssertEqual(text(after: "a\nprice\ndog\ntotal\nz\n", marked), "price\ndog\ntotal\n")
        XCTAssertEqual(text(after: "a\nq\nprice\ntotal\nq\nz\n", marked), "price\ntotal\n")
        // Changes on both sides: the marked text is found again, in one place only.
        XCTAssertEqual(text(after: "b\nx\nprice\ntotal\ny\n", marked), "price\ntotal\n")
        XCTAssertEqual(text(after: "b\nnothing\ny\n", marked), "")
        XCTAssertEqual(EditorTextCommands.carried(marked, from: old, to: "").length, 0)
    }
}
