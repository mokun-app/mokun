import XCTest
@testable import Mokun

/// Scar 1 — Settling vs committed assistant double-show.
@MainActor
final class ChatSettlingRevealTests: XCTestCase {
    func testSettlingFilterHidesCommittedBubbleId() {
        let viewModel = ChatTimelineViewModel()
        viewModel.settlingReveal = SettlingAssistantReveal(
            assistantMessageId: "a-final",
            text: "done",
            reasoning: nil
        )
        let settlingId = viewModel.settlingAssistantIdForFilter(generationPhase: "idle")
        XCTAssertEqual(settlingId, "a-final")
        XCTAssertTrue(
            ChatChromePolicy.settlingHidesAssistant(
                settlingAssistantId: settlingId,
                assistantMessageId: "a-final"
            ),
            "Scar 1: committed bubble must stay filtered while settling StreamingRow types"
        )
        XCTAssertFalse(
            ChatChromePolicy.settlingHidesAssistant(
                settlingAssistantId: settlingId,
                assistantMessageId: "a-other"
            )
        )
    }

    func testCaptureSettlingRevealRequiresAssistantIdAndContent() {
        let viewModel = ChatTimelineViewModel()
        viewModel.captureSettlingReveal(
            streamingText: "  hello  ",
            streamingReasoning: nil,
            lastAssistantId: "a1"
        )
        XCTAssertEqual(viewModel.settlingReveal?.assistantMessageId, "a1")
        XCTAssertEqual(viewModel.settlingReveal?.text, "hello")

        viewModel.captureSettlingReveal(
            streamingText: "   ",
            streamingReasoning: nil,
            lastAssistantId: "a1"
        )
        XCTAssertNil(viewModel.settlingReveal)

        viewModel.captureSettlingReveal(
            streamingText: "hi",
            streamingReasoning: nil,
            lastAssistantId: nil
        )
        XCTAssertNil(viewModel.settlingReveal)
    }

    func testTerminalPhaseClearsSettlingFilter() {
        let viewModel = ChatTimelineViewModel()
        viewModel.settlingReveal = SettlingAssistantReveal(
            assistantMessageId: "a1",
            text: "x",
            reasoning: nil
        )
        XCTAssertNil(viewModel.settlingAssistantIdForFilter(generationPhase: "stopped"))
    }
}
