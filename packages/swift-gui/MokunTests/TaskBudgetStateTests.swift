import XCTest
@testable import Mokun

/// `taskBudget` was broadcast by the runtime (full snapshot AND lightweight patch)
/// but had no Swift field at all, so the whole warn/halt plane was invisible.
/// These pin both the decode and the patch path.
@MainActor
final class TaskBudgetStateTests: XCTestCase {
    private static let english = Locale(identifier: "en_US")

    func testCostFollowsTheUiLanguageNotAFixedLocale() {
        let german = UsageHonestyFormat.providerReportedUsd(0.012, locale: Locale(identifier: "de_DE"))
        XCTAssertEqual(
            german?.replacingOccurrences(of: "\u{00A0}", with: " ").replacingOccurrences(of: "\u{202F}", with: " "),
            "0,012 $"
        )
    }

    private func budgetJSON(
        prompt: Int = 1000,
        completion: Int = 500,
        turns: Int = 3,
        warned: Bool = false,
        halted: Bool = false,
        warnAt: Int = 4000,
        haltAt: Int = 8000
    ) -> [String: Any] {
        [
            "promptTokens": prompt,
            "completionTokens": completion,
            "turns": turns,
            "warned": warned,
            "halted": halted,
            "warnAt": warnAt,
            "haltAt": haltAt
        ]
    }

    func testDecodesFromAFullStateSnapshot() throws {
        let payload: [String: Any] = [
            "messages": [], "attachments": [], "activeModel": "m",
            "providerHealth": "healthy", "mcpConnected": 0, "mcpTotal": 0,
            "generating": false, "activeSubAgents": [],
            "todos": [], "isPaused": false, "sessionId": "s1",
            "completionTokens": 0, "isLoading": false, "currentView": "chat",
            "contextTokens": 0, "maxContextTokens": 32000, "availableModels": [],
            "workspaceSummary": "", "workspaceRoot": "/tmp/p",
            "taskBudget": budgetJSON(warned: true)
        ]
        let data = try JSONSerialization.data(withJSONObject: payload)
        let state = try JSONDecoder().decode(AgentState.self, from: data)

        let budget = try XCTUnwrap(state.taskBudget)
        XCTAssertEqual(budget.promptTokens, 1000)
        XCTAssertEqual(budget.completionTokens, 500)
        XCTAssertEqual(budget.totalTokens, 1500)
        XCTAssertEqual(budget.turns, 3)
        XCTAssertTrue(budget.warned)
        XCTAssertFalse(budget.halted)
        XCTAssertEqual(budget.haltAt, 8000)
    }

    func testAbsentBudgetDecodesAsNilNotZero() throws {
        // "not measured yet" must not read as "0 tokens used".
        let payload: [String: Any] = [
            "messages": [], "attachments": [], "activeModel": "m",
            "providerHealth": "healthy", "mcpConnected": 0, "mcpTotal": 0,
            "generating": false, "activeSubAgents": [],
            "todos": [], "isPaused": false, "sessionId": "s1",
            "completionTokens": 0, "isLoading": false, "currentView": "chat",
            "contextTokens": 0, "maxContextTokens": 32000, "availableModels": [],
            "workspaceSummary": "", "workspaceRoot": "/tmp/p"
        ]
        let data = try JSONSerialization.data(withJSONObject: payload)
        let state = try JSONDecoder().decode(AgentState.self, from: data)
        XCTAssertNil(state.taskBudget)
    }

    func testUsageLedgerOmitsCurrencyWhenCostIsMissing() throws {
        let payload: [String: Any] = [
            "messages": [], "attachments": [], "activeModel": "m",
            "providerHealth": "healthy", "mcpConnected": 0, "mcpTotal": 0,
            "generating": false, "activeSubAgents": [],
            "todos": [], "isPaused": false, "sessionId": "s1",
            "completionTokens": 0, "isLoading": false, "currentView": "chat",
            "contextTokens": 0, "maxContextTokens": 32000, "availableModels": [],
            "workspaceSummary": "", "workspaceRoot": "/tmp/p",
            "usageLedger": [
                "thisSubmit": ["promptTokens": 10, "completionTokens": 4],
                "session": [
                    "promptTokens": 10, "completionTokens": 4,
                    "incomplete": false, "eventCount": 1
                ]
            ]
        ]
        let data = try JSONSerialization.data(withJSONObject: payload)
        let state = try JSONDecoder().decode(AgentState.self, from: data)
        XCTAssertNil(state.usageLedger?.thisSubmit.costUsd)
        XCTAssertNil(state.usageLedger?.session.costUsd)
        XCTAssertNil(UsageHonestyFormat.providerReportedUsd(state.usageLedger?.thisSubmit.costUsd))
    }

