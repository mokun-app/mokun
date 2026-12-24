import MokunGUIKit
import SwiftUI
import XCTest
@testable import Mokun

final class MarkdownRendererTests: XCTestCase {
    func testPlainStreamingProseSkipsAttributedMarkdownParsing() {
        XCTAssertFalse(InlineMarkdown.requiresAttributedMarkdown(
            for: "The answer is arriving one word at a time.",
            hasCitationSources: false
        ))
        XCTAssertTrue(InlineMarkdown.requiresAttributedMarkdown(
            for: "The answer has **emphasis**.",
            hasCitationSources: false
        ))
        XCTAssertTrue(InlineMarkdown.requiresAttributedMarkdown(
            for: "See https://example.com for details.",
            hasCitationSources: false
        ))
        XCTAssertTrue(InlineMarkdown.requiresAttributedMarkdown(
            for: "Plain text with a possible citation [1].",
            hasCitationSources: true
        ))
    }

    func testToolMarkupPrefilterFindsTagsAndReactMarkers() {
        XCTAssertTrue(mayContainToolOrChannelMarkup("before <tool_call>{}</tool_call>"))
        XCTAssertTrue(mayContainToolOrChannelMarkup("[tools] run [/tools]"))
        XCTAssertTrue(mayContainToolOrChannelMarkup("text\n[TOOLS]\ncall"))
        XCTAssertTrue(mayContainToolOrChannelMarkup("tools]"))
        XCTAssertFalse(mayContainToolOrChannelMarkup("Plain prose with [a link](https://example.com) and ünïcode."))
        XCTAssertFalse(mayContainToolOrChannelMarkup("the tools are listed; a stray ] follows"))
        XCTAssertFalse(mayContainToolOrChannelMarkup("xtool]"))
        XCTAssertFalse(mayContainToolOrChannelMarkup(""))
    }

    func testLiveReasoningRenderUsesBoundedTailAndKeepsNewestText() {
        let fullBody = "BEGIN_SENTINEL\n"
            + String(repeating: "Earlier reasoning.\n", count: 12_000)
            + "LATEST_SENTINEL"

        let rendered = boundedLiveReasoningTail(fullBody)

        XCTAssertLessThanOrEqual(rendered.count, maximumLiveReasoningRenderCharacters)
        XCTAssertTrue(rendered.contains("Earlier reasoning omitted from live view"))
        XCTAssertTrue(rendered.hasSuffix("LATEST_SENTINEL"))
        XCTAssertFalse(rendered.contains("BEGIN_SENTINEL"))
        // The source remains untouched for the finished-turn fidelity/hydration path.
        XCTAssertTrue(fullBody.hasPrefix("BEGIN_SENTINEL\n"))
        XCTAssertTrue(fullBody.hasSuffix("LATEST_SENTINEL"))
    }

    func testParsesTableWithEscapedPipeInCell() {
        let blocks = MarkdownText.parseBlocks("""
        | Option | Notes |
        | --- | --- |
        | A \\| B | Works |
        """)

        guard case .table(_, _, let rows) = blocks.first else {
            return XCTFail("Expected table block")
        }
        XCTAssertEqual(rows.first?.first, "A | B")
    }

    func testParsesLazyBlockquoteContinuation() {
        let blocks = MarkdownText.parseBlocks("""
        > First line
        continued line

        Outside quote
        """)

        guard case .blockquote(let inner) = blocks.first else {
            return XCTFail("Expected blockquote block")
        }
        guard case .prose(let text) = inner.first else {
            return XCTFail("Expected prose inside blockquote")
        }
        XCTAssertTrue(text.contains("First line"))
        XCTAssertTrue(text.contains("continued line"))
    }

    func testBuildsNestedBulletListTree() {
        let tree = MarkdownText.buildListTree([
            (0, MarkdownText.ListItem(kind: .plain, text: "Parent")),
            (1, MarkdownText.ListItem(kind: .plain, text: "Child")),
        ])
        XCTAssertEqual(tree.count, 1)
        XCTAssertEqual(tree[0].text, "Parent")
        XCTAssertEqual(tree[0].children.count, 1)
        XCTAssertEqual(tree[0].children[0].text, "Child")
    }

