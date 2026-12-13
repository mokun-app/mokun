import XCTest
@testable import Mokun

final class ToolActivityParserTests: XCTestCase {
    func testSyntheticPresentationsShareTheFallbackIconFamilies() {
        XCTAssertEqual(presentationIcon(forToolName: "workspace_read_symbol"), .read)
        XCTAssertEqual(presentationIcon(forToolName: "workspace_edit_anchored"), .write)
        XCTAssertEqual(presentationIcon(forToolName: nil), .tool)
    }

    func testWebPreviewKeepsOnlyHttpAndHttpsLinks() throws {
        let preview = try XCTUnwrap(ToolWebPreviewData.fromActions(
            ["URL: httpx://tracker.example/a", "URL: https://docs.example/guide"],
            queryLabel: nil,
            toolName: "web_fetch"
        ))
        XCTAssertEqual(preview.results.map(\.url), ["https://docs.example/guide"])
    }

    func testToolDisplayNameCleansMCPNames() {
        XCTAssertEqual(toolDisplayName("mcp__github__create_pull_request"), "Github Create Pull Request")
    }

    func testStructuredPartialOutcomeIsTerminalAndOverridesLegacyText() throws {
        let json = """
        {"id":"t1","order":0,"role":"tool","text":"working...","createdAt":1700000000,
         "toolName":"create_document","toolOutcome":{"status":"ok_partial","fidelity":{
         "requested":{"tables":2},"delivered":{"tables":1},"dropped":[],"normalizations":[]}}}
        """
        let message = try JSONDecoder().decode(StoreMessage.self, from: Data(json.utf8))
        XCTAssertEqual(toolStatus(for: message), "Partial")
    }

    func testOldMessagesStillDecodeWithoutOutcome() throws {
        let json = """
        {"id":"t1","order":0,"role":"tool","text":"✓ Done","createdAt":1700000000}
        """
        let message = try JSONDecoder().decode(StoreMessage.self, from: Data(json.utf8))
        XCTAssertNil(message.toolOutcome)
        XCTAssertEqual(toolStatus(for: message), "Done")
    }

    func testFallbackTitleUsesToolNameNotGlyphText() {
        let message = toolMessage(
            id: "t1",
            order: 0,
            toolName: "workspace_read",
            text: "⚙ reading src/foo.ts..."
        )
        let presentation = toolActivityPresentation(for: message)
        XCTAssertEqual(presentation.title, "Read")
        XCTAssertFalse(presentation.title.contains("⚙"))
    }

    func testFallbackIconUsesPresentationFamilies() {
        XCTAssertEqual(legacyFallbackPresentationIcon(for: "workspace_read"), .read)
        XCTAssertEqual(legacyFallbackPresentationIcon(for: "workspace_replace"), .write)
        XCTAssertEqual(legacyFallbackPresentationIcon(for: "shell_exec"), .terminal)
        XCTAssertEqual(legacyFallbackPresentationIcon(for: "web_search"), .search)
        XCTAssertEqual(toolIconName(for: "workspace_read"), presentationSymbolName(.read))
        XCTAssertEqual(toolIconName(for: "git_status"), presentationSymbolName(.git))
    }

    func testStripLegacyHarnessToolChromeSanitizesOutputOnly() {
        XCTAssertEqual(stripLegacyHarnessToolChrome("⚙ creating…"), "creating…")
        XCTAssertEqual(stripLegacyHarnessToolChrome("plain text"), "plain text")
    }

    private func toolMessage(id: String, order: Int, toolName: String, text: String) -> StoreMessage {
        StoreMessage(
            id: id,
            order: order,
            role: .tool,
            text: text,
            reasoning: nil,
            createdAt: 1_700_000_000 + Double(order),
            agentId: nil,
            toolName: toolName,
            toolCallId: nil,
            toolCalls: nil,
            attachmentPaths: nil,
            documentAttachments: nil,
            isError: nil,
            checkpointRunId: nil,
            citations: nil,
            inlineWidget: nil
        )
    }
}
