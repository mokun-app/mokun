import XCTest
@testable import MokunGUIKit

final class ReasoningTextTests: XCTestCase {
    func testStripsGemmaChannelContainerAndThinkTags() {
        XCTAssertEqual(displayableReasoningText("<channel>thought\nNeed sources"), "Need sources")
        XCTAssertEqual(
            displayableReasoningText("<channel>analysis<message>Need sources</message></channel>"),
            "Need sources"
        )
        XCTAssertEqual(displayableReasoningText("<think>Check the dates</think>"), "Check the dates")
        XCTAssertEqual(displayableReasoningText("<thinking>Check the dates</thinking>"), "Check the dates")
        XCTAssertEqual(displayableReasoningText("  <think></think>  "), "")
        XCTAssertEqual(displayableReasoningText(nil), "")
    }

    func testOnlyRealToolEnvelopesAreHidden() {
        XCTAssertEqual(displayableReasoningText(#"{"reasoning":"a","tool_calls":[]}"#), "")
        XCTAssertEqual(displayableReasoningText(#"{"final_message":"a","tool_calls":[]}"#), "")
        XCTAssertEqual(displayableReasoningText("[1] read the file first"), "[1] read the file first")
        XCTAssertEqual(displayableReasoningText("{ the braces are prose }"), "{ the braces are prose }")
        XCTAssertEqual(thinkingPreviewText(#"{"reasoning":"a","tool_calls":[]}"#), "")
        XCTAssertEqual(thinkingPreviewText("[x] still a thought"), "[x] still a thought")
    }

    func testMemoizedLongThoughtsKeepTheirResult() {
        let long = "<think>" + String(repeating: "weigh the options. ", count: 200) + "</think>"
        let first = displayableReasoningText(long)
        XCTAssertFalse(first.contains("<think>"))
        XCTAssertEqual(displayableReasoningText(long), first)
    }

    func testPreviewIsTheStableHeadWithoutFencesOrLineBreaks() {
        XCTAssertEqual(thinkingPreviewText("before\n```swift\nlet a = 1\n```\nafter"), "before after")
        let head = thinkingPreviewText("HEAD" + String(repeating: "x", count: 20), limit: 8)
        XCTAssertTrue(head.hasPrefix("HEAD"))
        XCTAssertTrue(head.hasSuffix("…"))
        XCTAssertEqual(thinkingPreviewText("HEAD" + String(repeating: "x", count: 20) + " more streamed", limit: 8), head)
    }

    func testPreviewWindowDropsAFenceThatClosesPastIt() {
        let text = "intro\n```\n" + String(repeating: "code line\n", count: 2_000) + "```\ntail"
        XCTAssertEqual(thinkingPreviewWindow(text, limit: 92), "intro\n")
        XCTAssertEqual(thinkingPreviewText(text), "intro")
        XCTAssertEqual(thinkingPreviewWindow("short", limit: 92), "short")
    }
}