    func testFootnoteReferenceSkippedInsideInlineCode() {
        let extracted = MarkdownText.parseBlocks("""
        Use `[^note]` literally.

        [^note]: Footnote body.
        """)

        guard case .prose(let text) = extracted.first else {
            return XCTFail("Expected prose block")
        }
        XCTAssertTrue(text.contains("`[^note]`"))
        XCTAssertFalse(text.contains("¹"))
    }

    func testFootnoteDefinitionLinesInsideFencesStayInTheCodeBlock() {
        let blocks = MarkdownText.parseBlocks("""
        Hook 1:

        ```
        echo start
        [^x]: not a footnote
        ```

        ~~~
        [^z]: tilde code
        ~~~

        See [^real].

        [^real]: Real note.
        """)

        let code = blocks.compactMap { block -> String? in
            if case .code(_, let body) = block { return body }
            return nil
        }.joined(separator: "\n")
        XCTAssertTrue(code.contains("[^x]: not a footnote"))

        XCTAssertTrue(code.contains("[^z]: tilde code"), "tilde fence content stays in its code block")

        let notes = blocks.compactMap { block -> [MarkdownText.Footnote]? in
            if case .footnotes(let notes) = block { return notes }
            return nil
        }.flatMap { $0 }
        XCTAssertEqual(notes.map(\.id), ["real"])
    }

    func testShorterInnerFenceDoesNotCloseFootnoteScan() {
        let blocks = MarkdownText.parseBlocks("````\n```\n[^y]: still code\n````\n")
        XCTAssertFalse(blocks.contains { if case .footnotes = $0 { return true } else { return false } })
    }

    func testUnclosedFenceKeepsFootnoteLikeLinesAsCode() {
        let blocks = MarkdownText.parseBlocks("```\n[^x]: tail\n")
        XCTAssertFalse(blocks.contains { if case .footnotes = $0 { return true } else { return false } })
    }

    /// `fences` of `contracts/markdown-blocks.json`. An unclosed fence stays prose on the Mac.
    func testEveryFenceCaseOfTheContract() throws {
        struct Contract: Decodable {
            struct Case: Decodable {
                struct Block: Decodable {
                    let lang: String
                    let code: String
                    let closed: Bool
                }
                let name: String
                let input: String
                let blocks: [Block]
            }
            let fences: [Case]
        }
        // MokunTests → swift-gui → packages → repo root
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent()
            .appendingPathComponent("contracts/markdown-blocks.json")
        let cases = try JSONDecoder().decode(Contract.self, from: Data(contentsOf: url)).fences
        XCTAssertFalse(cases.isEmpty)
        for item in cases {
            let code = MarkdownText.parseBlocks(item.input).compactMap { block -> [String]? in
                if case .code(let lang, let code) = block { return [lang, String(code.dropLast())] }
                return nil
            }
            XCTAssertEqual(code, item.blocks.filter(\.closed).map { [$0.lang, $0.code] }, item.name)
        }
    }

    func testFenceRunFollowsCommonMarkShape() {
        XCTAssertEqual(MarkdownText.fenceRun(in: "```swift")?.length, 3)
        XCTAssertEqual(MarkdownText.fenceRun(in: "   ~~~~")?.marker, "~")
        XCTAssertNil(MarkdownText.fenceRun(in: "    ```"), "4-space indent is not a fence")
        XCTAssertNil(MarkdownText.fenceRun(in: "``"))
        XCTAssertEqual(MarkdownText.fenceRun(in: "``` ")?.isBare, true)
        XCTAssertEqual(MarkdownText.fenceRun(in: "```sh")?.isBare, false)
    }

    func testMarkdownTableHelpersMatchParser() {
        let header = "| A | B |"
        let separator = "| --- | --- |"
        XCTAssertTrue(MarkdownText.isMarkdownTableRow(header))
        XCTAssertTrue(MarkdownText.isMarkdownTableSeparatorRow(separator))
        XCTAssertTrue(MarkdownText.isMarkdownTableBlock([header, separator]))
    }

    func testInlineMathDetection() {
        XCTAssertTrue(InlineMarkdown.containsInlineMath("Energy is $E=mc^2$ here"))
        XCTAssertFalse(InlineMarkdown.containsInlineMath("Price is $$50$$ only"))
        XCTAssertFalse(InlineMarkdown.containsInlineMath(
            "GPT-5.5 kostet doppelt so viel – $5/M Input-Token, $30/M Output-Token."
        ))
        XCTAssertTrue(InlineMarkdown.looksLikeInlineMath("E=mc^2"))
        XCTAssertFalse(InlineMarkdown.looksLikeInlineMath("5/M Input-Token, "))
    }

