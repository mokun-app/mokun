import MokunGUIKit
import XCTest
@testable import MokunCompanion

/// `statePatch` merge semantics — mirrors the Mac `AgentStatePatchPlane`: `*Append` concatenates a
/// non-empty delta, a full key replaces or clears. The cases are `contracts/state-stream.json`, the table
/// the Android client's tests read too.
final class CompanionStatePatchTests: XCTestCase {
    private func decode(_ json: String) throws -> CompanionState {
        try JSONDecoder().decode(CompanionState.self, from: Data(json.utf8))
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

    func testAClearedNoticeLeavesNoTerminalNotice() throws {
        var state = try decode(#"{"generationPhase":"failed","generationNotice":"Rate limited: slow down"}"#)
        state.apply(patch: try decode(#"{"generationPhase":"working","generationNotice":null}"#))
        XCTAssertNil(state.terminalNotice)
    }

    func testBodiesDeferredFollowsTheLiveTurnDelta() throws {
        var state = try decode(#"{"liveTurnPresentation":{"turnId":"t1","startedAt":1,"steps":[]}}"#)
        func patch(_ fields: String, turn: String = "t1") throws {
            state.apply(patch: try decode(#"{"liveTurnDelta":{"turnId":"\#(turn)","upsertSteps":[]\#(fields)}}"#))
        }
        try patch(#","bodiesDeferred":true"#)
        XCTAssertEqual(state.liveTurnPresentation?.bodiesDeferred, true)
        try patch("")
        XCTAssertEqual(state.liveTurnPresentation?.bodiesDeferred, true)
        try patch(#","bodiesDeferred":null"#)
        XCTAssertNil(state.liveTurnPresentation?.bodiesDeferred)
        try patch(#","bodiesDeferred":true"#)
        try patch(#","startedAt":5"#, turn: "t2")
        XCTAssertNil(state.liveTurnPresentation?.bodiesDeferred)
    }

    func testDeltaKeysThePhoneDrawsNothingFromKeepTheRail() throws {
        var state = try decode(#"{"liveTurnPresentation":{"turnId":"t1","startedAt":1,"steps":[],"collapseSummary":"one"}}"#)
        state.apply(patch: try decode(#"""
        {"liveTurnDelta":{"turnId":"t1","upsertSteps":[],"collapsePhrases":null,
         "deliverableFiles":[{"path":"artifacts/garden-plan.md","displayName":"garden-plan.md","kind":"document"}]}}
        """#))
        XCTAssertEqual(state.liveTurnPresentation?.collapseSummary, "one")
    }

    // MARK: - Contract table

    private enum Json: Codable, Equatable {
        case null, bool(Bool), number(Double), string(String), array([Json]), object([String: Json])

        init(from decoder: Decoder) throws {
            let c = try decoder.singleValueContainer()
            if c.decodeNil() { self = .null }
            else if let v = try? c.decode(Bool.self) { self = .bool(v) }
            else if let v = try? c.decode(Double.self) { self = .number(v) }
            else if let v = try? c.decode(String.self) { self = .string(v) }
            else if let v = try? c.decode([Json].self) { self = .array(v) }
            else { self = .object(try c.decode([String: Json].self)) }
        }

        func encode(to encoder: Encoder) throws {
            var c = encoder.singleValueContainer()
            switch self {
            case .null: try c.encodeNil()
            case .bool(let v): try c.encode(v)
            case .number(let v): try c.encode(v)
            case .string(let v): try c.encode(v)
            case .array(let v): try c.encode(v)
            case .object(let v): try c.encode(v)
            }
        }

        /// The value at a dotted path; a step through a list reads every element, a missing key reads null.
        func project(_ path: ArraySlice<Substring>) -> Json {
            guard let key = path.first else { return self }
            switch self {
            case .object(let fields): return (fields[String(key)] ?? .null).project(path.dropFirst())
            case .array(let items): return .array(items.map { $0.project(path) })
            default: return .null
            }
        }
    }

    private struct MergeTable: Decodable {
        struct Case: Decodable {
            let name: String
            let state: Json
            let patches: [Json]
            let after: [[String: Json]]
        }
        let merge: [Case]
    }

    private func loadMergeTable() throws -> MergeTable {
        // MokunCompanionTests → ios-gui → packages → repo root
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent()
            .appendingPathComponent("contracts/state-stream.json")
        return try JSONDecoder().decode(MergeTable.self, from: Data(contentsOf: url))
    }

    /// Wire fields the phone's `LiveTurnPresentation` does not model: it draws no created-file cards,
    /// and its header draws `collapseSummary`.
    private static let unmodelled = [
        "liveTurnPresentation.collapsePhrases", "liveTurnPresentation.deliverableFiles"
    ]

    func testEveryMergeCaseOfTheContract() throws {
        let cases = try loadMergeTable().merge
        XCTAssertFalse(cases.isEmpty)
        for mergeCase in cases {
            var state = try JSONDecoder().decode(CompanionState.self, from: JSONEncoder().encode(mergeCase.state))
            XCTAssertEqual(mergeCase.patches.count, mergeCase.after.count, mergeCase.name)
            for (index, patch) in mergeCase.patches.enumerated() {
                state.apply(patch: try JSONDecoder().decode(CompanionState.self, from: JSONEncoder().encode(patch)))
                let held = try JSONDecoder().decode(Json.self, from: JSONEncoder().encode(state))
                for (path, expected) in mergeCase.after[index] where !Self.unmodelled.contains(where: path.hasPrefix) {
                    XCTAssertEqual(
                        held.project(path.split(separator: ".")[...]), expected,
                        "\(mergeCase.name), patch \(index + 1), \(path)")
                }
            }
        }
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
            // Models are managed on the computer they run on.
            "localEngine",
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

    func testAStepValueFromANewerMacKeepsTheFrame() throws {
        let json = #"""
        {"sessionId":"s1","liveTurnPresentation":{"turnId":"t1","startedAt":1,"steps":[
          {"id":"a","kind":"review","phase":"paused","title":"Look","summary":"","icon":"telescope"}
        ]}}
        """#
        let state = try JSONDecoder().decode(CompanionState.self, from: Data(json.utf8))
        let step = try XCTUnwrap(state.liveTurnPresentation?.steps.first)
        XCTAssertEqual(step.kind, .tool)
        XCTAssertEqual(step.phase, .completed)
        XCTAssertEqual(step.icon, .tool)
    }
}
