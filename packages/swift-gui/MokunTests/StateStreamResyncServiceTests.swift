import XCTest
import MokunGUIKit
@testable import Mokun

@MainActor
final class StateStreamResyncServiceTests: XCTestCase {
    override func tearDown() async throws {
        let service = MokunAPIService.shared
        service.stateRevision.reset()
        service.currentState = nil
        try await super.tearDown()
    }

    func testAPatchWhoseBaseWasDroppedIsNotAppliedAndAFullFrameRecoversTheStream() {
        let service = MokunAPIService.shared
        service.applyFetchedState(state(sessionId: "s1"), resolvingSwitch: false, rev: 10)
        service.currentState?.streamingText = "Hel"

        service.receiveStatePatch(
            ["streamingTextAppend": "lo"], stamp: StatePatchStamp(rev: 11, baseRev: 10, sessionId: "s1"))
        XCTAssertEqual(service.currentState?.streamingText, "Hello")

        // rev 12 was lost; applying "!" on top of "Hello" would be wrong.
        service.receiveStatePatch(
            ["streamingTextAppend": "!"], stamp: StatePatchStamp(rev: 13, baseRev: 12, sessionId: "s1"))
        XCTAssertEqual(service.currentState?.streamingText, "Hello")
        XCTAssertTrue(service.stateRevision.awaitingFullFrame)

        service.applyFetchedState(state(sessionId: "s1"), resolvingSwitch: false, rev: 13)
        service.receiveStatePatch(
            ["streamingTextAppend": "x"], stamp: StatePatchStamp(rev: 14, baseRev: 13, sessionId: "s1"))
        XCTAssertEqual(service.currentState?.streamingText, "x")
    }

    func testAPatchForAnotherSessionIsNotApplied() {
        let service = MokunAPIService.shared
        service.applyFetchedState(state(sessionId: "s1"), resolvingSwitch: false, rev: 1)

        service.receiveStatePatch(
            ["streamingText": "foreign"], stamp: StatePatchStamp(rev: 2, baseRev: 1, sessionId: "s2"))

        XCTAssertNil(service.currentState?.streamingText)
    }

    func testASnapshotOlderThanTheAppliedPatchesIsNotPaintedOverThem() {
        let service = MokunAPIService.shared
        service.applyFetchedState(state(sessionId: "s1"), resolvingSwitch: false, rev: 10)
        service.receiveStatePatch(
            ["generating": true], stamp: StatePatchStamp(rev: 11, baseRev: 10, sessionId: "s1"))

        // The request left before the run started and is answered after its patch.
        service.applyFetchedState(state(sessionId: "s1"), resolvingSwitch: false, rev: 10)

        XCTAssertEqual(service.currentState?.generating, true)
        XCTAssertEqual(service.stateRevision.rev, 11)
    }

    private func state(sessionId: String) -> AgentState {
        AgentState(
            messages: [],
            attachments: [],
            activeModel: "model-a",
            providerHealth: .healthy,
            mcpConnected: 0,
            mcpTotal: 0,
            generating: false,
            generationPhase: nil,
            generationNotice: nil,
            activeSubAgents: [],
            todos: [],
            isPaused: false,
            sessionId: sessionId,
            streamingText: nil,
            streamingReasoning: nil,
            promptProgress: nil,
            tokensPerSecond: nil,
            completionTokens: 0,
            isLoading: false,
            currentView: "chat",
            contextTokens: 0,
            maxContextTokens: 32000,
            activeTool: nil,
            availableModels: [],
            workspaceSummary: "",
            workspaceRoot: "/tmp/project",
            toolDiagnostics: nil,
            pendingPermission: nil,
            pendingUserInput: nil
        )
    }
}
