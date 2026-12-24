import XCTest
@testable import Mokun

@MainActor
final class BufferedStreamingPresenterTests: XCTestCase {
    func testInstantRevealCompletesImmediately() {
        let presenter = BufferedStreamingPresenter()
        presenter.update(
            text: "Hello world",
            reasoning: nil,
            hideActiveTrailingTables: false,
            instantReveal: true
        )
        XCTAssertTrue(presenter.isRevealComplete)
        XCTAssertEqual(presenter.visibleText, "Hello world")
        XCTAssertTrue(presenter.hasVisibleText)
    }

    func testRetargetAppendKeepsRevealedPrefix() {
        let presenter = BufferedStreamingPresenter()
        presenter.update(text: "Hello", reasoning: nil, instantReveal: true)
        XCTAssertEqual(presenter.visibleText, "Hello")

        presenter.update(text: "Hello world", reasoning: nil, instantReveal: true)
        XCTAssertEqual(presenter.visibleText, "Hello world")
        XCTAssertTrue(presenter.isRevealComplete)
    }

    func testPlainAppendFallsBackWhenToolMarkupBegins() {
        let presenter = BufferedStreamingPresenter()
        presenter.update(text: "Hello", reasoning: nil, instantReveal: true)
        presenter.update(text: "Hello world", reasoning: nil, instantReveal: true)
        XCTAssertEqual(presenter.visibleText, "Hello world")

        presenter.update(text: "Hello world<tool_call>", reasoning: nil, instantReveal: true)
        XCTAssertEqual(presenter.visibleText, "Hello world")

        presenter.update(text: "Hello world<tool_call>x</tool_call>!", reasoning: nil, instantReveal: true)
        XCTAssertEqual(presenter.visibleText, "Hello world!")
    }

    func testRetargetAppendAndGraphemeRewriteKeepExactVisibleText() {
        let presenter = BufferedStreamingPresenter()
        presenter.update(text: "Hello", reasoning: nil, instantReveal: true)
        presenter.update(text: "Hello world", reasoning: nil, instantReveal: true)
        XCTAssertEqual(presenter.visibleText, "Hello world")

        // Appending a combining mark changes the last Character boundary and
        // must take the rewrite path rather than append a stale grapheme.
        let graphemeRewrite = "Hello worl" + "d\u{301}"
        presenter.update(text: graphemeRewrite, reasoning: nil, instantReveal: true)
        XCTAssertEqual(presenter.visibleText, graphemeRewrite)
    }

    func testRetargetRewriteShrinksVisibleTextToSharedPrefix() {
        let presenter = BufferedStreamingPresenter()
        presenter.update(text: "Alpha beta", reasoning: nil, instantReveal: true)
        presenter.update(text: "Alpha gamma", reasoning: nil, instantReveal: false)
        // Without instant, retarget clamps to shared prefix until the loop catches up.
        XCTAssertTrue(presenter.visibleText.hasPrefix("Alpha"))
        XCTAssertFalse(presenter.visibleText.contains("beta"))
    }

    func testFreezeCompletedParagraphsIntoImmutableSegments() {
        let presenter = BufferedStreamingPresenter()
        presenter.update(
            text: "First paragraph.\n\nSecond paragraph.",
            reasoning: nil,
            hideActiveTrailingTables: false,
            instantReveal: true
        )
        XCTAssertFalse(
            presenter.frozenSegments.isEmpty,
            "Completed \\n\\n blocks should freeze so the typewriter only re-renders the tail"
        )
        XCTAssertTrue(presenter.isRevealComplete)
        XCTAssertEqual(presenter.visibleText, "First paragraph.\n\nSecond paragraph.")
    }

    func testResetClearsFrozenAndTailState() {
        let presenter = BufferedStreamingPresenter()
        presenter.update(text: "Hi", reasoning: "think", instantReveal: true)
        presenter.reset()
        XCTAssertTrue(presenter.frozenSegments.isEmpty)
        XCTAssertEqual(presenter.tailText, "")
        XCTAssertFalse(presenter.hasVisibleReasoning)
        XCTAssertEqual(presenter.reasoningPreview, "")
        XCTAssertFalse(presenter.hasVisibleText)
        XCTAssertFalse(presenter.isRevealComplete)
    }

    func testReasoningChannelFreezesSegmentsAndKeepsBoundedWindow() {
        let presenter = BufferedStreamingPresenter()
        let paragraph = String(repeating: "Considering the layout carefully. ", count: 30)
        let thought = (0..<40).map { "Step \($0): \(paragraph)" }.joined(separator: "\n\n")
        presenter.update(text: "", reasoning: "<think>" + thought, instantReveal: true)

        XCTAssertTrue(presenter.hasVisibleReasoning)
        XCTAssertTrue(presenter.reasoningOmitsEarlier, "Live window must drop the oldest frozen segments")
        let retained = presenter.reasoningSegments.map(\.text.count).reduce(0, +)
        XCTAssertLessThanOrEqual(retained, maximumLiveReasoningRenderCharacters + paragraph.count + 20)
        XCTAssertTrue(presenter.reasoningTail.hasPrefix("Step 39"))
        XCTAssertFalse(presenter.reasoningTail.contains("<think>"))
        XCTAssertTrue(presenter.reasoningPreview.hasPrefix("Step 0:"), "Preview comes from the head")
    }

    func testReasoningStructuredToolEnvelopeStaysHidden() {
        let presenter = BufferedStreamingPresenter()
        presenter.update(
            text: "",
            reasoning: #"{"tool_calls":[{"name":"x"}],"reasoning":"hidden"}"#,
            instantReveal: true
        )
        XCTAssertFalse(presenter.hasVisibleReasoning)
    }