    func testDollarsInsideCodeSpansAreNotInlineMath() {
        // Skill-hook consent bullet: two shell variables on one line.
        XCTAssertFalse(InlineMarkdown.containsInlineMath(
            "`$CLAUDE_SKILL_DIR`, `$CLAUDE_PLUGIN_ROOT` → Mokun's private copy: `/Users/dev/.mokun/x`"
        ))
        XCTAssertFalse(InlineMarkdown.containsInlineMath("Run ``echo $A_B`` then `$C_D`"))
        XCTAssertTrue(InlineMarkdown.containsInlineMath("Set `x` so that $a_1 = b$ holds"))
        XCTAssertEqual(InlineMarkdown.removingInlineCodeSpans("a `$X` b ``c`d`` e"), "a   b   e")
    }

    func testInlineCitationMarkersBecomeSourceLinks() {
        let rendered = InlineMarkdown.applyCitationLinks(
            to: "MMV has thousands of characters [1], while KOFA is smaller [S2].",
            citations: [
                MessageCitation(url: "https://example.com/mmv", title: "MMV", publishedAt: nil),
                MessageCitation(url: "https://example.com/kofa", title: "KOFA", publishedAt: nil),
            ]
        )

        XCTAssertTrue(rendered.contains("[1](<https://example.com/mmv>)"))
        XCTAssertTrue(rendered.contains("[2](<https://example.com/kofa>)"))
    }

    func testInlineCitationMarkersIgnoreInvalidSourcesAndCode() {
        let rendered = InlineMarkdown.applyCitationLinks(
            to: "Valid [1], invalid [3], literal `[1]`.",
            citations: [
                MessageCitation(url: "https://example.com/one", title: nil, publishedAt: nil),
            ]
        )

        XCTAssertTrue(rendered.contains("[1](<https://example.com/one>)"))
        XCTAssertTrue(rendered.contains("invalid [3]"))
        XCTAssertTrue(rendered.contains("`[1]`"))
    }

    func testOrphanCitationMarkersAreRemovedWithoutSources() {
        let rendered = InlineMarkdown.prepareCitationDisplayText(
            to: "Dinosaurier starben vor 66 Millionen Jahren aus [S1]. Literal `[S2]` bleibt.",
            citations: []
        )

        XCTAssertTrue(rendered.contains("Jahren aus."))
        XCTAssertTrue(rendered.contains("Literal `[S2]` bleibt."))
        XCTAssertFalse(rendered.contains("[S1]"))
    }

    func testCitationFallbackAttachesToMatchingDomains() {
        let rendered = InlineMarkdown.prepareCitationDisplayText(
            to: """
            1. Mugen Free For All (mugenfreeforall.com) — The biggest hub with curated releases.

            2. DoomJoshuaBoy's Community (mugen.doomjoshuaboy.com) — Active with M.U.G.E.N and IKEMEN content.
            """,
            citations: [
                MessageCitation(url: "https://mugenfreeforall.com", title: "Mugen Free For All", publishedAt: nil),
                MessageCitation(url: "https://mugen.doomjoshuaboy.com", title: "DoomJoshuaBoy", publishedAt: nil),
            ]
        )

        XCTAssertTrue(rendered.contains("mugenfreeforall.com) — The biggest hub with curated releases. [1](<https://mugenfreeforall.com>)"))
        XCTAssertTrue(rendered.contains("mugen.doomjoshuaboy.com) — Active with M.U.G.E.N and IKEMEN content. [2](<https://mugen.doomjoshuaboy.com>)"))
    }

    func testCitationFallbackDistributesAcrossListWhenNoDomainsMatch() {
        let rendered = InlineMarkdown.prepareCitationDisplayText(
            to: """
            1. First answer item with enough detail to cite.

            2. Second answer item with enough detail to cite.
            """,
            citations: [
                MessageCitation(url: "https://example.com/one", title: "One", publishedAt: nil),
                MessageCitation(url: "https://example.com/two", title: "Two", publishedAt: nil),
            ]
        )

        XCTAssertTrue(rendered.contains("First answer item with enough detail to cite. [1](<https://example.com/one>)"))
        XCTAssertTrue(rendered.contains("Second answer item with enough detail to cite. [2](<https://example.com/two>)"))
    }

