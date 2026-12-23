import Observation
import XCTest
@testable import Mokun

/// The other half of the `statePatch` wire contract. The runtime asserts its
/// `PATCHABLE_STATE_KEYS` against `contracts/agent-state-patchable-keys.json`
/// (`state-broadcaster.test.ts`); this asserts the client's applier table
/// against the same file.
///
/// Without this pairing a key added on one side just stops updating on the
/// other — silently, which is exactly how `taskBudget` stayed invisible.
@MainActor
final class AgentStatePatchContractTests: XCTestCase {

    private func contractKeys() throws -> Set<String> {
        // MokunTests/… → packages/swift-gui → packages → repo root
        var root = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()  // MokunTests
            .deletingLastPathComponent()  // swift-gui
            .deletingLastPathComponent()  // packages
            .deletingLastPathComponent()  // repo root
        root.appendPathComponent("contracts/agent-state-patchable-keys.json")

        let data = try Data(contentsOf: root)
        let json = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        let keys = try XCTUnwrap(json?["keys"] as? [String])
        return Set(keys)
    }

    func testApplierTableMatchesTheSharedContract() throws {
        let contract = try contractKeys()
        let implemented = AgentStatePatchPlane.patchableKeys

        XCTAssertEqual(
            implemented.subtracting(contract), [],
            "the client applies keys the runtime never sends — stale entries"
        )
        XCTAssertEqual(
            contract.subtracting(implemented), [],
            "the runtime sends keys the client ignores — those fields freeze in the GUI"
        )
    }

    func testUnknownKeysAreReported() {
        let unknown = AgentStatePatchPlane.unknownKeys(
            in: ["generating": true, "somethingNewFromANewerRuntime": 1]
        )
        XCTAssertEqual(unknown, ["somethingNewFromANewerRuntime"])
    }

    func testTranscriptOlderAvailablePatchAcceptsInitialTrue() {
        let state = Self.baseState()
        XCTAssertFalse(state.transcriptOlderAvailable)
        let patched = AgentStatePatchPlane.apply(
            ["transcriptOlderAvailable": true],
            to: state
        )
        XCTAssertTrue(patched.transcriptOlderAvailable)
    }

