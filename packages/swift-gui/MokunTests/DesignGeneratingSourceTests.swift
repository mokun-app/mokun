import XCTest
@testable import Mokun

/// The generating stage's code panel: which lines show, how they are tinted,
/// and how typing and scrolling flow between two updates of the streamed source.
final class DesignGeneratingSourceTests: XCTestCase {
    private typealias Lines = DesignGeneratingSourceLines
    private typealias Tokens = DesignGeneratingSourceTokens
    private typealias Flow = DesignGeneratingSourceFlow

    // MARK: Lines

    func testAWholeSourceNumbersFromOne() {
        let lines = Lines.visible(tail: "<html>\n<body>\n</body>", chars: 21, limit: 10)
        XCTAssertEqual(lines.map(\.number), [1, 2, 3])
        XCTAssertEqual(lines.map(\.text), ["<html>", "<body>", "</body>"])
        XCTAssertEqual(lines.map(\.startOffset), [0, 7, 14])
    }

    func testTheCutOffFirstLineOfATailIsDropped() {
        let lines = Lines.visible(tail: "rt-title { color: red }\n.a {}\n.b {}", chars: 5000, limit: 10)
        XCTAssertEqual(lines.map(\.text), [".a {}", ".b {}"])
        XCTAssertGreaterThan(lines[0].number, 2)
        XCTAssertEqual(lines[1].number, lines[0].number + 1)
        XCTAssertEqual(Lines.visible(tail: "x\n.a {}", chars: 5000, limit: 10, lastNumber: 90).map(\.number), [90])
    }

    func testOnlyTheLastLinesShowAndRepeatedTextKeepsDistinctIds() {
        let tail = (0..<40).map { _ in "</div>" }.joined(separator: "\n")
        let lines = Lines.visible(tail: tail, chars: tail.count, limit: 18)
        XCTAssertEqual(lines.count, 18)
        XCTAssertEqual(Set(lines.map(\.id)).count, 18)
        XCTAssertEqual(lines.last?.number, 40)
    }

    func testLongLinesAreCutAndEmptyInputGivesNothing() {
        let long = String(repeating: "x", count: 500)
        XCTAssertEqual(Lines.visible(tail: long, chars: 500, limit: 5).first?.text.count, Lines.maxLineLength)
        XCTAssertTrue(Lines.visible(tail: "", chars: 0, limit: 5).isEmpty)
    }

    // MARK: Tokens

    private func kinds(_ line: String) -> [String] {
        Tokens.tokenize(line).map { "\($0.kind):\($0.text)" }
    }

    func testMarkupTagsAttributesAndStrings() {
        XCTAssertEqual(kinds("<a class=\"cta\" href=\"#shop\">Shop</a>"), [
            "punctuation:<", "tag:a", "text: ", "attribute:class", "punctuation:=", "string:\"cta\"", "text: ",
            "attribute:href", "punctuation:=", "string:\"#shop\"", "punctuation:>", "text:Shop", "punctuation:</", "tag:a", "punctuation:>"
        ])
        XCTAssertEqual(kinds("<img src='a.png'/>"), ["punctuation:<", "tag:img", "text: ", "attribute:src", "punctuation:=", "string:'a.png'", "punctuation:/>"])
    }

    func testStylesheetSelectorsAndProperties() {
        XCTAssertEqual(kinds(".hero { color: red; }"), [
            "punctuation:.", "tag:hero", "text: ", "punctuation:{", "text: ", "attribute:color", "punctuation::", "text: red", "punctuation:;", "text: ", "punctuation:}"
        ])
        XCTAssertEqual(kinds("  gap: 8px;"), ["text:  ", "attribute:gap", "punctuation::", "text: 8px", "punctuation:;"])
    }

    func testAHalfStreamedLineStillTints() {
        XCTAssertEqual(kinds("<p class=\"lea"), ["punctuation:<", "tag:p", "text: ", "attribute:class", "punctuation:=", "string:\"lea"])
        XCTAssertEqual(kinds("<di"), ["punctuation:<", "tag:di"])
        XCTAssertTrue(Tokens.tokenize("").isEmpty)
    }

    func testTokensKeepTheLineIntact() {
        for line in ["<section class=\"grid\">", "  .card:hover { transform: scale(1.02) }", "const a = [1, 2];  // ok", "日本語 <b>太字</b>"] {
            XCTAssertEqual(Tokens.tokenize(line).map(\.text).joined(), line)
        }
    }

    func testTruncatingTokensKeepsTheKinds() {
        let tokens = Tokens.tokenize("<a href=\"x\">")
        XCTAssertEqual(Tokens.truncate(tokens, to: 0), [])
        XCTAssertEqual(Tokens.truncate(tokens, to: 4).map(\.text).joined(), "<a h")
        XCTAssertEqual(Tokens.truncate(tokens, to: 4).last?.kind, .attribute)
        XCTAssertEqual(Tokens.truncate(tokens, to: 99), tokens)
    }