    func testCitationFallbackDoesNotDuplicateExplicitMarkers() {
        let rendered = InlineMarkdown.prepareCitationDisplayText(
            to: "MMV has thousands of characters [1].",
            citations: [
                MessageCitation(url: "https://example.com/mmv", title: "MMV", publishedAt: nil),
                MessageCitation(url: "https://example.com/unused", title: "Unused", publishedAt: nil),
            ]
        )

        XCTAssertTrue(rendered.contains("[1](<https://example.com/mmv>)"))
        XCTAssertFalse(rendered.contains("https://example.com/unused"))
    }

    func testCitationInlineChipParsesMarkerLabels() {
        let url = URL(string: "https://example.com/a")!
        XCTAssertEqual(
            CitationInlineChip.number(fromLinkLabel: "5", url: url, sources: []),
            5
        )
        XCTAssertEqual(
            CitationInlineChip.number(fromLinkLabel: "¹", url: url, sources: []),
            1
        )
        XCTAssertNil(
            CitationInlineChip.number(
                fromLinkLabel: "docs",
                url: url,
                sources: [MessageCitation(url: url.absoluteString, title: nil, publishedAt: nil)]
            )
        )
    }

    func testCitationInlineChipTreatsUrlLabelsAsMarkers() {
        let url = URL(string: "https://www.fressnapf.de/magazin/voegel/papagei/")!
        let sources = [
            MessageCitation(url: url.absoluteString, title: "Papagei", publishedAt: nil),
        ]
        XCTAssertEqual(
            CitationInlineChip.number(
                fromLinkLabel: "https://www.fressnapf.de/magazin/voegel/papagei/",
                url: url,
                sources: sources
            ),
            1
        )
    }

    func testBareParenthesizedUrlsBecomeCitationLinks() {
        let citations = [
            MessageCitation(url: "https://www.fressnapf.de/magazin/voegel/papagei/", title: "Papagei", publishedAt: nil),
        ]
        let rendered = ChatCitationFormatter.markdownWithInlineCitations(
            "Papageien sind klug (https://www.fressnapf.de/magazin/voegel/papagei/).",
            citations: citations
        )
        XCTAssertTrue(rendered.contains("[1](<https://www.fressnapf.de/magazin/voegel/papagei/>)"))
        XCTAssertFalse(rendered.contains("(https://www.fressnapf.de/magazin/voegel/papagei/)"))
    }

    func testCitationMarkerRegexSkipsAlreadyLinkedMarkers() {
        let input = "Fact [1](<https://example.com/a>)(<https://example.com/a>)"
        let citations = [MessageCitation(url: "https://example.com/a", title: nil, publishedAt: nil)]
        let rendered = ChatCitationFormatter.markdownWithInlineCitations(input, citations: citations)
        XCTAssertEqual(rendered, "Fact [1](<https://example.com/a>)")
    }

    func testCitationAutoInsertPrefersNumberedListLinesOverIntro() {
        let citations = [
            MessageCitation(url: "https://de.wikipedia.org/wiki/Giraffe", title: "Giraffe", publishedAt: nil),
            MessageCitation(url: "https://example.com/two", title: "Two", publishedAt: nil),
        ]
        let rendered = ChatCitationFormatter.markdownWithInlineCitations(
            """
            Hier sind 5 Fun Facts über Giraffen:

            1. Die Halswirbel einer Giraffe sind genauso lang wie beim Menschen.
            2. Giraffen schlafen nur etwa 30 Minuten pro Tag in kurzen Nickerchen.
            """,
            citations: citations
        )

        XCTAssertFalse(rendered.contains("über Giraffen: [1]"))
        XCTAssertTrue(rendered.contains("beim Menschen. [1](<https://de.wikipedia.org/wiki/Giraffe>)"))
        XCTAssertTrue(rendered.contains("kurzen Nickerchen. [2](<https://example.com/two>)"))
    }

    func testCitationAutoInsertIgnoresWordsSeveralSourcesShare() {
        let citations = [
            MessageCitation(url: "https://forum.alpha-bikes.org/t/1", title: "Forum thread about brakes", publishedAt: nil),
            MessageCitation(url: "https://forum.zeta-audio.net/t/2", title: "Forum thread about speakers", publishedAt: nil),
        ]
        let rendered = ChatCitationFormatter.markdownWithInlineCitations(
            """
            Every forum thread about audio gear praises zeta-audio cables here.

            Every forum thread about cycling gear praises alpha-bikes pads here.
            """,
            citations: citations
        )
        let lines = rendered.components(separatedBy: "\n").filter { !$0.isEmpty }
        XCTAssertTrue(lines[0].hasSuffix("[2](<https://forum.zeta-audio.net/t/2>)"), lines[0])
        XCTAssertTrue(lines[1].hasSuffix("[1](<https://forum.alpha-bikes.org/t/1>)"), lines[1])
    }

