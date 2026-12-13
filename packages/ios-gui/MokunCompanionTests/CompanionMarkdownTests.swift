import XCTest
@testable import MokunCompanion

/// The answer renderer's pure parts: the block parser (nesting, continuation lines, unfinished fences),
/// the streaming parse memo, and how model math text reaches the web page.
@MainActor
final class CompanionMarkdownTests: XCTestCase {
    private func items(_ text: String) -> [MarkdownListItem] {
        guard case .list(let found)? = MarkdownParser.parse(text).first else {
            XCTFail("no list in \(text)")
            return []
        }
        return found
    }

    func testNestedBulletsKeepTheirDepth() {
        let found = items("- a\n  - b\n    - c\n- d")
        XCTAssertEqual(found.map(\.depth), [0, 1, 2, 0])
        XCTAssertEqual(found.map(\.text), ["a", "b", "c", "d"])
    }

    func testOrderedItemsKeepTheirNumbersAndNestedBullets() {
        let found = items("1. one\n   - inner\n2. two")
        XCTAssertEqual(found.map(\.number), [1, nil, 2])
        XCTAssertEqual(found.map(\.depth), [0, 1, 0])
    }

    func testIndentedLineContinuesItsItem() {
        let found = items("1. first\n   more of first\n2. second")
        XCTAssertEqual(found.count, 2)
        XCTAssertEqual(found[0].text, "first\nmore of first")
    }

    func testUnindentedLineEndsTheList() {
        let blocks = MarkdownParser.parse("- a\n- b\nplain text")
        XCTAssertEqual(blocks.count, 2)
        guard case .prose(let text) = blocks[1] else { return XCTFail("expected prose") }
        XCTAssertEqual(text, "plain text")
    }

    func testTabIndentNests() {
        XCTAssertEqual(items("- a\n\t- b").map(\.depth), [0, 1])
    }

    func testUnfinishedDiagramFenceShowsAsCodeUntilItCloses() {
        XCTAssertEqual(MarkdownParser.parse("```mermaid\nflowchart TD\nA-->B"), [.code(lang: "mermaid", code: "flowchart TD\nA-->B")])
        XCTAssertEqual(MarkdownParser.parse("```mermaid\nflowchart TD\nA-->B\n```"), [.mermaid("flowchart TD\nA-->B")])
        XCTAssertEqual(MarkdownParser.parse("```latex\nx^2"), [.code(lang: "latex", code: "x^2")])
    }

    private static let streamed = """
    # Title

    Intro line one
    intro line two

    - a
      - b
        continued

    | h1 | h2 |
    |----|----|
    | 1  | 2  |

    ```swift
    let x = 1
    ```

    $$
    x^2
    $$

    1. one
    2. two
    """

    func testMemoMatchesAFullParseAtEveryPrefix() {
        let memo = MarkdownParseMemo()
        let text = Self.streamed
        for end in text.indices {
            let prefix = String(text[...end])
            XCTAssertEqual(memo.blocks(for: prefix), MarkdownParser.parse(prefix), "prefix of \(prefix.count) characters")
        }
    }

    func testStreamingReparsesOnlyTheTailAndSameTextNotAtAll() {
        let memo = MarkdownParseMemo()
        let text = Self.streamed
        for end in text.indices { _ = memo.blocks(for: String(text[...end])) }
        XCTAssertEqual(memo.fullParses, 1)
        _ = memo.blocks(for: text)
        _ = memo.blocks(for: text)
        XCTAssertEqual(memo.fullParses, 1)
        _ = memo.blocks(for: "different")
        XCTAssertEqual(memo.fullParses, 2)
    }

    // MARK: - Math page

    func testHostileLatexReachesThePageAsDataOnly() throws {
        let hostile = "${alert(1)} `tick` \\ </script><script>alert(2)</script>"
        let html = MathMermaidHTML.math(hostile)
        XCTAssertEqual(html.components(separatedBy: "<script").count - 1, 2, "the library tag and the one inline script")
        XCTAssertEqual(html.components(separatedBy: "</script>").count - 1, 2)
        XCTAssertFalse(html.contains("alert(2)</script>"))
        let literal = MathMermaidHTML.scriptLiteral(hostile)
        XCTAssertFalse(literal.contains("<"))
        XCTAssertEqual(try JSONDecoder().decode(String.self, from: Data(literal.utf8)), hostile)
    }

    func testScriptLiteralEscapesLineSeparators() {
        let literal = MathMermaidHTML.scriptLiteral("a\u{2028}b\u{2029}c")
        XCTAssertFalse(literal.contains("\u{2028}"))
        XCTAssertFalse(literal.contains("\u{2029}"))
    }

    func testSourceFallbackEscapesMarkup() {
        let html = MathMermaidHTML.source("a < b & <img src=x>")
        XCTAssertTrue(html.contains("a &lt; b &amp; &lt;img src=x&gt;"))
        XCTAssertFalse(html.contains("<img"))
    }

    // MARK: - Comment submit

    func testSavedCommentSpendsTheDraftEvenWhenSendingFailed() {
        XCTAssertTrue(DesignCommentSubmit.saved(delivered: false).clearsDraft)
        XCTAssertTrue(DesignCommentSubmit.saved(delivered: true).clearsDraft)
        XCTAssertFalse(DesignCommentSubmit.notSaved.clearsDraft)
    }
}