    // MARK: Flow

    private let first = "<div>\n  <p>one</p>\n  <p>two</p>"
    private let second = "<div>\n  <p>one</p>\n  <p>two</p>\n  <p>three</p>"

    private func source(_ tail: String, chars: Int? = nil) -> DesignDraftSource {
        DesignDraftSource(ref: "artifacts/a/a.html", tail: tail, chars: chars ?? tail.count)
    }

    private func typedText(_ frame: Flow.Frame) -> String {
        frame.rows.map { $0.tokens.map(\.text).joined() }.joined(separator: "\n")
    }

    func testNewTextIsTypedOutOverTheTypingTime() {
        var flow = Flow()
        flow.advance(to: source(first), at: 10)
        XCTAssertTrue(flow.frame(at: 10).rows.isEmpty)
        XCTAssertEqual(flow.frame(at: 10).appear, 0)
        var previous = 0
        for step in 0...20 {
            let frame = flow.frame(at: 10 + Double(step) * 0.04)
            let count = typedText(frame).count
            XCTAssertGreaterThanOrEqual(count, previous)
            previous = count
        }
        XCTAssertEqual(typedText(flow.frame(at: 11)), first)
        XCTAssertFalse(flow.frame(at: 11).isTyping)
        XCTAssertTrue(flow.frame(at: 10.3).isTyping)
        XCTAssertEqual(flow.frame(at: 11).appear, 1)
    }

    func testAnUpdateKeepsCountingLinesAndScrollsSmoothly() {
        var flow = Flow()
        flow.advance(to: source(first), at: 0)
        flow.advance(to: source(second), at: 1)
        XCTAssertEqual(flow.lastNumber, 4)
        let before = flow.frame(at: 1)
        XCTAssertEqual(before.rows.map(\.number), [1, 2, 3])
        XCTAssertEqual(before.rows.last?.lift ?? -1, 0, accuracy: 1e-9)
        var previous = before.rows[2].lift
        var peak = 0.0
        for step in 1...60 {
            let frame = flow.frame(at: 1 + Double(step) / 60)
            let lift = frame.rows.first { $0.number == 3 }?.lift ?? -1
            peak = max(peak, abs(lift - previous))
            previous = lift
        }
        XCTAssertEqual(previous, 1, accuracy: 1e-9)
        XCTAssertLessThan(peak, 0.2, "the scroll eases instead of snapping")
        let done = flow.frame(at: 5)
        XCTAssertEqual(done.rows.map(\.number), [1, 2, 3, 4])
        XCTAssertEqual(typedText(done), second)
        XCTAssertEqual(done.rows.last?.lift ?? -1, 0, accuracy: 1e-9)
    }

    func testTheNewestLineSlidesInFromBelow() {
        var flow = Flow()
        flow.advance(to: source(first), at: 0)
        flow.advance(to: source(second), at: 1)
        let mid = flow.frame(at: 1 + 0.7 * 0.65)
        let newest = mid.rows.first { $0.number == 4 }
        XCTAssertNotNil(newest)
        XCTAssertLessThan(newest?.lift ?? 0, 0)
        XCTAssertLessThan(newest?.alpha ?? 1, 1)
    }

    func testTheCaretFollowsTheLastTypedCharacter() {
        var flow = Flow()
        flow.advance(to: source(first), at: 0)
        XCTAssertNil(flow.frame(at: 0).caret)
        let done = flow.frame(at: 5)
        XCTAssertEqual(done.caret?.column, "  <p>two</p>".count)
        XCTAssertEqual(done.caret?.lift ?? -1, 0, accuracy: 1e-9)
    }

    func testAJumpInTheStreamStartsOver() {
        var flow = Flow()
        flow.advance(to: source(second), at: 0)
        flow.advance(to: source("<b>x</b>", chars: 8), at: 2)
        XCTAssertEqual(typedText(flow.frame(at: 5)), "<b>x</b>")
        XCTAssertEqual(flow.lastNumber, 1)
        flow.advance(to: source("<b>x</b>", chars: 8), at: 3)
        XCTAssertEqual(typedText(flow.frame(at: 6)), "<b>x</b>")
    }

    func testALongTailIsTypedOnlyFromItsEnd() {
        var flow = Flow()
        let tail = (0..<80).map { "<li>item \($0)</li>" }.joined(separator: "\n")
        flow.advance(to: source(tail, chars: tail.count + 9000), at: 0)
        let start = flow.frame(at: 0)
        XCTAssertLessThan(start.rows.last?.number ?? Int.max, flow.lastNumber)
        XCTAssertGreaterThan(start.rows.count, 0)
        XCTAssertGreaterThanOrEqual(flow.typedChars(at: 0), Double(tail.count + 9000) - 500)
        XCTAssertEqual(flow.frame(at: 9).rows.last?.tokens.map(\.text).joined(), "<li>item 79</li>")
    }
}