    func testCitationProcessingIsIdempotent() {
        let citations = [
            MessageCitation(url: "https://example.com/a", title: "A", publishedAt: nil),
        ]
        let once = ChatCitationFormatter.markdownWithInlineCitations(
            "Birds are smart (https://example.com/a).",
            citations: citations
        )
        let twice = ChatCitationFormatter.markdownWithInlineCitations(once, citations: citations)
        XCTAssertEqual(once, twice)
    }

    func testSectionSeparatorsOnlyAppearBeforeLaterMajorHeadings() {
        let blocks = MarkdownText.parseBlocks("""
        # Intro

        First paragraph.

        ## Details

        More text.
        """)

        XCTAssertFalse(MarkdownText.shouldShowSectionSeparator(before: blocks[0], at: 0, in: blocks))
        XCTAssertFalse(MarkdownText.shouldShowSectionSeparator(before: blocks[1], at: 1, in: blocks))
        XCTAssertTrue(MarkdownText.shouldShowSectionSeparator(before: blocks[2], at: 2, in: blocks))
    }

    func testTablePathLikeDetection() {
        XCTAssertTrue(MarkdownTableText.isPathLike("neon-drift/src/render/canvas.ts"))
        XCTAssertTrue(MarkdownTableText.isPathLike("config.json"))
        XCTAssertFalse(MarkdownTableText.isPathLike("Canvas draw loop"))
        XCTAssertFalse(MarkdownTableText.isPathLike("File"))
        XCTAssertFalse(MarkdownTableText.isPathLike("One-sentence value statement for enterprise search."))
    }

    func testStripInlineMarkdownDropsMarkersAndTrims() {
        XCTAssertEqual(MarkdownTableText.stripInlineMarkdown("**bold** text"), "bold text")
        XCTAssertEqual(MarkdownTableText.stripInlineMarkdown("__bold__ and _it_ and *it*"), "bold and it and it")
        XCTAssertEqual(MarkdownTableText.stripInlineMarkdown("`code()`"), "code")
        XCTAssertEqual(MarkdownTableText.stripInlineMarkdown("[label](https://example.com/a)"), "label")
        XCTAssertFalse(MarkdownTableText.isPathLike(MarkdownTableText.stripInlineMarkdown("[Docs](https://example.com/a)")))
        XCTAssertTrue(MarkdownTableText.containsLink("see [Docs](https://example.com/a)"))
        XCTAssertFalse(MarkdownTableText.containsLink("plain [text] (x)"))
        XCTAssertEqual(MarkdownTableText.stripInlineMarkdown("  **a** `b` [c]  \n"), "a b c")
        XCTAssertEqual(MarkdownTableText.stripInlineMarkdown("plain cell"), "plain cell")
        XCTAssertEqual(MarkdownTableText.stripInlineMarkdown(""), "")
    }

    func testTableLayoutNaturalWidthsAndScrollDecision() {
        let headers = ["File", "Note"]
        let rows = [["`src/app/main.ts`", "**ok**"], ["lib/util.ts", "needs a longer sentence here"]]
        let layout = MarkdownTableLayout(headers: headers, rows: rows, fontSize: 14)
        XCTAssertEqual(layout.colCount, 2)
        XCTAssertEqual(layout.pathColumns, [true, false])
        // Path column: 15 chars * max(7.2, 14*0.54) + 28 = 141.4 -> clamped up to 220.
        XCTAssertEqual(layout.naturalWidths[0], 220, accuracy: 0.001)
        // Prose column: 28 chars * max(6.8, 14*0.48) + 34 = 222.16
        XCTAssertEqual(layout.naturalWidths[1], 28 * 6.8 + 34, accuracy: 0.001)
        XCTAssertEqual(layout.naturalTotal, layout.naturalWidths.reduce(0, +), accuracy: 0.001)

        XCTAssertFalse(layout.needsHorizontalScroll(containerWidth: 0))
        XCTAssertTrue(layout.needsHorizontalScroll(containerWidth: layout.naturalTotal))
        XCTAssertFalse(layout.needsHorizontalScroll(containerWidth: layout.naturalTotal + 2))

        let roomy = layout.resolvedWidths(for: layout.naturalTotal + 202)
        XCTAssertEqual(roomy[0], layout.naturalWidths[0], accuracy: 0.001)
        XCTAssertEqual(roomy[1], layout.naturalWidths[1] + 200, accuracy: 0.001)
    }