    func testTranscriptOlderAvailablePatchDoesNotRearmAfterPrepend() {
        var state = Self.baseState()
        state.transcriptOlderAvailable = false
        state.messages = (0...AgentStateMerge.wireMessageViewport).map { i in
            StoreMessage(
                id: "m\(i)",
                order: i,
                role: .user,
                text: "m\(i)",
                reasoning: nil,
                createdAt: TimeInterval(i),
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
        let patched = AgentStatePatchPlane.apply(
            ["transcriptOlderAvailable": true],
            to: state
        )
        XCTAssertFalse(patched.transcriptOlderAvailable)
    }

    func testMessagesDeltaLandsBeforeTheTranscriptFlagIsJudged() {
        // The delta pushes the transcript past one wire window; the flag must be
        // judged against the length after it, whatever the dictionary order.
        for _ in 0..<20 {
            var state = Self.baseState()
            state.transcriptOlderAvailable = false
            state.messages = (0..<AgentStateMerge.wireMessageViewport).map { Self.message(order: $0) }
            let upsert: [String: Any] = [
                "id": "extra", "order": 500, "role": "assistant", "text": "yo", "createdAt": 1.0
            ]
            let patched = AgentStatePatchPlane.apply(
                ["transcriptOlderAvailable": true, "messagesDelta": ["upsert": [upsert]]],
                to: state
            )
            XCTAssertEqual(patched.messages.count, AgentStateMerge.wireMessageViewport + 1)
            XCTAssertFalse(patched.transcriptOlderAvailable)
        }
    }

    func testReplaceKeyLandsBeforeItsAppendTwin() {
        for _ in 0..<20 {
            var state = Self.baseState()
            state.streamingText = "old"
            let patched = AgentStatePatchPlane.apply(
                ["streamingTextAppend": "!", "streamingText": "fresh"],
                to: state
            )
            XCTAssertEqual(patched.streamingText, "fresh!")
        }
    }

    // MARK: - Copy-with behaviour

    func testUntouchedFieldsSurviveAPatch() {
        var state = Self.baseState()
        state.taskBudget = TaskBudget(
            promptTokens: 10, completionTokens: 5, turns: 1,
            warned: false, halted: false, warnAt: 100, haltAt: 200
        )
        state.usageLedger = UsageLedgerView(
            thisSubmit: UsageScopeTotals(costUsd: 0.012),
            session: UsageLedgerSessionTotals(incomplete: false, eventCount: 1)
        )
        state.harnessObservability = HarnessObservability(normalizations: 4)

        let patched = AgentStatePatchPlane.apply(["generating": true], to: state)

        XCTAssertTrue(patched.generating)
        // The old hand-written rebuild reset anything it forgot to list.
        XCTAssertEqual(patched.taskBudget?.promptTokens, 10)
        XCTAssertEqual(patched.usageLedger?.thisSubmit.costUsd, 0.012)
        XCTAssertEqual(patched.harnessObservability?.normalizations, 4)
        XCTAssertEqual(patched.sessionId, state.sessionId)
        XCTAssertEqual(patched.messages.count, state.messages.count)
    }

    func testNullClearsAnOptionalField() {
        var state = Self.baseState()
        state.streamingText = "partial"
        let patched = AgentStatePatchPlane.apply(["streamingText": NSNull()], to: state)
        XCTAssertNil(patched.streamingText)
    }

    func testStatusFieldsApplyFromAPatchAndClearOnNull() {
        var state = Self.baseState()
        state.activeTodoObligationEpochId = "epoch-1"
        let row: [String: Any] = [
            "provider": "local-server", "isDefault": true, "state": "unreachable", "modelCount": 0,
            "lastError": "connection refused"
        ]
        let attachment: [String: Any] = ["id": "att-1", "label": "notes.txt"]

        let patched = AgentStatePatchPlane.apply(
            [
                "mcpConnected": 2, "mcpTotal": 3, "maxContextTokens": 32_768,
                "contextWindowSource": "discovered", "workspaceSummary": "A small notes app.",
                "chatThinkingEffective": "high",
                "activeTodoObligationEpochId": NSNull(),
                "providerCatalogStatus": [row], "attachments": [attachment]
            ],
            to: state
        )
        XCTAssertEqual(patched.mcpConnected, 2)
        XCTAssertEqual(patched.mcpTotal, 3)
        XCTAssertEqual(patched.maxContextTokens, 32_768)
        XCTAssertEqual(patched.contextWindowSource, "discovered")
        XCTAssertEqual(patched.workspaceSummary, "A small notes app.")
        XCTAssertEqual(patched.chatThinkingEffective, "high")
        XCTAssertNil(patched.activeTodoObligationEpochId)
        XCTAssertEqual(patched.providerCatalogStatus.map(\.provider), ["local-server"])
        XCTAssertEqual(patched.providerCatalogStatus.first?.state, .unreachable)
        XCTAssertEqual(patched.attachments.map(\.id), ["att-1"])

        let cleared = AgentStatePatchPlane.apply(
            ["providerCatalogStatus": NSNull(), "attachments": NSNull()],
            to: patched
        )
        XCTAssertTrue(cleared.providerCatalogStatus.isEmpty)
        XCTAssertTrue(cleared.attachments.isEmpty)
    }

    func testLocalEngineAppliesFromAPatchAndClearsOnNull() throws {
        let status: [String: Any] = [
            "phase": "ready", "model": "acme/Finch-4B-GGUF:Q4_K_M", "usedMiB": 5_120,
            "downloads": [[
                "id": "acme/Finch-9B-GGUF:Q6_K", "name": "Finch 9B", "maker": "acme", "quant": "Q6_K",
                "phase": "failed",
                "bytes": 25, "totalBytes": 100, "failure": "disk-full", "missingBytes": 75
            ]],
            "suggestions": ["phase": "a phase of a newer runtime"]
        ]
        let patched = AgentStatePatchPlane.apply(["localEngine": status], to: Self.baseState())
        let engine = try XCTUnwrap(patched.localEngine)
        XCTAssertEqual(engine.phase, .ready)
        XCTAssertEqual(engine.downloads.first?.failure, .diskFull)
        XCTAssertEqual(engine.downloads.first?.fraction, 0.25)
        XCTAssertEqual(engine.suggestions?.phase, .looking)
        XCTAssertNil(AgentStatePatchPlane.apply(["localEngine": NSNull()], to: patched).localEngine)
    }

    func testStreamingReasoningAppendConcatenates() {
        var state = Self.baseState()
        state.streamingReasoning = "think"
        let patched = AgentStatePatchPlane.apply(
            ["streamingReasoningAppend": "ing further"],
            to: state
        )
        XCTAssertEqual(patched.streamingReasoning, "thinking further")
    }

    func testLargeStreamingReasoningAppendsStayCompleteAndRenderBoundedTail() {
        var state = Self.baseState()
        let delta = String(repeating: "x", count: 512)
        for _ in 0..<512 {
            AgentStatePatchPlane.apply(
                ["streamingReasoningAppend": delta],
                to: &state
            )
        }

        let expected = String(repeating: "x", count: 512 * 512)
        XCTAssertEqual(state.streamingReasoning, expected)

        let withTail = (state.streamingReasoning ?? "") + "LATEST_SENTINEL"
        let rendered = boundedLiveReasoningTail(withTail)
        XCTAssertLessThanOrEqual(rendered.count, maximumLiveReasoningRenderCharacters)
        XCTAssertTrue(rendered.hasSuffix("LATEST_SENTINEL"))
        XCTAssertEqual(state.streamingReasoning, expected)
    }

    func testStreamingTextAppendConcatenatesUnicodeAndCanStartFromEmpty() {
        var state = Self.baseState()
        state.streamingText = "Hello "
        let patched = AgentStatePatchPlane.apply(
            ["streamingTextAppend": "🌍e\u{301}"],
            to: state
        )
        XCTAssertEqual(patched.streamingText, "Hello 🌍e\u{301}")

        let initial = AgentStatePatchPlane.apply(
            ["streamingTextAppend": "🌍"],
            to: Self.baseState()
        )
        XCTAssertEqual(initial.streamingText, "🌍")
    }

    func testStreamingTextReplaceAndClearStillWin() {
        var state = Self.baseState()
        state.streamingText = "old"
        XCTAssertEqual(
            AgentStatePatchPlane.apply(["streamingText": "fresh"], to: state).streamingText,
            "fresh"
        )
        XCTAssertNil(
            AgentStatePatchPlane.apply(["streamingText": NSNull()], to: state).streamingText
        )
    }

    func testStreamingReasoningReplaceStillWins() {
        var state = Self.baseState()
        state.streamingReasoning = "old"
        let patched = AgentStatePatchPlane.apply(
            ["streamingReasoning": "fresh"],
            to: state
        )
        XCTAssertEqual(patched.streamingReasoning, "fresh")
    }

    func testNullOnToolCallRecordsEmptiesRatherThanNils() {
        var state = Self.baseState()
        state.toolCallRecords = [
            ToolCallRecord(
                id: "c1", toolName: "workspace_read", arguments: "{}", status: "finished",
                createdAt: 1, startedAt: 1, finishedAt: 2, result: "ok", error: nil
            )
        ]
        let patched = AgentStatePatchPlane.apply(["toolCallRecords": NSNull()], to: state)
        XCTAssertTrue(patched.toolCallRecords.isEmpty)
    }

    func testIntegerJSONNumbersLandInDoubleFields() {
        // JSON emits 1 rather than 1.0 for a whole number.
        let patched = AgentStatePatchPlane.apply(["tokensPerSecond": 42], to: Self.baseState())
        XCTAssertEqual(patched.tokensPerSecond, 42)
    }

    func testMalformedValueLeavesTheFieldAlone() {
        var state = Self.baseState()
        state.contextTokens = 1234
        let patched = AgentStatePatchPlane.apply(["contextTokens": "not a number"], to: state)
        XCTAssertEqual(patched.contextTokens, 1234, "a bad value must not zero the field")
    }

    func testContextUsageLevelPatchesAndClears() {
        let patched = AgentStatePatchPlane.apply(["contextUsageLevel": "critical"], to: Self.baseState())
        XCTAssertEqual(patched.contextUsageLevel, "critical")
        let cleared = AgentStatePatchPlane.apply(["contextUsageLevel": NSNull()], to: patched)
        XCTAssertNil(cleared.contextUsageLevel)
    }

    func testGenerationFailureKindPatchesAndClears() {
        let patched = AgentStatePatchPlane.apply(
            ["generationPhase": "failed", "generationFailureKind": "model_unloaded"],
            to: Self.baseState()
        )
        XCTAssertEqual(patched.generationFailureKind, "model_unloaded")
        let cleared = AgentStatePatchPlane.apply(
            ["generationPhase": "working", "generationFailureKind": NSNull()],
            to: patched
        )
        XCTAssertNil(cleared.generationFailureKind)
    }

    func testUnknownKeyIsIgnoredWithoutDisturbingTheState() {
        let state = Self.baseState()
        let patched = AgentStatePatchPlane.apply(["neverHeardOfIt": 7], to: state)
        XCTAssertEqual(patched.sessionId, state.sessionId)
        XCTAssertEqual(patched.contextTokens, state.contextTokens)
    }

    func testPredecodedPatchAppliesExactlyLikeTheRawJSONPatch() {
        let raw: [String: Any] = [
            "messagesDelta": ["upsert": [[
                "id": "b", "order": 2, "role": "assistant", "text": "yo", "createdAt": 2.0
            ] as [String: Any]]],
            "liveTurnDelta": [
                "turnId": "t1",
                "upsertSteps": [["id": "s1", "kind": "thinking", "title": "Thinking", "summary": "", "phase": "running", "icon": "tool"] as [String: Any]],
                "startedAt": 5
            ] as [String: Any],
            "toolCallRecords": [[
                "id": "c1", "toolName": "workspace_read", "arguments": "", "status": "running", "createdAt": 1
            ] as [String: Any]],
            "activeSubAgents": [] as [Any],
            "streamingTextAppend": "hi"
        ]
        let prepared = AgentStatePatchPlane.predecoded(raw)
        XCTAssertTrue((prepared["messagesDelta"] as? [String: Any])?["upsert"] is [StoreMessage])
        XCTAssertTrue(prepared["toolCallRecords"] is [ToolCallRecord])

        let fromRaw = AgentStatePatchPlane.apply(raw, to: Self.baseState())
        let fromPrepared = AgentStatePatchPlane.apply(prepared, to: Self.baseState())
        XCTAssertEqual(fromPrepared.messages.map(\.id), fromRaw.messages.map(\.id))
        XCTAssertEqual(fromPrepared.messages.map(\.id), ["b"])
        XCTAssertEqual(fromPrepared.liveTurnPresentation?.steps.map(\.id), fromRaw.liveTurnPresentation?.steps.map(\.id))
        XCTAssertEqual(fromPrepared.liveTurnPresentation?.steps.map(\.id), ["s1"])
        XCTAssertEqual(fromPrepared.toolCallRecords.map(\.id), ["c1"])
        XCTAssertEqual(fromPrepared.streamingText, "hi")
    }

    func testLiveTurnDeltaReplacesAndClearsGroupsAndAnotherTurnStartsWithNone() {
        let group: [String: Any] = [
            "id": "group_s1", "stepIds": ["s1"], "collapses": false, "chips": [] as [Any]
        ]
        let step: [String: Any] = [
            "id": "s1", "kind": "thinking", "title": "Thinking", "summary": "", "phase": "running", "icon": "tool"
        ]
        let first = AgentStatePatchPlane.apply(
            ["liveTurnDelta": ["turnId": "t1", "upsertSteps": [step], "groups": [group], "startedAt": 5] as [String: Any]],
            to: Self.baseState()
        )
        XCTAssertEqual(first.liveTurnPresentation?.groups?.map(\.id), ["group_s1"])

        let untouched = AgentStatePatchPlane.apply(
            ["liveTurnDelta": ["turnId": "t1", "upsertSteps": [] as [Any]] as [String: Any]], to: first
        )
        XCTAssertEqual(untouched.liveTurnPresentation?.groups?.map(\.id), ["group_s1"], "absent = unchanged")

        let cleared = AgentStatePatchPlane.apply(
            ["liveTurnDelta": ["turnId": "t1", "upsertSteps": [] as [Any], "groups": NSNull()] as [String: Any]], to: first
        )
        XCTAssertNil(cleared.liveTurnPresentation?.groups)

        let nextTurn = AgentStatePatchPlane.apply(
            ["liveTurnDelta": ["turnId": "t2", "upsertSteps": [step]] as [String: Any]], to: first
        )
        XCTAssertNil(nextTurn.liveTurnPresentation?.groups, "another turn never inherits the last turn's groups")
    }

    func testMessagesDeltaAppendsAndReplacesById() {
        var state = Self.baseState()
        state.messages = [
            StoreMessage(
                id: "a",
                order: 1,
                role: .user,
                text: "hi",
                reasoning: nil,
                createdAt: 1,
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
        ]

        let upsert: [String: Any] = [
            "id": "b",
            "order": 2,
            "role": "assistant",
            "text": "yo",
            "createdAt": 2.0
        ]
        let patched = AgentStatePatchPlane.apply(
            ["messagesDelta": ["upsert": [upsert]]],
            to: state
        )
        XCTAssertEqual(patched.messages.map(\.id), ["a", "b"])
        XCTAssertEqual(patched.messages.last?.text, "yo")

        let replaced: [String: Any] = [
            "id": "b",
            "order": 2,
            "role": "assistant",
            "text": "updated",
            "createdAt": 2.0
        ]
        let patched2 = AgentStatePatchPlane.apply(
            ["messagesDelta": ["upsert": [replaced], "removeIds": ["a"]]],
            to: patched
        )
        XCTAssertEqual(patched2.messages.map(\.id), ["b"])
        XCTAssertEqual(patched2.messages.first?.text, "updated")
    }

    func testMessagesDeltaDropsOptimisticUserPlaceholder() {
        let optimistic = StoreMessage(
            id: "msg_client_1",
            order: 2,
            role: .user,
            text: "hello",
            reasoning: nil,
            createdAt: 2,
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
        var state = Self.baseState()
        state.messages = [
            StoreMessage(
                id: "a",
                order: 1,
                role: .assistant,
                text: "ready",
                reasoning: nil,
                createdAt: 1,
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
            ),
            optimistic
        ]

        let upsert: [String: Any] = [
            "id": "msg_server_1",
            "order": 2,
            "role": "user",
            "text": "hello",
            "createdAt": 2.0
        ]
        let patched = AgentStatePatchPlane.apply(
            ["messagesDelta": ["upsert": [upsert]]],
            to: state
        )
        XCTAssertEqual(patched.messages.map(\.id), ["a", "msg_server_1"])
    }

    fileprivate static func message(order: Int) -> StoreMessage {
        let json = "{\"id\":\"m\(order)\",\"order\":\(order),\"role\":\"user\",\"text\":\"m\(order)\",\"createdAt\":0}"
        return try! JSONDecoder().decode(StoreMessage.self, from: Data(json.utf8))
    }

    fileprivate static func baseState() -> AgentState {
        AgentState(
            messages: [],
            attachments: [],
            activeModel: "m",
            providerHealth: .healthy,
            mcpConnected: 0,
            mcpTotal: 0,
            generating: false,
            generationPhase: nil,
            generationNotice: nil,
            activeSubAgents: [],
            todos: [],
            isPaused: false,
            sessionId: "s1",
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
            workspaceRoot: "/tmp/p",
            toolDiagnostics: nil,
            pendingPermission: nil,
            pendingUserInput: nil
        )
    }

    func testPendingUserInputDecodesMultiSelect() throws {
        let json = """
        {"id":"q1","kind":"choice","question":"Which DBs?",
         "options":[{"id":"pg","label":"Postgres"},{"id":"sq","label":"SQLite"}],
         "allowFreeform":true,"multiSelect":true}
        """
        let multi = try JSONDecoder().decode(PendingUserInput.self, from: Data(json.utf8))
        XCTAssertTrue(multi.presentation.isMultiSelect)
        XCTAssertTrue(multi.presentation.showsAnswerRow)
        let single = try JSONDecoder().decode(
            PendingUserInput.self,
            from: Data(#"{"id":"q2","question":"Pick","options":[{"id":"a","label":"A"}],"allowFreeform":false}"#.utf8)
        )
        XCTAssertFalse(single.presentation.isMultiSelect)
        XCTAssertFalse(single.presentation.showsAnswerRow)
    }
}

/// Records that an observation fired; `onChange` runs synchronously on the mutating thread.
private final class FireFlag: @unchecked Sendable {
    private(set) var fired = false
    func fire() { fired = true }
}

/// Which readers a patch or a full frame wakes: each reader subscribes through
/// one accessor of `MokunAPIService` and must hear only the groups that own
/// what it shows.
@MainActor
final class ObservationGroupTests: XCTestCase {
    private typealias Group = AgentStatePatchPlane.Group

    private func base(session: String = "s1") -> AgentState {
        var state = AgentStatePatchContractTests.baseState()
        state.sessionId = session
        state.messages = (0..<3).map { AgentStatePatchContractTests.message(order: $0) }
        return state
    }

    private func loaded(_ state: AgentState) -> MokunAPIService {
        let service = MokunAPIService.shared
        service.pendingSwitchSessionId = nil
        service.currentState = state
        return service
    }

    /// Readers by accessor, so a test names who must wake and who must not.
    private func readers(_ service: MokunAPIService) -> [String: () -> Void] {
        [
            "state": { _ = service.currentState },
            "chrome": { _ = service.chromeState },
            "live": { _ = service.liveState },
            "liveTurn": { _ = service.liveTurn },
            "sessionActivity": { _ = service.sessionActivity },
            "workspace": { _ = service.workspace },
            "facts": { _ = service.transcriptFacts },
            "scope": { _ = service.scope }
        ]
    }

    /// Names of the readers woken while `change` runs.
    private func woken(_ service: MokunAPIService, by change: () -> Void) -> Set<String> {
        let flags = readers(service).mapValues { read -> FireFlag in
            let flag = FireFlag()
            withObservationTracking(read, onChange: { [flag] in flag.fire() })
            return flag
        }
        change()
        return Set(flags.filter { $0.value.fired }.keys)
    }

    // MARK: Group table

    func testEveryPatchableKeyHasExactlyOneGroup() {
        var seen = Set<String>()
        for group in Group.allCases {
            let keys = AgentStatePatchPlane.keys(in: group)
            XCTAssertEqual(keys.intersection(seen), [], "\(group) shares keys with an earlier group")
            seen.formUnion(keys)
        }
        XCTAssertEqual(seen, AgentStatePatchPlane.patchableKeys)
    }

    func testGroupTablePlacesKeysWhereTheirReadersLook() {
        XCTAssertEqual(AgentStatePatchPlane.keys(in: .streaming), [
            "streamingText", "streamingTextAppend", "streamingReasoning", "streamingReasoningAppend",
            "tokensPerSecond", "completionTokens", "promptProgress", "cacheHitRatio"
        ])
        XCTAssertEqual(AgentStatePatchPlane.keys(in: .liveTurn), [
            "liveTurnPresentation", "liveTurnDelta", "toolCallRecords", "activeTool", "activeToolCallId",
            "activeSubAgents", "harnessInlineNotice"
        ])
        XCTAssertEqual(AgentStatePatchPlane.keys(in: .sessionActivity), ["sessionActivity", "unseenCompletions"])
        XCTAssertEqual(AgentStatePatchPlane.keys(in: .workspace), [
            "workspaceFilesRevision", "folderIndexProgress", "designSystemImportProgress", "gitStrip", "browserPane"
        ])
        XCTAssertEqual(AgentStatePatchPlane.keys(in: .transcript), ["messagesDelta", "transcriptOlderAvailable", "todos"])
    }

    func testGroupsOfAPatchFollowItsKeysAndIgnoreUnknownOnes() {
        XCTAssertEqual(AgentStatePatchPlane.groups(touchedBy: ["streamingTextAppend": "x"]), [.streaming])
        XCTAssertEqual(
            AgentStatePatchPlane.groups(touchedBy: ["liveTurnDelta": [String: Any](), "generating": true, "streamingText": "x"]),
            [.state, .streaming, .liveTurn]
        )
        XCTAssertEqual(AgentStatePatchPlane.groups(touchedBy: ["neverHeardOfIt": 1]), [])
        XCTAssertTrue(AgentStatePatchPlane.isStreamingOnly(["tokensPerSecond": 3, "streamingText": "x"]))
        XCTAssertFalse(AgentStatePatchPlane.isStreamingOnly([:]))
    }

    // MARK: Patches

    func testPatchWakesOnlyTheReadersOfItsGroups() {
        let service = loaded(base())
        let live: [String: Any] = ["turnId": "t", "upsertSteps": [], "startedAt": 1]
        XCTAssertEqual(woken(service) { service.applyStatePatch(["streamingTextAppend": "x"]) }, ["live"])
        XCTAssertEqual(woken(service) { service.applyStatePatch(["liveTurnDelta": live]) }, ["live", "liveTurn"])
        XCTAssertEqual(woken(service) { service.applyStatePatch(["activeTool": "workspace_read"]) }, ["live", "liveTurn"])
        XCTAssertEqual(woken(service) { service.applyStatePatch(["workspaceFilesRevision": 9]) }, ["live", "workspace"])
        XCTAssertEqual(
            woken(service) { service.applyStatePatch(["sessionActivity": ["s2": ["status": "running", "generating": true]]]) },
            ["live", "sessionActivity"]
        )
        XCTAssertEqual(woken(service) { service.applyStatePatch(["generating": true]) }, ["state", "chrome", "live"])
        XCTAssertEqual(
            woken(service) { service.applyStatePatch(["todos": [["id": "t", "content": "a", "status": "pending"]]]) },
            ["state", "live", "facts"],
            "the plan wakes currentState and the facts, not the chrome"
        )
    }

    func testTranscriptPatchWakesFactsOnlyWhenTheyChange() {
        let service = loaded(base())
        func upsert(_ id: String, order: Int, text: String) -> [String: Any] {
            ["messagesDelta": ["upsert": [["id": id, "order": order, "role": "assistant", "text": text, "createdAt": 1.0]]]]
        }
        XCTAssertEqual(service.transcriptFacts.messageCount, 3)
        let userTurn = service.transcriptFacts.latestUserTurnMillis
        XCTAssertEqual(woken(service) { service.applyStatePatch(upsert("new", order: 10, text: "hi")) }, ["state", "live", "facts"])
        XCTAssertEqual(service.transcriptFacts.messageCount, 4)
        XCTAssertEqual(service.transcriptFacts.latestUserTurnMillis, userTurn, "an assistant row never moves the sidebar")
        XCTAssertEqual(
            woken(service) { service.applyStatePatch(upsert("new", order: 10, text: "yo")) },
            ["state", "live"],
            "an edit that leaves the derived facts equal keeps their readers asleep"
        )
    }

    // MARK: Full frames

    func testFullFrameWakesNarrowGroupsOnlyWhereTheyDiffer() {
        let service = loaded(base())
        var next = base()
        next.generating = true
        XCTAssertEqual(woken(service) { service.currentState = next }, ["state", "chrome", "live"])

        next.activeTool = "workspace_read"
        XCTAssertEqual(woken(service) { service.currentState = next }, ["state", "chrome", "live", "liveTurn"])
        next.sessionActivity = ["s2": SessionActivity(status: .running, generating: true)]
        XCTAssertEqual(woken(service) { service.currentState = next }, ["state", "chrome", "live", "sessionActivity"])
        next.workspaceFilesRevision += 1
        XCTAssertEqual(woken(service) { service.currentState = next }, ["state", "chrome", "live", "workspace"])
    }

    func testAnotherChatWakesEveryReaderAndMovesTheScope() {
        let service = loaded(base())
        XCTAssertEqual(service.displayedSessionId, "s1")
        let woke = woken(service) { service.currentState = base(session: "s2") }
        XCTAssertEqual(woke, Set(readers(service).keys))
        XCTAssertEqual(service.displayedSessionId, "s2")
        XCTAssertEqual(service.scope?.workspaceRoot, "/tmp/p")
    }

    func testScopeStaysAsleepForEverythingButAnotherChat() {
        let service = loaded(base())
        let patches: [[String: Any]] = [
            ["generating": true], ["streamingTextAppend": "x"], ["activeTool": "t"],
            ["workspaceFilesRevision": 3], ["sessionActivity": [:]]
        ]
        for patch in patches {
            XCTAssertFalse(woken(service) { service.applyStatePatch(patch) }.contains("scope"), "\(patch)")
        }
        var sameChat = base()
        sameChat.generating = true
        XCTAssertFalse(woken(service) { service.currentState = sameChat }.contains("scope"))
    }
}