    func testUsageLedgerShowsFiniteHostCost() throws {
        XCTAssertEqual(UsageHonestyFormat.providerReportedUsd(0.012, locale: Self.english), "$0.012")
        XCTAssertNotNil(UsageHonestyFormat.providerReportedUsd(0))
        XCTAssertNil(UsageHonestyFormat.providerReportedUsd(nil))
        let payload: [String: Any] = [
            "messages": [], "attachments": [], "activeModel": "m",
            "providerHealth": "healthy", "mcpConnected": 0, "mcpTotal": 0,
            "generating": false, "activeSubAgents": [],
            "todos": [], "isPaused": false, "sessionId": "s1",
            "completionTokens": 0, "isLoading": false, "currentView": "chat",
            "contextTokens": 0, "maxContextTokens": 32000, "availableModels": [],
            "workspaceSummary": "", "workspaceRoot": "/tmp/p",
            "usageLedger": [
                "thisSubmit": ["promptTokens": 10, "completionTokens": 4, "costUsd": 0.012],
                "session": [
                    "promptTokens": 10, "completionTokens": 4, "costUsd": 0.012,
                    "incomplete": false, "eventCount": 1
                ]
            ]
        ]
        let data = try JSONSerialization.data(withJSONObject: payload)
        let state = try JSONDecoder().decode(AgentState.self, from: data)
        XCTAssertEqual(state.usageLedger?.thisSubmit.costUsd ?? 0, 0.012, accuracy: 0.0001)
        XCTAssertEqual(state.usageLedger?.session.costUsd ?? 0, 0.012, accuracy: 0.0001)
    }

    func testEstimatedCostDecodesAndFormatsAsEstimate() throws {
        let ledgerJSON: [String: Any] = [
            "thisSubmit": ["promptTokens": 10, "completionTokens": 4, "costUsd": 0.42, "costEstimated": true],
            "session": [
                "promptTokens": 10, "completionTokens": 4, "costUsd": 0.42, "costEstimated": true,
                "incomplete": false, "eventCount": 1
            ]
        ]
        let data = try JSONSerialization.data(withJSONObject: ledgerJSON)
        let ledger = try JSONDecoder().decode(UsageLedgerView.self, from: data)
        XCTAssertEqual(ledger.thisSubmit.costEstimated, true)
        XCTAssertEqual(ledger.session.costEstimated, true)

        let submit = try XCTUnwrap(UsageHonestyFormat.costDisplay(
            ledger.thisSubmit.costUsd, estimated: ledger.thisSubmit.costEstimated, locale: Self.english
        ))
        XCTAssertEqual(submit.value, "≈ $0.42")
        XCTAssertEqual(submit.label, "Estimated")
        XCTAssertEqual(submit.help, UsageHonestyFormat.estimatedCostHelp)
        let session = try XCTUnwrap(UsageHonestyFormat.costDisplay(
            ledger.session.costUsd, estimated: ledger.session.costEstimated, session: true, locale: Self.english
        ))
        XCTAssertEqual(session.label, "Estimated (session)")
        XCTAssertEqual(session.value, "≈ $0.42")
    }

    func testProviderReportedCostFormatsUnchangedWithoutEstimateFlag() throws {
        let data = try JSONSerialization.data(withJSONObject: [
            "thisSubmit": ["costUsd": 0.012],
            "session": ["incomplete": false, "eventCount": 1, "costUsd": 0.012, "costEstimated": false]
        ] as [String: Any])
        let ledger = try JSONDecoder().decode(UsageLedgerView.self, from: data)
        XCTAssertNil(ledger.thisSubmit.costEstimated)
        XCTAssertEqual(ledger.session.costEstimated, false)
        XCTAssertEqual(
            UsageHonestyFormat.costDisplay(
                ledger.thisSubmit.costUsd, estimated: ledger.thisSubmit.costEstimated, locale: Self.english
            ),
            UsageCostDisplay(label: "Provider-reported", value: "$0.012", help: nil)
        )
        XCTAssertEqual(
            UsageHonestyFormat.costDisplay(
                ledger.session.costUsd, estimated: ledger.session.costEstimated, session: true, locale: Self.english
            ),
            UsageCostDisplay(label: "Provider-reported (session)", value: "$0.012", help: nil)
        )
        XCTAssertNil(UsageHonestyFormat.costDisplay(nil, estimated: true))
    }