    func testTableLayoutIsValueEqualForSameContent() {
        let headers = ["A", "B", "C"]
        let rows = [["1", "two", "3"], ["4", "five"]]
        XCTAssertEqual(
            MarkdownTableLayout(headers: headers, rows: rows, fontSize: 14),
            MarkdownTableLayout(headers: headers, rows: rows, fontSize: 14)
        )
        XCTAssertEqual(MarkdownTableLayout(headers: headers, rows: rows, fontSize: 14).colCount, 3)
        let wide = [["1", "a much longer cell text value here", "3"]]
        XCTAssertNotEqual(
            MarkdownTableLayout(headers: headers, rows: wide, fontSize: 14),
            MarkdownTableLayout(headers: headers, rows: wide, fontSize: 20)
        )
    }

    /// A table that scrolls horizontally must size every row to its wrapped text: a
    /// narrower container never yields a shorter table than a wide one that fits.
    @MainActor
    func testScrollingTableRowsGrowWithTheirWrappedText() {
        let cell = String(repeating: "a long sentence that wraps over several lines ", count: 5)
        let headers = ["Feature name", "What it does"]
        let rows = (0..<4).map { ["Feature number \($0) in the catalog of examples", cell] }
        let narrow: CGFloat = 630
        let wide: CGFloat = 1_000
        XCTAssertTrue(MarkdownTableLayout(headers: headers, rows: rows, fontSize: 14).needsHorizontalScroll(containerWidth: narrow))
        XCTAssertFalse(MarkdownTableLayout(headers: headers, rows: rows, fontSize: 14).needsHorizontalScroll(containerWidth: wide))

        func renderedHeight(width: CGFloat) -> CGFloat {
            let host = NSHostingView(rootView: TableBlock(headers: headers, alignments: [], rows: rows).frame(width: width))
            let window = NSWindow(
                contentRect: NSRect(x: 0, y: 0, width: width, height: 800),
                styleMask: [.titled], backing: .buffered, defer: false
            )
            window.contentView = host
            window.orderFrontRegardless()
            // `onGeometryChange` delivers the container width after the first layout pass.
            RunLoop.current.run(until: Date().addingTimeInterval(0.5))
            window.orderOut(nil)
            return host.fittingSize.height
        }

        XCTAssertGreaterThanOrEqual(renderedHeight(width: narrow), renderedHeight(width: wide))
    }

    func testNormalizeTableDropsTrailingEmptyColumn() {
        let normalized = MarkdownText.normalizeTable(
            headers: ["Slide", "Content", ""],
            rows: [
                ["1 — Title", "Intro copy", ""],
                ["2 — Basics", "More copy", ""],
            ]
        )
        XCTAssertEqual(normalized.headers, ["Slide", "Content"])
        XCTAssertEqual(normalized.rows.count, 2)
        XCTAssertEqual(normalized.rows[0].count, 2)
    }

    func testStreamingHidesActiveTrailingTable() {
        let text = """
        Intro

        | Stadt | Status |
        | --- | --- |
        | Heidelberg | Viel Kultur |
        """

        XCTAssertTrue(StreamingMarkdownReveal.hasActiveTrailingTable(in: text))
        XCTAssertEqual(StreamingMarkdownReveal.visibleTarget(from: text), "Intro")
    }

    func testStreamingRevealsTableOnceFollowingTextArrives() {
        let text = """
        Intro

        | Stadt | Status |
        | --- | --- |
        | Heidelberg | Viel Kultur |

        Danach geht es weiter.
        """

        XCTAssertFalse(StreamingMarkdownReveal.hasActiveTrailingTable(in: text))
        XCTAssertTrue(StreamingMarkdownReveal.visibleTarget(from: text).contains("| Heidelberg | Viel Kultur |"))
        XCTAssertTrue(StreamingMarkdownReveal.visibleTarget(from: text).contains("Danach geht es weiter."))
    }

