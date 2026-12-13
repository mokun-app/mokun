import MokunGUIKit
import XCTest
@testable import Mokun

final class MarkdownParserTests: XCTestCase {
    private func kinds(_ blocks: [MarkdownText.Block]) -> [String] {
        blocks.map { block in
            switch block {
            case .prose: return "prose"
            case .code: return "code"
            case .mermaid: return "mermaid"
            case .math: return "math"
            case .image: return "image"
            case .html: return "html"
            case .details: return "details"
            case .heading(let level, _): return "h\(level)"
            case .rule: return "rule"
            case .bulletList: return "bullets"
            case .numberedList: return "numbered"
            case .table: return "table"
            case .blockquote: return "quote"
            case .footnotes: return "footnotes"
            }
        }
    }

    // MARK: Lists

    func testWrappedListContinuationStaysInItsItem() {
        let blocks = MarkdownText.parseBlocks("""
        - Rotate the deploy key before the
        maintenance window opens
        - Notify the on-call lead
        """)
        XCTAssertEqual(kinds(blocks), ["bullets"])
        guard case .bulletList(let items) = blocks[0] else { return XCTFail("bullets expected") }
        XCTAssertEqual(items.count, 2)
        XCTAssertEqual(items[0].text, "Rotate the deploy key before the\nmaintenance window opens")
    }

    func testIndentedContinuationUnderNumberedItem() {
        let blocks = MarkdownText.parseBlocks("""
        1. Export the report and
           attach it to the ticket
        2. Close the ticket
        """)
        guard case .numberedList(let items) = blocks.first else { return XCTFail("numbered expected") }
        XCTAssertEqual(kinds(blocks), ["numbered"])
        XCTAssertEqual(items.map(\.0), [1, 2])
        XCTAssertEqual(items[0].1.text, "Export the report and\nattach it to the ticket")
    }

    func testNestedNumberedItemsKeepTheirNumbers() {
        let blocks = MarkdownText.parseBlocks("""
        1. Prepare
          1. Gather inputs
          2. Check inputs
        2. Run
        """)
        guard case .numberedList(let items) = blocks.first else { return XCTFail("numbered expected") }
        XCTAssertEqual(items.count, 2)
        XCTAssertEqual(items[0].1.children.map(\.number), [1, 2])
    }

    func testNumberedItemNestedUnderBulletStaysInsideTheBulletList() {
        let blocks = MarkdownText.parseBlocks("""
        - Setup
          1. Install
          2. Configure
        - Teardown
        """)
        XCTAssertEqual(kinds(blocks), ["bullets"])
        guard case .bulletList(let items) = blocks[0] else { return XCTFail("bullets expected") }
        XCTAssertEqual(items[0].children.map(\.number), [1, 2])
    }

    func testNumberedPrefixOnlyAcceptsAsciiDigits() {
        XCTAssertNotNil(MarkdownText.numberedListPrefix("12. Twelve"))
        XCTAssertNil(MarkdownText.numberedListPrefix("\u{0663}. Arabic-Indic three"))
        XCTAssertNil(MarkdownText.numberedListPrefix("\u{2460}. circled one"))
        XCTAssertNil(MarkdownText.numberedListPrefix("1234567890123. too long to be a marker"))
    }

    // MARK: Tables

    func testTableRowsMadeOfDashesAndEmptyCellsSurvive() {
        let blocks = MarkdownText.parseBlocks("""
        | Name | Value |
        | --- | --- |
        | a | 1 |
        | - | - |
        | | |
        | b | 2 |
        """)
        guard case .table(_, _, let rows) = blocks.first else { return XCTFail("table expected") }
        XCTAssertEqual(rows.count, 4)
        XCTAssertEqual(rows[1], ["-", "-"])
        XCTAssertEqual(rows[3], ["b", "2"])
    }