    func testMixedTurnsOmitSessionTotals() throws {
        let payload: [String: Any] = [
            "messages": [], "attachments": [], "activeModel": "m",
            "providerHealth": "healthy", "mcpConnected": 0, "mcpTotal": 0,
            "generating": false, "activeSubAgents": [],
            "todos": [], "isPaused": false, "sessionId": "s1",
            "completionTokens": 0, "isLoading": false, "currentView": "chat",
            "contextTokens": 0, "maxContextTokens": 32000, "availableModels": [],
            "workspaceSummary": "", "workspaceRoot": "/tmp/p",
            "usageLedger": [
                "thisSubmit": [:] as [String: Any],
                "session": [
                    "incomplete": true,
                    "incompleteReason": "Incomplete — some turns have no provider usage",
                    "eventCount": 2
                ]
            ]
        ]
        let data = try JSONSerialization.data(withJSONObject: payload)
        let state = try JSONDecoder().decode(AgentState.self, from: data)
        XCTAssertEqual(state.usageLedger?.session.incomplete, true)
        XCTAssertNil(state.usageLedger?.session.promptTokens)
        XCTAssertNil(state.usageLedger?.session.costUsd)
        XCTAssertNil(UsageHonestyFormat.tokenPair(
            prompt: state.usageLedger?.session.promptTokens,
            completion: state.usageLedger?.session.completionTokens
        ))
        XCTAssertNil(UsageHonestyFormat.providerReportedUsd(state.usageLedger?.session.costUsd))
    }

    func testLightweightPatchAppliesUsageLedger() throws {
        let service = MokunAPIService.shared
        service.currentState = makeState(taskBudget: nil)
        service.applyStatePatch([
            "usageLedger": [
                "thisSubmit": ["costUsd": 0.012],
                "session": ["incomplete": false, "eventCount": 1, "costUsd": 0.012]
            ]
        ])
        XCTAssertEqual(service.currentState?.usageLedger?.thisSubmit.costUsd ?? 0, 0.012, accuracy: 0.0001)
        service.applyStatePatch(["generating": true])
        XCTAssertEqual(service.currentState?.usageLedger?.thisSubmit.costUsd ?? 0, 0.012, accuracy: 0.0001)
    }

    func testLightweightPatchAppliesTheBudget() throws {
        let service = MokunAPIService.shared
        service.currentState = makeState(taskBudget: nil)

        service.applyStatePatch(["taskBudget": budgetJSON(halted: true)])

        let budget = try XCTUnwrap(service.currentState?.taskBudget)
        XCTAssertTrue(budget.halted, "legacy halt flag must still decode from patches")
    }

    func testPatchWithoutTheKeyKeepsThePreviousBudget() throws {
        let service = MokunAPIService.shared
        service.currentState = makeState(taskBudget: nil)
        service.applyStatePatch(["taskBudget": budgetJSON(turns: 7)])

        service.applyStatePatch(["generating": true])

        XCTAssertEqual(service.currentState?.taskBudget?.turns, 7)
    }

    func testExplicitNullClearsTheBudget() throws {
        let service = MokunAPIService.shared
        service.currentState = makeState(taskBudget: nil)
        service.applyStatePatch(["taskBudget": budgetJSON()])
        XCTAssertNotNil(service.currentState?.taskBudget)

        service.applyStatePatch(["taskBudget": NSNull()])
        XCTAssertNil(service.currentState?.taskBudget)
    }

    func testFractionUsedIsNilWithoutAThreshold() {
        let noThreshold = TaskBudget(
            promptTokens: 10, completionTokens: 10, turns: 1,
            warned: false, halted: false, warnAt: 0, haltAt: 0
        )
        XCTAssertNil(noThreshold.fractionUsed)

        let withThreshold = TaskBudget(
            promptTokens: 400, completionTokens: 100, turns: 1,
            warned: false, halted: false, warnAt: 400, haltAt: 1000
        )
        XCTAssertEqual(withThreshold.fractionUsed ?? 0, 0.5, accuracy: 0.001)
    }

    // MARK: - The budget has two dimensions