    func testStreamingRevealStepStaysFrameBoundedForLargeBacklog() {
        let frame = 1.0 / 60.0
        let step = StreamingMarkdownReveal.smoothRevealStep(
            forRemainingCharacters: 12_000,
            elapsed: frame
        )

        XCTAssertGreaterThan(step, 0)
        // Was pinned at "<= 10", which encoded a hard per-frame cap that has been
        // removed: it fought the catch-up curve at realistic frame times. What
        // must hold is that a step stays proportional to ONE frame at the
        // ceiling rate, not that it is some magic constant.
        XCTAssertLessThanOrEqual(step, Int((900.0 * frame).rounded(.up)))
    }

    func testStreamingRevealStepKeepsShortAnswersAtTheOldPace() {
        // Raising the ceiling must not make ordinary answers feel different —
        // below ~1850 chars the curve, not the ceiling, decides.
        let frame = 1.0 / 60.0
        for remaining in [200, 500, 1_000] {
            let step = StreamingMarkdownReveal.smoothRevealStep(
                forRemainingCharacters: remaining,
                elapsed: frame
            )
            let unclamped = Int(((110.0 + Double(remaining).squareRoot() * 10.0) * frame).rounded(.up))
            XCTAssertEqual(step, unclamped, "backlog \(remaining) must be curve-driven")
        }
    }

    func testStreamingRevealCurveIsNotFlatForLargeBacklogs() {
        let frame = 1.0 / 60.0
        let small = StreamingMarkdownReveal.smoothRevealStep(
            forRemainingCharacters: 2_000, elapsed: frame
        )
        let large = StreamingMarkdownReveal.smoothRevealStep(
            forRemainingCharacters: 12_000, elapsed: frame
        )
        XCTAssertGreaterThan(
            large, small,
            "the old 540 c/s clamp flattened the curve exactly where it was meant to help"
        )
    }

    @MainActor
    func testHugeBacklogSnapsInsteadOfCrawling() async {
        // A large text arriving at once (session restore, resumed stream, the
        // settling reveal) used to type out at ~540 c/s — 40k chars took over a
        // minute AFTER the content was already available.
        // Visible pinned: a hidden host snaps every backlog, which would pass
        // this test without exercising the snap threshold at all.
        let presenter = BufferedStreamingPresenter(isAppVisible: { true })
        let long = String(repeating: "word ", count: 8_000) // 40k chars
        presenter.update(text: long, reasoning: nil)

        let deadline = Date().addingTimeInterval(3)
        while !presenter.isRevealComplete, Date() < deadline {
            try? await Task.sleep(for: .milliseconds(20))
        }

        XCTAssertTrue(
            presenter.isRevealComplete,
            "a backlog past snapRevealThreshold must not still be revealing after 3s"
        )
    }

    @MainActor
    func testOrdinaryAnswerStillRevealsProgressively() async {
        // The snap must not swallow the typewriter for normal answers.
        // Visible pinned: the XCTest host window is often occluded (more so
        // under load), and a hidden app snaps instead of pacing.
        let presenter = BufferedStreamingPresenter(isAppVisible: { true })
        let text = String(repeating: "a", count: 600)
        presenter.update(text: text, reasoning: nil)

        // Poll instead of sampling one wall-clock instant: under a loaded
        // parallel suite the main actor can starve a single 400ms check past
        // the start delay, which read as "never revealed". Poll until either
        // the reveal advances (pacing works) or the answer fully drains
        // (only acceptable past the snap threshold — 600 chars is below it,
        // so full catch-up here is the failure we are guarding against).
        let deadline = Date().addingTimeInterval(3)
        var advanced = false
        while Date() < deadline {
            if presenter.revealedCharCount > 0 {
                advanced = true
                break
            }
            if presenter.isRevealComplete {
                XCTFail("600 chars is below the snap threshold and must still be paced")
                return
            }
            try? await Task.sleep(for: .milliseconds(10))
        }
        XCTAssertTrue(
            advanced,
            "reveal never advanced past the start delay within 3s"
        )
        XCTAssertFalse(
            presenter.isRevealComplete,
            "600 chars is below the snap threshold and must still be paced"
        )
    }

    func testStreamingRevealStepNeverJumpsWholeLargeBacklog() {
        let remaining = 12_000
        let step = StreamingMarkdownReveal.smoothRevealStep(
            forRemainingCharacters: remaining,
            elapsed: 1.0 / 60.0
        )

        XCTAssertLessThan(step, remaining)
    }

