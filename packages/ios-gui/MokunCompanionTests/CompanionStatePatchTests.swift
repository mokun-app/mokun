import MokunGUIKit
import XCTest
@testable import MokunCompanion

/// `statePatch` merge semantics — mirrors the Mac `AgentStatePatchPlane`:
/// `*Append` concatenates a non-empty delta, a full key replaces or clears.
final class CompanionStatePatchTests: XCTestCase {
    private func decode(_ json: String) throws -> CompanionState {
        try JSONDecoder().decode(CompanionState.self, from: Data(json.utf8))
    }

    private func step(_ id: String) -> String {
        #"{"id":"\#(id)","kind":"tool","phase":"running","title":"T","summary":"S","icon":"read"}"#
    }

    func testStreamingTextAppendConcatenatesAndFullKeyReplacesOrClears() throws {
        var state = try decode(#"{"streamingText":"Hello"}"#)
        state.apply(patch: try decode(#"{"streamingTextAppend":" 🌍"}"#))
        state.apply(patch: try decode(#"{"streamingTextAppend":"!"}"#))
        XCTAssertEqual(state.streamingText, "Hello 🌍!")

        state.apply(patch: try decode(#"{"streamingTextAppend":""}"#))
        XCTAssertEqual(state.streamingText, "Hello 🌍!")

        state.apply(patch: try decode(#"{"streamingText":"rewritten"}"#))
        XCTAssertEqual(state.streamingText, "rewritten")

        state.apply(patch: try decode(#"{"streamingText":null}"#))
        XCTAssertNil(state.streamingText)

        // Growth after a clear starts from empty, as on the Mac.
        state.apply(patch: try decode(#"{"streamingTextAppend":"next"}"#))
        XCTAssertEqual(state.streamingText, "next")
    }

    func testLiveTurnDeltaUpsertsOnSameTurnAndStartsFreshOnTurnSwitch() throws {
        var state = try decode(
            #"{"liveTurnPresentation":{"turnId":"t1","steps":[\#(step("s1"))],"startedAt":10,"collapseSummary":"one"}}"#
        )
        state.apply(patch: try decode(
            #"{"liveTurnDelta":{"turnId":"t1","upsertSteps":[\#(step("s2"))],"removeStepIds":["s1"]}}"#
        ))
        XCTAssertEqual(state.liveTurnPresentation?.steps.map(\.id), ["s2"])
        XCTAssertEqual(state.liveTurnPresentation?.startedAt, 10)
        XCTAssertEqual(state.liveTurnPresentation?.collapseSummary, "one")

        state.apply(patch: try decode(#"{"liveTurnDelta":{"turnId":"t1","upsertSteps":[],"collapseSummary":null}}"#))
        XCTAssertNil(state.liveTurnPresentation?.collapseSummary)
        XCTAssertEqual(state.liveTurnPresentation?.steps.map(\.id), ["s2"])

        state.apply(patch: try decode(
            #"{"liveTurnDelta":{"turnId":"t2","upsertSteps":[\#(step("n1"))],"startedAt":20}}"#
        ))
        XCTAssertEqual(state.liveTurnPresentation?.turnId, "t2")
        XCTAssertEqual(state.liveTurnPresentation?.steps.map(\.id), ["n1"])
        XCTAssertEqual(state.liveTurnPresentation?.startedAt, 20)
    }

    func testLiveTurnDeltaReplacesAndClearsGroupsAndATurnSwitchStartsWithNone() throws {
        let group = #"{"id":"group_s1","stepIds":["s1"],"collapses":false,"chips":[]}"#
        var state = try decode(
            #"{"liveTurnPresentation":{"turnId":"t1","steps":[\#(step("s1"))],"startedAt":10,"groups":[\#(group)]}}"#
        )
        XCTAssertEqual(state.liveTurnPresentation?.groups?.map(\.id), ["group_s1"])

        state.apply(patch: try decode(#"{"liveTurnDelta":{"turnId":"t1","upsertSteps":[]}}"#))
        XCTAssertEqual(state.liveTurnPresentation?.groups?.map(\.id), ["group_s1"], "absent = unchanged")

        state.apply(patch: try decode(#"{"liveTurnDelta":{"turnId":"t1","upsertSteps":[],"groups":null}}"#))
        XCTAssertNil(state.liveTurnPresentation?.groups)

        state.apply(patch: try decode(
            #"{"liveTurnDelta":{"turnId":"t1","upsertSteps":[],"groups":[\#(group)]}}"#
        ))
        state.apply(patch: try decode(#"{"liveTurnDelta":{"turnId":"t2","upsertSteps":[\#(step("n1"))]}}"#))
        XCTAssertNil(state.liveTurnPresentation?.groups)
    }

    func testContextUsageLevelPatchesWithContextTokens() throws {
        var state = try decode(#"{"contextTokens":10,"maxContextTokens":100,"contextUsageLevel":"normal"}"#)
        state.apply(patch: try decode(#"{"contextTokens":90,"contextUsageLevel":"critical"}"#))
        XCTAssertEqual(state.contextUsageLevel, "critical")
        XCTAssertEqual(state.contextUsage?.level, .critical)
        // A patch without the key leaves it alone.
        state.apply(patch: try decode(#"{"contextTokens":91}"#))
        XCTAssertEqual(state.contextUsageLevel, "critical")
    }

    func testUndecodableLiveTurnDeltaDoesNotDropTheTextAppendInTheSameFrame() throws {
        var state = try decode(#"{"streamingText":"a"}"#)
        state.apply(patch: try decode(
            #"{"streamingTextAppend":"b","liveTurnDelta":{"turnId":"t1","upsertSteps":[{"id":"x","kind":"future"}]}}"#
        ))
        XCTAssertEqual(state.streamingText, "ab")
    }

    func testGenerationNoticeAndContextTokensPatchAndClear() throws {
        var state = try decode(
            #"{"generationPhase":"failed","generationNotice":"Rate limited: slow down","contextTokens":10,"maxContextTokens":100}"#
        )
        state.apply(patch: try decode(#"{"contextTokens":42}"#))
        XCTAssertEqual(state.contextTokens, 42)
        XCTAssertEqual(state.maxContextTokens, 100, "a patch without the key must not clear the limit")
        XCTAssertEqual(state.generationNotice, "Rate limited: slow down")

        // The broadcaster turns `undefined` into an explicit null when it clears.
        state.apply(patch: try decode(#"{"generationPhase":"working","generationNotice":null}"#))
        XCTAssertNil(state.generationNotice)
        XCTAssertNil(state.terminalNotice)
    }

    func testContextLimitAndToolCatalogPatchAndClear() throws {
        var state = try decode(
            #"{"maxContextTokens":8192,"contextWindowSource":"assumed","toolDiagnostics":{"chatToolCatalog":[{"id":"files","label":"Files"}]}}"#
        )
        state.apply(patch: try decode(
            #"{"maxContextTokens":32768,"contextWindowSource":"discovered","toolDiagnostics":{"chatToolCatalog":[{"id":"files","label":"Files"},{"id":"web","label":"Web"}]}}"#
        ))
        XCTAssertEqual(state.maxContextTokens, 32768)
        XCTAssertEqual(state.contextWindowSource, "discovered")
        XCTAssertEqual(state.toolDiagnostics?.chatToolCatalog?.map(\.id), ["files", "web"])

        // A patch without the keys leaves them alone; an explicit null clears.
        state.apply(patch: try decode(#"{"contextTokens":5}"#))
        XCTAssertEqual(state.maxContextTokens, 32768)
        state.apply(patch: try decode(#"{"toolDiagnostics":null,"contextWindowSource":null}"#))
        XCTAssertNil(state.toolDiagnostics)
        XCTAssertNil(state.contextWindowSource)
    }

    func testAttachmentsPatchReplacesTheRowsAndNullClearsThem() throws {
        var state = try decode(#"{"attachments":[{"id":"a1","label":"notes.txt"}]}"#)
        state.apply(patch: try decode(#"{"attachments":[{"id":"a2","label":"plan.md"}]}"#))
        XCTAssertEqual(state.attachments?.map(\.id), ["a2"])
        state.apply(patch: try decode(#"{"generating":true}"#))
        XCTAssertEqual(state.attachments?.count, 1)
        state.apply(patch: try decode(#"{"attachments":null}"#))
        XCTAssertNil(state.attachments)
    }

    func testTodosPatchReplacesTheListAndNullClearsIt() throws {
        var state = try decode(#"{"todos":[{"id":"t1","content":"old","status":"pending"}],"activeModel":"m"}"#)
        state.apply(patch: try decode(
            #"{"todos":[{"id":"t1","content":"old","status":"completed"},{"id":"t2","content":"next","status":"in_progress","kind":"work"}]}"#
        ))
        XCTAssertEqual(state.todos?.map(\.id), ["t1", "t2"])
        XCTAssertEqual(state.todos?.first?.status, "completed")
        XCTAssertEqual(state.activeModel, "m")

        // A patch without the key leaves the list alone.
        state.apply(patch: try decode(#"{"contextTokens":5}"#))
        XCTAssertEqual(state.todos?.count, 2)

        state.apply(patch: try decode(#"{"todos":null}"#))
        XCTAssertNil(state.todos)
    }

    func testPendingPermissionPatchSetsAndClearsTheDialog() throws {
        var state = try decode(#"{"generating":true}"#)
        XCTAssertNil(state.pendingPermission)

        state.apply(patch: try decode(
            #"{"pendingPermission":{"toolCallId":"c1","toolName":"shell_exec","reason":"rm -rf build","safetyWarning":"deletes files"}}"#
        ))
        XCTAssertEqual(state.pendingPermission?.toolCallId, "c1")
        XCTAssertEqual(state.pendingPermission?.isSafetyFlagged, true)

        // The broadcaster turns `undefined` into an explicit null when the ask is answered.
        state.apply(patch: try decode(#"{"generating":false}"#))
        XCTAssertNotNil(state.pendingPermission, "a patch without the key keeps the dialog")
        state.apply(patch: try decode(#"{"pendingPermission":null}"#))
        XCTAssertNil(state.pendingPermission)
        XCTAssertEqual(state.generating, false)
    }

    /// Every runtime patch key is either decoded here or deliberately Mac-only.
    /// A new runtime key fails this until someone decides which it is — the
    /// class of bug that left `streamingTextAppend` unapplied on the phone.
    func testDecodedKeysCoverThePatchContractExceptDeliberateOmissions() throws {
        let testsDir = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        let contractURL = testsDir
            .deletingLastPathComponent() // ios-gui
            .deletingLastPathComponent() // packages
            .deletingLastPathComponent() // repo root
            .appendingPathComponent("contracts/agent-state-patchable-keys.json")
        struct Contract: Decodable { let keys: [String] }
        let contract = try JSONDecoder().decode(Contract.self, from: Data(contentsOf: contractURL))

        let macOnly: Set<String> = [
            "resumeUnavailableReason",
            "toolCallRecords", "harnessObservability", "harnessInlineNotice",
            "promptProgress", "tokensPerSecond", "cacheHitRatio", "taskBudget",
            "usageLedger", "transcriptOlderAvailable", "activeSubAgents",
            // The phone has no workspace explorer or editor to refresh.
            "workspaceFilesRevision",
            // The design-system import dialog belongs to the Mac's Design tab.
            "designSystemImportProgress",
            // The desk pet is a desktop-only Appearance option.
            "companionMood",
            // Themes the Mac's placeholder and working-line pools; the phone has one pool.
            "submitTopic",
            // The phone's failure card has one icon and shows the notice text as sent.
            "generationFailureKind",
            // The phone's chat list draws no done dot.
            "unseenCompletions",
            // The phone's page view takes its pane state from the frame long poll, not the stream.
            "browserPane",
            // The Mac floats a table of contents over the transcript; the phone has none.
            "conversationOutline",
            // The git strip belongs to code mode; the phone serves chats only.
            "gitStrip",
            // The phone's run status shows the context share only; the part breakdown is the computer's popover.
            "contextBreakdown",
            // Mac chrome: provider catalog health, MCP counts, the todo epoch and the project summary.
            "providerCatalogStatus", "mcpConnected", "mcpTotal",
            // Feeds the provider settings on the computer; the phone's model picker names them from `modelChoices`.
            "connectedProviders",
            "activeTodoObligationEpochId", "workspaceSummary"
        ]
        let missing = Set(contract.keys).subtracting(CompanionState.decodedWireKeys)
        XCTAssertEqual(missing, macOnly)
    }

    /// The stamp the runtime puts on a frame (`statePatchFrameJson`) is what the revision gate judges.
    func testEnvelopeCarriesThePatchStamp() throws {
        let frame = #"{"type":"statePatch","rev":12,"baseRev":11,"sessionId":"s1","data":{"generating":true}}"#
        let envelope = try JSONDecoder().decode(WsEnvelope.self, from: Data(frame.utf8))
        XCTAssertEqual(envelope.stamp, StatePatchStamp(rev: 12, baseRev: 11, sessionId: "s1"))
        XCTAssertEqual(envelope.data?.generating, true)

        let full = try JSONDecoder().decode(
            WsEnvelope.self, from: Data(#"{"type":"state","rev":11,"data":{"sessionId":"s1"}}"#.utf8))
        XCTAssertEqual(full.rev, 11)
        XCTAssertNil(full.baseRev)
    }
}
