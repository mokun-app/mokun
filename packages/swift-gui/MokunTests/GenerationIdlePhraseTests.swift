import XCTest
@testable import Mokun

final class GenerationIdlePhraseTests: XCTestCase {
    private let referenceDate = Date(timeIntervalSinceReferenceDate: 0)

    func testSubmitTopicPicksItsPoolInEitherMode() {
        let chat = generationIdlePhrase(at: referenceDate, mode: .chat, submitTopic: .bug)
        XCTAssertEqual(chat, generationIdlePhrase(at: referenceDate, mode: .code, submitTopic: .bug))
        XCTAssertFalse(chatGeneralPhrases.contains(chat), "a bug submit must not read the general pool")
        XCTAssertFalse(codeGeneralPhrases.contains(chat), "a bug submit must not read the general pool")
    }

    func testResearchHasNoWorkingLinePoolOfItsOwn() {
        XCTAssertEqual(
            generationIdlePhrase(at: referenceDate, mode: .chat, submitTopic: .research),
            generationIdlePhrase(at: referenceDate, mode: .chat)
        )
    }

    // Membership + determinism instead of exact strings: the selected index is
    // hash % phrases.count, so pinning one phrase breaks every time someone
    // adds a phrase to the pool.
    func testChatModeUsesChatFallbackPhrase() {
        let phrase = generationIdlePhrase(at: referenceDate, mode: .chat)
        XCTAssertTrue(chatGeneralPhrases.contains(phrase), "not a chat phrase: \(phrase)")
        XCTAssertEqual(
            phrase,
            generationIdlePhrase(at: referenceDate, mode: .chat),
            "same date must yield the same phrase"
        )
    }

    func testCodeModeUsesCodeFallbackPhrase() {
        let phrase = generationIdlePhrase(at: referenceDate, mode: .code)
        XCTAssertTrue(codeGeneralPhrases.contains(phrase), "not a code phrase: \(phrase)")
        XCTAssertEqual(
            phrase,
            generationIdlePhrase(at: referenceDate, mode: .code),
            "same date must yield the same phrase"
        )
    }

    func testActiveToolLabelUsesModeSpecificWorkspaceLanguage() {
        XCTAssertEqual(generationActiveToolLabel("workspace_read", mode: .chat), "Reading…")
        XCTAssertEqual(generationActiveToolLabel("workspace_read", mode: .code), "Reading the code…")
    }

    func testActiveToolLabelNormalizesToolName() {
        XCTAssertEqual(generationActiveToolLabel("GIT_PUSH", mode: .code), "Pushing branch…")
        XCTAssertEqual(generationActiveToolLabel("MCP_FETCH", mode: .chat), "Using a tool…")
    }

    func testActiveToolLabelCoversQaArtifactsAndBrowserWork() {
        XCTAssertEqual(
            generationActiveToolLabel("workspace_verify_project", mode: .code),
            "Verifying project…"
        )
        XCTAssertEqual(
            generationActiveToolLabel("validate_artifact", mode: .chat),
            "Checking file…"
        )
        XCTAssertEqual(
            generationActiveToolLabel("mcp_playwright_browser_navigate", mode: .code),
            "Driving browser…"
        )
    }

    func testEffectiveTodoStatusKeepsLastItemInProgressWhileGenerating() {
        let todos = [
            TodoItem(id: "1", content: "Build canvas", status: "completed")
        ]
        XCTAssertEqual(effectiveTodoStatus(todos[0], in: todos, isGenerating: true), "in_progress")
        XCTAssertEqual(effectiveTodoStatus(todos[0], in: todos, isGenerating: false), "completed")
        XCTAssertEqual(effectiveTodoCompletedCount(todos, isGenerating: true), 0)
    }
}
