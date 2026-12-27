import MokunGUIKit
import Foundation

/// Loads golden IPC JSON under `Mokun/Fixtures/` for `#Preview` and decode tests.
/// Fixtures mirror Companion captures; regenerate when `IPC_PROTOCOL_VERSION` bumps.
enum PreviewFixtures {
    private struct ListSessionsEnvelope: Decodable {
        struct Result: Decodable {
            let sessions: [SessionSummary]
        }
        let result: Result
    }

    static var bundle: Bundle { Bundle(for: PreviewFixturesMarker.self) }

    static func data(named name: String, extension ext: String = "json") throws -> Data {
        guard let url = bundle.url(forResource: name, withExtension: ext, subdirectory: "Fixtures")
            ?? bundle.url(forResource: name, withExtension: ext)
        else {
            throw PreviewFixtureError.missingResource(name: "\(name).\(ext)")
        }
        return try Data(contentsOf: url)
    }

    static func decodeAgentState(named name: String = "state") throws -> AgentState {
        try JSONDecoder().decode(AgentState.self, from: data(named: name))
    }

    static func decodeSessionSummaries(named name: String = "listSessions") throws -> [SessionSummary] {
        try JSONDecoder().decode(ListSessionsEnvelope.self, from: data(named: name)).result.sessions
    }

    /// `listSkillHookTrust` IPC response (`result` is a bare approval array).
    static func decodeSkillHookApprovals(named name: String = "listSkillHookTrust") throws -> [SkillHookApproval] {
        let envelope = try JSONSerialization.jsonObject(with: data(named: name)) as? [String: Any]
        return try SkillHookApproval.decodeList(from: envelope?["result"])
    }

    /// `listChatFiles` IPC response (session files + project library).
    static func decodeChatFilesListing(
        named name: String = "listChatFiles",
        sessionId: String = "session_preview"
    ) throws -> ChatFilesListing {
        let envelope = try JSONSerialization.jsonObject(with: data(named: name)) as? [String: Any]
        return try ChatFilesListing.decode(envelope?["result"], sessionId: sessionId)
    }

    // MARK: - Sample chrome (Swift-built; not every field lives in state.json)

    static func sampleUserMessage(
        id: String = "msg_preview_user",
        order: Int = 2,
        text: String = "Summarize what Phase 8 should deliver."
    ) -> StoreMessage {
        storeMessage(id: id, order: order, role: .user, text: text)
    }

    static func sampleFinishedAssistantMessage() -> StoreMessage {
        let turn = LiveTurnPresentation(
            turnId: "turn_preview_finished",
            steps: [
                TurnStepSnapshot(
                    id: "step_think",
                    kind: .thinking,
                    phase: .completed,
                    title: "Thought",
                    summary: "Scoped the preview fixture plane.",
                    subtitle: nil,
                    icon: .tool,
                    reasoning: "Keep previews fixture-backed without a live runtime.",
                    toolCallId: nil,
                    toolName: nil,
                    argsPreview: nil,
                    startedAt: 1_700_000_100,
                    completedAt: 1_700_000_140,
                    thinkingDurationMs: 400
                ),
                TurnStepSnapshot(
                    id: "step_answer",
                    kind: .answer,
                    phase: .completed,
                    title: "Answer",
                    summary: "Phase 8 ships fixtures + five chrome previews.",
                    subtitle: nil,
                    icon: .document,
                    reasoning: nil,
                    toolCallId: nil,
                    toolName: nil,
                    argsPreview: nil,
                    startedAt: 1_700_000_140,
                    completedAt: 1_700_000_180
                )
            ],
            startedAt: 1_700_000_100,
            collapseSummary: "Thought · Answer"
        )
        var message = storeMessage(
            id: "msg_preview_assistant",
            order: 3,
            role: .assistant,
            text: """
            Phase 8 adds `Mokun/Fixtures` plus `#Preview` coverage for empty chat, \
            a finished turn with `turnPresentation`, a live streaming row, the session \
            list row, and the composer toolbar — without launching the runtime.
            """,
            reasoning: "Fixture-backed samples keep the canvas honest."
        )
        message.turnPresentation = turn
        return message
    }

    static func sampleLiveTurnSteps() -> [TurnStepSnapshot] {
        [
            TurnStepSnapshot(
                id: "live_think",
                kind: .thinking,
                phase: .completed,
                title: "Thought",
                summary: "Drafting the streaming answer.",
                subtitle: nil,
                icon: .tool,
                reasoning: "Keep the live rail short for canvas previews.",
                toolCallId: nil,
                toolName: nil,
                argsPreview: nil,
                startedAt: 1_700_000_200,
                completedAt: 1_700_000_230,
                thinkingDurationMs: 300
            ),
            TurnStepSnapshot(
                id: "live_read",
                kind: .tool,
                phase: .running,
                title: "Reading PreviewFixtures.swift",
                summary: "Reading PreviewFixtures.swift",
                subtitle: "PreviewSupport",
                icon: .read,
                reasoning: nil,
                toolCallId: "tc_preview_read",
                toolName: "read_file",
                argsPreview: "PreviewFixtures.swift",
                startedAt: 1_700_000_230
            )
        ]
    }

    static func sampleSessionSummary() -> SessionSummary {
        (try? decodeSessionSummaries().first) ?? SessionSummary(
            id: "preview-session",
            title: "Preview session",
            updatedAt: Date().timeIntervalSince1970 * 1000,
            messageCount: 3,
            projectName: "Chat Workspace",
            workspaceRoot: "/tmp/mokun-preview-workspace"
        )
    }

    private static func storeMessage(
        id: String,
        order: Int,
        role: StoreRole,
        text: String,
        reasoning: String? = nil
    ) -> StoreMessage {
        StoreMessage(
            id: id,
            order: order,
            role: role,
            text: text,
            reasoning: reasoning,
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

enum PreviewFixtureError: Error, CustomStringConvertible {
    case missingResource(name: String)

    var description: String {
        switch self {
        case .missingResource(let name):
            return "Missing fixture resource: \(name)"
        }
    }
}

/// Anchor type so `Bundle(for:)` resolves the app (or test-host) bundle that owns Fixtures.
private final class PreviewFixturesMarker {}
