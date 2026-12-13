import XCTest
@testable import Mokun

final class ChatRichCopyTests: XCTestCase {
    // MARK: Inline styling

    func testInlineBoldItalicAndCodeSerializeToHTML() {
        let item = ChatRichCopy.build(
            markdown: "**bold** and *italic* with `code` span",
            citations: []
        )
        let html = try! XCTUnwrap(item.html)
        XCTAssertTrue(html.contains("<strong>bold</strong>"))
        XCTAssertTrue(html.contains("<em>italic</em>"))
        XCTAssertTrue(html.contains("<code style="))
        XCTAssertFalse(html.contains("**"))
    }

    func testInlineCodeContentIsNotFurtherFormatted() {
        let item = ChatRichCopy.build(markdown: "`**not bold**`", citations: [])
        let html = try! XCTUnwrap(item.html)
        XCTAssertTrue(html.contains("<strong>not bold</strong>") == false)
        // The asterisks survive inside the code span.
        XCTAssertTrue(html.contains("**not bold**"))
    }

    func testLinksSerializeToAnchorsIncludingCitationAngleForm() {
        let item = ChatRichCopy.build(
            markdown: "see [docs](<https://example.com/a_b>) and [site](https://example.org/x)",
            citations: []
        )
        let html = try! XCTUnwrap(item.html)
        XCTAssertTrue(html.contains("<a href=\"https://example.com/a_b\">docs</a>"))
        XCTAssertTrue(html.contains("<a href=\"https://example.org/x\">site</a>"))
        // URL survived the emphasis passes intact (underscores not italicized).
        XCTAssertTrue(html.contains("example.com/a_b"))
    }

    func testHTMLInProseIsEscaped() {
        let item = ChatRichCopy.build(markdown: "evil <script>alert(1)</script>", citations: [])
        let html = try! XCTUnwrap(item.html)
        XCTAssertFalse(html.contains("<script>"))
        XCTAssertTrue(html.contains("&lt;script&gt;"))
    }

    func testOnlyWebAndMailLinkTargetsBecomeAnchors() {
        let item = ChatRichCopy.build(
            markdown: "[ok](https://example.com/a) and [bad](javascript:alert(1)) and [mail](mailto:a@example.com)",
            citations: []
        )
        let html = try! XCTUnwrap(item.html)
        XCTAssertTrue(html.contains("<a href=\"https://example.com/a\">ok</a>"))
        XCTAssertTrue(html.contains("<a href=\"mailto:a@example.com\">mail</a>"))
        XCTAssertFalse(html.contains("javascript:"))
        XCTAssertTrue(html.contains("bad"))
    }

    func testRawHTMLBlockIsCopiedAsCodeNotLiveMarkup() {
        let item = ChatRichCopy.build(markdown: "<div onclick=\"steal()\">hi</div>\n", citations: [])
        let html = try! XCTUnwrap(item.html)
        XCTAssertFalse(html.contains("<div onclick"))
    }

    // MARK: Blocks

    func testHeadingsListsAndRule() {
        let item = ChatRichCopy.build(
            markdown: "# Title\n\n- a\n- b\n\n1. one\n2. two\n\n---",
            citations: []
        )
        let html = try! XCTUnwrap(item.html)
        XCTAssertTrue(html.contains("<h1 style="))
        XCTAssertTrue(html.contains("<ul"))
        XCTAssertTrue(html.contains("<ol"))
        XCTAssertTrue(html.contains("<li style="))
        XCTAssertTrue(html.contains("<hr"))
    }

    func testFencedCodeBlockBecomesPreCode() {
        let item = ChatRichCopy.build(
            markdown: "```swift\nlet x = 1\n```",
            citations: []
        )
        let html = try! XCTUnwrap(item.html)
        XCTAssertTrue(html.contains("<pre"))
        XCTAssertTrue(html.contains("<code>let x = 1</code>"))
        XCTAssertTrue(html.contains("swift"))
    }