    func testHiddenAppSnapsInsteadOfPacing() async {
        // Nobody watching: an ordinary answer (below the snap threshold) is
        // revealed whole on the first frame instead of typed out.
        let presenter = BufferedStreamingPresenter(isAppVisible: { false })
        presenter.update(text: String(repeating: "a", count: 600), reasoning: nil)

        await waitUntil("reveal complete") { presenter.isRevealComplete }
        XCTAssertEqual(presenter.revealedCharCount, 600)
    }

    func testEmptyUpdateAfterContentResets() {
        let presenter = BufferedStreamingPresenter()
        presenter.update(text: "Hi", reasoning: nil, instantReveal: true)
        presenter.update(text: "", reasoning: nil, instantReveal: true)
        XCTAssertFalse(presenter.hasVisibleText)
    }
}

final class StreamFreezeBufferTests: XCTestCase {
    func testLongTightListFreezesBeforeATopLevelItem() {
        var buffer = StreamFreezeBuffer()
        let list = (1...200).map { "\($0). Item number \($0) with some descriptive text" }.joined(separator: "\n")
        buffer.retarget(list)
        buffer.revealAll()
        XCTAssertFalse(buffer.segments.isEmpty, "A list without blank lines must not stay one giant tail")
        XCTAssertLessThan(buffer.tail.count, StreamFreezeBuffer.longBlockSplitChars + 200)
        XCTAssertTrue(buffer.tail.first?.isNumber == true, "Tail starts at a list item")
        XCTAssertEqual(
            buffer.visibleText.replacingOccurrences(of: "\n\n", with: "\n"),
            list
        )
    }

    func testAppendAcrossGraphemeJoinTakesRewritePath() {
        var buffer = StreamFreezeBuffer()
        buffer.retarget("Cafe")
        buffer.revealAll()
        buffer.retarget("Cafe\u{301}!")
        buffer.revealAll()
        XCTAssertEqual(buffer.visibleText, "Cafe\u{301}!")
        XCTAssertEqual(buffer.chars.count, 5)
    }

    func testAShorterInnerFenceDoesNotEndTheFrozenFence() {
        var buffer = StreamFreezeBuffer()
        buffer.retarget("````md\n```\n\nstill code\n")
        buffer.revealAll()
        XCTAssertTrue(buffer.segments.isEmpty, "The blank line is inside the four-backtick fence")
    }

    func testAMidFenceSplitReopensWithTheSameRun() {
        var buffer = StreamFreezeBuffer()
        let code = "~~~~md\n" + (1...400).map { "line \($0) inside code" }.joined(separator: "\n")
        buffer.retarget(code)
        buffer.revealAll()
        XCTAssertFalse(buffer.segments.isEmpty)
        for segment in buffer.segments {
            XCTAssertTrue(segment.text.hasPrefix("~~~~md\n"))
            XCTAssertTrue(segment.text.hasSuffix("\n~~~~"))
        }
    }

    func testCodeFenceIsNotSplitAtAListLikeLine() {
        var buffer = StreamFreezeBuffer()
        let code = "```\n" + (1...400).map { "- line \($0) inside code" }.joined(separator: "\n")
        buffer.retarget(code)
        buffer.revealAll()
        // Mid-fence splits keep the fence valid on both sides.
        for segment in buffer.segments {
            XCTAssertTrue(segment.text.hasPrefix("```"))
            XCTAssertTrue(segment.text.hasSuffix("```"))
        }
    }
}

final class StreamTextPreparerTests: XCTestCase {
    private func normalized(_ text: String) -> String {
        text.replacingOccurrences(of: #"\n[ \t]*\n\s*"#, with: "\n\n", options: .regularExpression)
    }

    private let documents: [String] = [
        "Intro paragraph.\n\nSecond paragraph with `code`.\n\n```swift\nlet x = 1\n\nlet y = 2\n```\n\nAfter the fence.\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nDone.",
        "Plain start.\n\nThen a tool call <tool_call>{\"name\":\"x\"}</tool_call> and more.\n\nTail text.",
        "Math intro.\n\n$$\na^2\n\nb^2\n$$\n\nAfter math. ![img](file:///tmp/a.png)\n\nEnd",
        "   leading spaces\n\n    indented code\n\nnormal\n\n[tools]\n{\"x\":1}\n[/tools]\n\nafter",
        "A\n\n```mermaid\ngraph TD\nA-->B\n```\n\nB <|channel|>final<|message|>shown answer"
    ]

    func testIncrementalMatchesFullPipelineAtEveryChunking() {
        for channel in [StreamTextPreparer.Channel.answer, .reasoning] {
            for document in documents {
                for chunk in [1, 3, 7, 40] {
                    var preparer = StreamTextPreparer(channel: channel)
                    let chars = Array(document)
                    var end = 0
                    while end < chars.count {
                        end = min(chars.count, end + chunk)
                        let prefix = String(chars[0..<end])
                        let incremental = preparer.prepare(prefix)
                        let full = StreamTextPreparer.fullPipeline(prefix, channel: channel)
                        XCTAssertEqual(
                            normalized(incremental.visible), normalized(full.visible),
                            "channel \(channel) chunk \(chunk) prefix: \(prefix.debugDescription)"
                        )
                        XCTAssertEqual(incremental.bufferingTable, full.bufferingTable)
                    }
                }
            }
        }
    }

    func testRewriteOfScannedPrefixResetsState() {
        var preparer = StreamTextPreparer(channel: .answer)
        _ = preparer.prepare("First paragraph.\n\nSecond paragraph.")
        let rewritten = preparer.prepare("Other start.\n\nSecond paragraph.")
        XCTAssertEqual(rewritten.visible, "Other start.\n\nSecond paragraph.")
    }
}
