import XCTest
@testable import Mokun

final class ChatInputOptimisticStateTests: XCTestCase {
    func testAppendsUserMessageAndMarksStateAsGenerating() {
        let original = state(messages: [
            message(id: "a1", order: 4, role: .assistant, text: "Ready")
        ])
        let now = Date(timeIntervalSince1970: 1_700_000_123.456)

        let updated = ChatInputOptimisticState.appendingUserMessage(
            text: "Please continue",
            to: original,
            now: now
        )

        XCTAssertEqual(updated.messages.count, 2)
        XCTAssertEqual(updated.messages.last?.id, "msg_1700000123456_5")
        XCTAssertEqual(updated.messages.last?.order, 5)
        XCTAssertEqual(updated.messages.last?.role, .user)
        XCTAssertEqual(updated.messages.last?.text, "Please continue")
        XCTAssertEqual(updated.messages.last?.createdAt, now.timeIntervalSince1970)
        XCTAssertTrue(updated.generating)
        XCTAssertTrue(updated.isLoading)
        XCTAssertFalse(updated.isPaused)
        XCTAssertEqual(updated.sessionId, original.sessionId)
        XCTAssertEqual(updated.activeModel, original.activeModel)
    }

    func testAttachmentOnlySendShowsChipsImmediately() {
        let updated = ChatInputOptimisticState.appendingUserMessage(
            text: "",
            imagePaths: ["/durable/a1.png"],
            documents: [StoreDocumentAttachment(id: "a2", filename: "report.pdf", chars: 10, originalPath: nil)],
            to: state(messages: [])
        )

        XCTAssertEqual(updated.messages.last?.attachmentPaths, ["/durable/a1.png"])
        XCTAssertEqual(updated.messages.last?.documentAttachments?.map(\.filename), ["report.pdf"])
        let textOnly = ChatInputOptimisticState.appendingUserMessage(text: "hi", to: state(messages: []))
        XCTAssertNil(textOnly.messages.last?.attachmentPaths)
        XCTAssertNil(textOnly.messages.last?.documentAttachments)
    }

    private func state(messages: [StoreMessage]) -> AgentState {
        AgentState(
            messages: messages,
            attachments: [],
            activeModel: "model-a",
            providerHealth: .healthy,
            mcpConnected: 1,
            mcpTotal: 2,
            generating: false,
            generationPhase: nil,
            generationNotice: nil,
            activeSubAgents: [],
            todos: [],
            isPaused: true,
            sessionId: "session-1",
            streamingText: "stream",
            streamingReasoning: "reasoning",
            promptProgress: 0.4,
            tokensPerSecond: 12.5,
            completionTokens: 42,
            isLoading: false,
            currentView: "chat",
            contextTokens: 1200,
            maxContextTokens: 32000,
            activeTool: "shell",
            activeToolCallId: nil,
            availableModels: ["model-a", "model-b"],
            workspaceSummary: "workspace",
            workspaceRoot: "/tmp/project",
            toolDiagnostics: nil,
            pendingPermission: nil,
            pendingUserInput: nil
        )
    }

    private func message(id: String, order: Int, role: StoreRole, text: String) -> StoreMessage {
        StoreMessage(
            id: id,
            order: order,
            role: role,
            text: text,
            reasoning: nil,
            createdAt: 1_700_000_000 + Double(order),
            agentId: nil,
            toolName: nil,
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