    func testBackslashesInCellsAreLiteral() {
        XCTAssertEqual(MarkdownText.splitTableRow(#"| C:\Users\dev | a \| b | \n |"#), [#"C:\Users\dev"#, "a | b", #"\n"#])
    }

    func testSingleColumnTable() {
        let blocks = MarkdownText.parseBlocks("""
        | Name |
        | --- |
        | Ada |
        | Grace |
        """)
        guard case .table(let headers, _, let rows) = blocks.first else { return XCTFail("table expected") }
        XCTAssertEqual(headers, ["Name"])
        XCTAssertEqual(rows, [["Ada"], ["Grace"]])
    }

    // MARK: Fences

    func testTildeFenceIsACodeBlock() {
        let blocks = MarkdownText.parseBlocks("Before\n\n~~~python\nprint(1)\n~~~\n\nAfter")
        XCTAssertEqual(kinds(blocks), ["prose", "code", "prose"])
        guard case .code(let lang, let code) = blocks[1] else { return XCTFail("code expected") }
        XCTAssertEqual(lang, "python")
        XCTAssertEqual(code, "print(1)\n")
    }

    func testMidLineBackticksDoNotOpenAFence() {
        let blocks = MarkdownText.parseBlocks("Run ```npm test``` first, then\n\n```sh\nls\n```")
        XCTAssertEqual(kinds(blocks), ["prose", "code"])
    }

    func testClosingFenceMustStandOnItsOwnLine() {
        let blocks = MarkdownText.parseBlocks("```\nconst s = \"```\"\nstill code\n```\nafter")
        guard case .code(_, let code) = blocks[0] else { return XCTFail("code expected") }
        XCTAssertEqual(code, "const s = \"```\"\nstill code\n")
        XCTAssertEqual(kinds(blocks), ["code", "prose"])
    }

    func testLongerFenceIsNotClosedByShorterOne() {
        let blocks = MarkdownText.parseBlocks("````md\n```\ninner\n```\n````")
        guard case .code(let lang, let code) = blocks[0] else { return XCTFail("code expected") }
        XCTAssertEqual(lang, "md")
        XCTAssertEqual(code, "```\ninner\n```\n")
    }

    func testCRLFInputParsesLikeLF() {
        let lf = MarkdownText.parseBlocks("# Title\n\n```swift\nlet a = 1\n```\n\n- one\n- two")
        let crlf = MarkdownText.parseBlocks("# Title\r\n\r\n```swift\r\nlet a = 1\r\n```\r\n\r\n- one\r\n- two")
        XCTAssertEqual(kinds(crlf), kinds(lf))
        XCTAssertEqual(crlf.map(\.id), lf.map(\.id))
    }

    // MARK: Footnotes

    func testFootnoteReferenceInsideTildeFenceIsNotReplaced() {
        let blocks = MarkdownText.parseBlocks("""
        Claim[^a].

        ~~~
        keep [^a] literal
        ~~~

        [^a]: Source.
        """)
        let code = blocks.compactMap { block -> String? in
            if case .code(_, let body) = block { return body }
            return nil
        }.joined()
        XCTAssertTrue(code.contains("[^a]"))
        guard case .prose(let first) = blocks[0] else { return XCTFail("prose expected") }
        XCTAssertTrue(first.contains("¹"))
    }

    func testRepeatedFootnoteLabelKeepsFootnoteIdsUnique() {
        let blocks = MarkdownText.parseBlocks("Text[^a].\n\n[^a]: First.\n[^a]: Second.")
        let notes = blocks.compactMap { block -> [MarkdownText.Footnote]? in
            if case .footnotes(let notes) = block { return notes }
            return nil
        }.flatMap { $0 }
        XCTAssertEqual(notes.map(\.id), ["a"])
    }

    // MARK: Headings, details, media

    func testSetextHeadingsInTheMiddleOfProse() {
        let blocks = MarkdownText.parseBlocks("Intro line\nOverview\n===\nBody text\n\nSecond\n---\nTail")
        XCTAssertEqual(kinds(blocks), ["prose", "h1", "prose", "h2", "prose"])
        guard case .heading(_, let text) = blocks[1] else { return XCTFail("heading expected") }
        XCTAssertEqual(text, "Overview")
    }

    func testDashRuleAfterBlankLineStaysARule() {
        XCTAssertEqual(kinds(MarkdownText.parseBlocks("Paragraph\n\n---\n\nNext")), ["prose", "rule", "prose"])
    }

    func testSummaryWithAttributesAndNestedDetails() {
        let blocks = MarkdownText.parseBlocks("""
        <details>
        <summary class="outer">Outer</summary>
        Outer body

        <details>
        <summary>Inner</summary>
        Inner body
        </details>

        After inner
        </details>

        Tail
        """)
        XCTAssertEqual(kinds(blocks), ["details", "prose"])
        guard case .details(let summary, let inner) = blocks[0] else { return XCTFail("details expected") }
        XCTAssertEqual(summary, "Outer")
        XCTAssertTrue(kinds(inner).contains("details"))
        XCTAssertEqual(kinds(inner).last, "prose")
    }

    func testBadgeLinkBecomesAnImageBlock() {
        let blocks = MarkdownText.parseBlocks("[![build](https://ci.example.test/badge.svg)](https://ci.example.test/run)")
        XCTAssertEqual(kinds(blocks), ["image"])
    }

    // MARK: Tool-markup stripping and rich copy

    func testMidSentenceToolTagMentionKeepsTheAnswer() {
        let text = "Models sometimes print a <tool_call> tag by mistake. Here is the full answer."
        XCTAssertTrue(stripXmlToolMarkup(text).hasSuffix("Here is the full answer."))
    }

    func testFencedToolTagDocumentationSurvives() {
        let text = "Example:\n\n```xml\n<tool_call>{\"name\": \"ls\"}</tool_call>\n```\n\nDone."
        let stripped = stripXmlToolMarkup(text)
        XCTAssertTrue(stripped.contains("<tool_call>{\"name\": \"ls\"}</tool_call>"))
        XCTAssertTrue(stripped.hasSuffix("Done."))
    }

    func testLeakedCallAtLineStartIsStillCut() {
        let stripped = stripXmlToolMarkup("Checking now.\n\n<tool_call>{\"name\": \"ls\"")
        XCTAssertEqual(stripped, "Checking now.")
    }

    func testRichCopyLinkWithCodeSpanLeavesNoPrivateUseMarkers() {
        let item = ChatRichCopy.build(markdown: "See [the `config` file](https://docs.example.test/cfg) now.", citations: [])
        let html = item.html ?? ""
        XCTAssertFalse(html.unicodeScalars.contains { (0xE000...0xF8FF).contains($0.value) })
        XCTAssertTrue(html.contains("<code"))
        XCTAssertTrue(html.contains("href=\"https://docs.example.test/cfg\""))
    }

    // MARK: Citation code skipping

    func testMapOutsideCodeIsIdentityAndSkipsFencesAndSpans() {
        let input = "Intro [1] text `[2]` and ``a ` [3] b`` end.\n\n````\n```\n[4]\n```\n````\n\nTail [5]"
        XCTAssertEqual(ChatCitationFormatter.mapOutsideCode(input) { $0 }, input)
        let marked = ChatCitationFormatter.mapOutsideCode(input) { $0.replacingOccurrences(of: "[", with: "<") }
        XCTAssertTrue(marked.contains("<1]"))
        XCTAssertTrue(marked.contains("`[2]`"))
        XCTAssertTrue(marked.contains("``a ` [3] b``"))
        XCTAssertTrue(marked.contains("\n[4]\n"))
        XCTAssertTrue(marked.contains("<5]"))
    }

    func testMarkersInsideLongerFenceStayUntouched() {
        let citations = [MessageCitation(url: "https://docs.example.test/a", title: "Doc", publishedAt: nil)]
        let input = "Claim [1].\n\n````\n```\nprint(\"[1]\")\n```\n````"
        let output = ChatCitationFormatter.markdownWithInlineCitations(input, citations: citations)
        XCTAssertTrue(output.contains("[1](<https://docs.example.test/a>)"))
        XCTAssertTrue(output.contains("print(\"[1]\")"))
    }

    // MARK: Table heuristics, inline HTML

    func testSlashAloneDoesNotMakeACellPathLike() {
        XCTAssertFalse(MarkdownTableText.isPathLike("and/or"))
        XCTAssertFalse(MarkdownTableText.isPathLike("24/7"))
        XCTAssertFalse(MarkdownTableText.isPathLike("N/A"))
        XCTAssertFalse(MarkdownTableText.isPathLike("Input / output"))
        XCTAssertTrue(MarkdownTableText.isPathLike("src/app/main.swift"))
        XCTAssertTrue(MarkdownTableText.isPathLike("/etc/hosts"))
        XCTAssertTrue(MarkdownTableText.isPathLike("lib/util.ts"))
    }

    func testTableLayoutMemoReturnsTheSameLayoutForEqualContent() {
        let memo = TableLayoutMemo()
        let first = memo.layout(headers: ["A", "B"], rows: [["1", "2"]], fontSize: 14)
        let again = memo.layout(headers: ["A", "B"], rows: [["1", "2"]], fontSize: 14)
        XCTAssertEqual(first, again)
        let wider = memo.layout(headers: ["A", "B"], rows: [["1", String(repeating: "x", count: 80)]], fontSize: 14)
        XCTAssertNotEqual(first, wider)
    }

    @MainActor func testInlineHtmlNormalisationHandlesBreaksSupAndSpan() {
        let out = InlineMarkdown.normalizeInlineHTML("a<br/>b x<sup>2</sup> H<sub>2</sub>O <span style=\"c\">z</span>")
        XCTAssertEqual(out, "a\nb x² H₂O z")
    }
}