    func testTableBecomesHTMLTable() {
        let item = ChatRichCopy.build(
            markdown: "| A | B |\n|---|---|\n| 1 | 2 |",
            citations: []
        )
        let html = try! XCTUnwrap(item.html)
        XCTAssertTrue(html.contains("<table"))
        XCTAssertTrue(html.contains("<th"))
        XCTAssertTrue(html.contains("<td"))
    }

    func testTaskListItemsGetCheckboxGlyphs() {
        let item = ChatRichCopy.build(
            markdown: "- [x] done\n- [ ] todo",
            citations: []
        )
        let html = try! XCTUnwrap(item.html)
        XCTAssertTrue(html.contains("☑"))
        XCTAssertTrue(html.contains("☐"))
        XCTAssertTrue(html.contains("<s"))
    }

    // MARK: Plain fallback

    func testPlainTextKeepsCitationSourceList() {
        let citation = MessageCitation(url: "https://example.com/docs", title: "Docs", publishedAt: nil)
        let item = ChatRichCopy.build(
            markdown: "Found it [1](<https://example.com/docs>)",
            citations: [citation]
        )
        XCTAssertTrue(item.plainText.contains("Found it"))
        XCTAssertTrue(item.plainText.contains("Sources\n[1] https://example.com/docs"))
        // Rich copy carries the markdown, not the flattened text (no Sources list).
        let html = try! XCTUnwrap(item.html)
        XCTAssertTrue(html.contains("Found it"))
        XCTAssertFalse(html.contains("Sources"))
    }

    // MARK: Unpaired backtick degeneracy

    func testOddBacktickCountDegradesToLiteralText() {
        let item = ChatRichCopy.build(markdown: "a ` b", citations: [])
        let html = try! XCTUnwrap(item.html)
        XCTAssertTrue(html.contains("a ` b"))
    }

    // MARK: Regression coverage — rich-copy plane fixes

    func testLinkTextIsNotDoubleEscaped() {
        // The link text was escaped a second time after the segment pass —
        // "Tom &amp; Jerry" rendered as "Tom &amp;amp; Jerry" in rich targets.
        let item = ChatRichCopy.build(
            markdown: "Say [Tom & Jerry](https://example.com/tom)",
            citations: []
        )
        let html = try! XCTUnwrap(item.html)
        XCTAssertTrue(html.contains("<a href=\"https://example.com/tom\">Tom &amp; Jerry</a>"))
        XCTAssertFalse(html.contains("&amp;amp;"))
    }

    func testPlainTextUsesCleanedSource() {
        // Plain targets used to receive the raw markdown (with tool-call noise)
        // while rich targets got the cleaned text.
        let item = ChatRichCopy.build(
            markdown: "Answer text\n<tool_call>garbage</tool_call>",
            citations: []
        )
        XCTAssertFalse(item.plainText.contains("<tool_call>"))
        XCTAssertTrue(item.plainText.contains("Answer text"))
    }

    func testEmphasisContainingCodeSpanSerializes() {
        // Emphasis over a code span used to lose its styling (backtick split
        // broke the balanced delimiters).
        let item = ChatRichCopy.build(
            markdown: "*load the `config` file*",
            citations: []
        )
        let html = try! XCTUnwrap(item.html)
        XCTAssertTrue(html.contains("<em>load the <code"), "emphasis must wrap the code span")
        XCTAssertFalse(html.contains("*load"), "asterisks must not survive as literal text")
    }

    func testInlineCodeAdjacentToEmphasisStillEscapes() {
        let item = ChatRichCopy.build(
            markdown: "**bold** and `a<b>`",
            citations: []
        )
        let html = try! XCTUnwrap(item.html)
        XCTAssertTrue(html.contains("<strong>bold</strong>"))
        XCTAssertTrue(html.contains("<code style="))
        XCTAssertTrue(html.contains("a&lt;b&gt;"))
    }
}