    func testStripsGemmaThoughtChannelFromVisibleText() {
        XCTAssertEqual(stripXmlToolMarkup("<channel>thought\nNeed sources"), "")
        XCTAssertEqual(
            stripXmlToolMarkup("<channel>thought\nNeed sources\n<channel>final\nAnswer"),
            "Answer"
        )
        XCTAssertEqual(
            stripXmlToolMarkup(
                "<channel>analysis<message>Need sources</message></channel><channel>final<message>Answer</message></channel>"
            ),
            "Answer"
        )
        XCTAssertEqual(
            stripXmlToolMarkup(
                "Ja, ich weiß das sehr genau. Ich bin Mokun.\n\n<channel>analysis<message>Need sources</message></channel><channel>final<message></message></channel>"
            ),
            "Ja, ich weiß das sehr genau. Ich bin Mokun."
        )
        XCTAssertEqual(stripXmlToolMarkup("<|channel>thought\n<channel|>Na klar!"), "Na klar!")
        XCTAssertEqual(stripXmlToolMarkup("<|channel>thought\n<channel|>"), "")
    }

    func testStripsReactTextToolBlocksFromVisibleText() {
        let leaked = """
        [tools]
        ---
        action: workspace_write
        action_input: {
          "prompt": "a lighthouse"
        }
        ---
        [/tools]
        """
        XCTAssertEqual(stripXmlToolMarkup(leaked), "")
        XCTAssertEqual(
            stripXmlToolMarkup("I'll generate the image.\n\n\(leaked)"),
            "I'll generate the image."
        )
        XCTAssertEqual(
            stripXmlToolMarkup("Before\n[tools]\n---\naction: workspace_ls"),
            "Before"
        )
    }

    func testLiteralToolsMentionInProseIsPreserved() {
        // The unterminated-block backstop used to truncate at ANY "[tools]"
        // substring — a bare mention in prose lost the rest of the answer.
        XCTAssertEqual(
            stripXmlToolMarkup("The config exposes a [tools] section for customization."),
            "The config exposes a [tools] section for customization."
        )
        XCTAssertEqual(
            stripXmlToolMarkup("See project[tools] for details."),
            "See project[tools] for details."
        )
    }

    func testStreamingDoesNotBlankProseContainingBracketBang() {
        // A literal "a![ and more text here." used to hide everything after
        // the earliest "![" — permanently, because the trimmed target froze
        // into the committed transcript.
        let text = "a![ and more text here."
        XCTAssertEqual(StreamingMarkdownReveal.visibleTarget(from: text), text)
    }

    func testStreamingStillHidesTrailingIncompleteImage() {
        let text = "Intro\n\n![screenshot](file:///tmp/a.png"
        let visible = StreamingMarkdownReveal.visibleTarget(from: text)
        XCTAssertEqual(visible, "Intro")
        XCTAssertFalse(visible.contains("file://"))
    }

    func testStreamingRevealsCompleteImage() {
        let text = "Intro\n\n![screenshot](file:///tmp/a.png)\n\nDone."
        XCTAssertTrue(StreamingMarkdownReveal.visibleTarget(from: text).contains("Done."))
    }

    func testDeferredFenceHidingSurvivesNonOneToOneLowercasing() {
        // "İ" lowercases to a 2-scalar sequence; index reuse from a lowercased
        // copy used to slice the wrong range (or trap). The text BEFORE the
        // open fence stays visible; the fence body must be hidden.
        let text = "İlk satır\n\n```Mermaid\ngraph TD\nA --> B\n"
        let visible = StreamingMarkdownReveal.visibleTarget(from: text)
        XCTAssertEqual(visible, "İlk satır")
        XCTAssertFalse(visible.contains("graph TD"), "trailing open fence must stay hidden")
    }

    func testCompletedUppercaseFenceIsFullyRevealed() {
        let text = "İlk satır\n\n```Mermaid\ngraph TD\nA --> B\n```\n\nDone."
        XCTAssertTrue(StreamingMarkdownReveal.visibleTarget(from: text).contains("Done."))
    }

    func testReasoningStripsGemmaChannelContainer() {
        XCTAssertEqual(displayableReasoningText("<channel>thought\nNeed sources"), "Need sources")
        XCTAssertEqual(
            displayableReasoningText("<channel>analysis<message>Need sources</message></channel>"),
            "Need sources"
        )
    }
}