    func testDecodesRuntimesThatPredateTheTimeDimension() throws {
        let json = """
        {"promptTokens":10,"completionTokens":5,"turns":2,"warned":false,
         "halted":false,"warnAt":100,"haltAt":200}
        """.data(using: .utf8)!
        let decoded = try JSONDecoder().decode(TaskBudget.self, from: json)
        XCTAssertEqual(decoded.totalTokens, 15)
        XCTAssertNil(decoded.timeFractionUsed)
        XCTAssertEqual(decoded.fractionUsed ?? 0, 15.0 / 200.0, accuracy: 0.001)
    }

    func testPrefersRuntimeProcessedTokensOverLocalSum() {
        let budget = TaskBudget(
            promptTokens: 10, completionTokens: 5, turns: 1,
            warned: false, halted: false, warnAt: 100, haltAt: 200,
            processedTokens: 99
        )
        XCTAssertEqual(budget.totalTokens, 99)
    }

    func testTimeDominatesWhenItIsCloserToTheHalt() {
        // A submit halted on time used to render a ~0 % token bar next to a red
        // "halted" banner — the readout contradicted the reason it stopped.
        let budget = TaskBudget(
            promptTokens: 2, completionTokens: 0, turns: 8,
            warned: true, halted: true, warnAt: 100, haltAt: 200,
            activeMs: 30 * 60_000, activeWarnMs: 15 * 60_000, activeHaltMs: 30 * 60_000
        )
        XCTAssertEqual(budget.fractionUsed ?? 0, 1.0, accuracy: 0.001)
        XCTAssertEqual(budget.dominantDimension, "time")
    }

    func testTokensDominateWhenTheyAreCloserToTheHalt() {
        let budget = TaskBudget(
            promptTokens: 190, completionTokens: 0, turns: 3,
            warned: false, halted: false, warnAt: 100, haltAt: 200,
            activeMs: 60_000, activeWarnMs: 15 * 60_000, activeHaltMs: 30 * 60_000
        )
        XCTAssertEqual(budget.dominantDimension, "tokens")
        XCTAssertEqual(budget.fractionUsed ?? 0, 0.95, accuracy: 0.001)
    }

    func testBothFractionsStayClampedToOne() {
        let budget = TaskBudget(
            promptTokens: 10_000, completionTokens: 0, turns: 40,
            warned: true, halted: true, warnAt: 100, haltAt: 200,
            activeMs: 90 * 60_000, activeHaltMs: 30 * 60_000
        )
        XCTAssertEqual(budget.fractionUsed ?? 0, 1.0, accuracy: 0.001)
        XCTAssertEqual(budget.timeFractionUsed ?? 0, 1.0, accuracy: 0.001)
    }

    // MARK: - The regression found while wiring this up

    func testOptimisticSendKeepsFieldsItDoesNotDeliberatelyChange() throws {
        // appendingUserMessage used to rebuild AgentState field by field and
        // silently dropped everything it forgot — pressing Send blanked the live
        // turn, tool records, skills, harness counters and the task budget.
        var base = makeState(taskBudget: nil)
        base.messages = []
        let state = AgentState(
            runtimeInstanceId: "rt-1",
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
            toolCallRecords: [
                ToolCallRecord(
                    id: "call_1", toolName: "workspace_read", arguments: "{}",
                    status: "finished", createdAt: 1, startedAt: 1, finishedAt: 2,
                    result: "ok", error: nil
                )
            ],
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
            pendingUserInput: nil,
            activeSkills: [ActiveSkillSnapshot(id: "sk1", name: "Skill One")],
            skillsVersion: 7,
            harnessObservability: HarnessObservability(normalizations: 3),
            taskBudget: TaskBudget(
                promptTokens: 100, completionTokens: 20, turns: 2,
                warned: true, halted: false, warnAt: 400, haltAt: 1000
            )
        )

        let optimistic = ChatInputOptimisticState.appendingUserMessage(text: "hi", to: state)

        // Deliberately changed:
        XCTAssertTrue(optimistic.generating)
        XCTAssertEqual(optimistic.messages.count, 1)
        // Everything else must survive:
        XCTAssertEqual(optimistic.taskBudget?.turns, 2)
        XCTAssertEqual(optimistic.skillsVersion, 7)
        XCTAssertEqual(optimistic.activeSkills?.count, 1)
        XCTAssertEqual(optimistic.toolCallRecords.count, 1)
        XCTAssertEqual(optimistic.harnessObservability?.normalizations, 3)
        XCTAssertEqual(optimistic.runtimeInstanceId, "rt-1")
        _ = base
    }

    private func makeState(taskBudget: TaskBudget?) -> AgentState {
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
            pendingUserInput: nil,
            taskBudget: taskBudget
        )
    }
}
