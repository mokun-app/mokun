import XCTest
@testable import MokunCompanion
import MokunGUIKit

/// Minimum contract/decode/shared-presentation coverage for the iOS Companion.
/// Golden fixtures live in ../Fixtures — regenerate when IPC_PROTOCOL_VERSION bumps.
final class CompanionFixtureDecodeTests: XCTestCase {
    private func fixtureURL(_ name: String) -> URL {
        let testsDir = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        return testsDir.deletingLastPathComponent().appendingPathComponent("Fixtures/\(name)")
    }

    private func loadData(_ name: String) throws -> Data {
        try Data(contentsOf: fixtureURL(name))
    }

    func testStateFixtureDecodes() throws {
        let data = try loadData("state.json")
        let state = try JSONDecoder().decode(CompanionState.self, from: data)
        // The golden capture is an idle empty chat; transcript decoding is pinned by peekSession.json.
        XCTAssertEqual(state.messages, [])
        XCTAssertNotNil(state.sessionId)
    }

    func testStateDecodesChatToolCatalog() throws {
        let json = """
        {"sessionId":"s1","toolDiagnostics":{"profile":"chat","chatToolCatalog":[
          {"id":"web","label":"Web lookup","summary":"Search the web","toolNames":["web_search","web_fetch"]},
          {"id":"tasks","label":"Tasks","summary":"A visible task list"}
        ]}}
        """
        let state = try JSONDecoder().decode(CompanionState.self, from: Data(json.utf8))
        let catalog = try XCTUnwrap(state.toolDiagnostics?.chatToolCatalog)
        XCTAssertEqual(catalog.map(\.id), ["web", "tasks"])
        XCTAssertEqual(catalog[0].label, "Web lookup")
        XCTAssertEqual(catalog[0].toolNames, ["web_search", "web_fetch"])
        XCTAssertNil(catalog[1].toolNames)
    }

    func testStateDecodesStructuredPendingUserInput() throws {
        // Shape from `state-broadcaster.ts` — the current step flattened plus stepCount.
        let json = """
        {"sessionId":"s1","pendingUserInput":{"id":"q1","kind":"choice","question":"Which DB?",
          "options":[{"id":"pg","label":"Postgres","description":"Relational"},{"id":"sq","label":"SQLite"}],
          "allowFreeform":true,"stepIndex":1,"stepCount":3}}
        """
        let state = try JSONDecoder().decode(CompanionState.self, from: Data(json.utf8))
        let input = try XCTUnwrap(state.pendingUserInput)
        XCTAssertEqual(input.options?.map(\.id), ["pg", "sq"])
        XCTAssertEqual(input.options?.first?.description, "Relational")
        XCTAssertTrue(input.presentation.showsOptions)
        XCTAssertTrue(input.presentation.showsFreeformField)
        XCTAssertEqual(input.presentation.progressLabel, "2/3")
    }

    func testStateDecodesMultiSelectPendingUserInput() throws {
        let json = """
        {"sessionId":"s1","pendingUserInput":{"id":"q1","kind":"choice","question":"Which DBs?",
          "options":[{"id":"pg","label":"Postgres"},{"id":"sq","label":"SQLite"}],
          "allowFreeform":true,"multiSelect":true}}
        """
        let state = try JSONDecoder().decode(CompanionState.self, from: Data(json.utf8))
        let input = try XCTUnwrap(state.pendingUserInput)
        XCTAssertEqual(input.multiSelect, true)
        XCTAssertTrue(input.presentation.isMultiSelect)
        XCTAssertTrue(input.presentation.showsAnswerRow)
    }

    func testLegacyPendingUserInputWithoutOptionsIsText() throws {
        let json = #"{"sessionId":"s1","pendingUserInput":{"id":"q1","question":"Name?"}}"#
        let state = try JSONDecoder().decode(CompanionState.self, from: Data(json.utf8))
        let input = try XCTUnwrap(state.pendingUserInput)
        XCTAssertEqual(input.presentation.kind, .text)
        XCTAssertFalse(input.presentation.showsOptions)
        XCTAssertTrue(input.presentation.showsFreeformField)
    }

    func testStateToleratesMissingOrMalformedToolDiagnostics() throws {
        // Code-profile fixture: diagnostics present, no catalog.
        let fixture = try JSONDecoder().decode(CompanionState.self, from: loadData("state.json"))
        XCTAssertNotNil(fixture.toolDiagnostics)
        XCTAssertNil(fixture.toolDiagnostics?.chatToolCatalog)

        let malformed = #"{"sessionId":"s1","toolDiagnostics":{"chatToolCatalog":"oops"}}"#
        let state = try JSONDecoder().decode(CompanionState.self, from: Data(malformed.utf8))
        XCTAssertEqual(state.sessionId, "s1")
        XCTAssertNil(state.toolDiagnostics)
    }

    func testListSessionsFixtureDecodes() throws {
        let data = try loadData("listSessions.json")
        let envelope = try JSONDecoder().decode(ActionEnvelope<SessionsResult>.self, from: data)
        let sessions = try XCTUnwrap(envelope.result?.sessions)
        XCTAssertGreaterThan(sessions.count, 0)
        XCTAssertFalse(try XCTUnwrap(sessions[0].title).isEmpty)
        XCTAssertEqual(sessions[0].preview, "Day one starts with the harbour market.")
        XCTAssertNil(sessions[1].preview)
    }

    func testPeekSessionFixtureDecodes() throws {
        let data = try loadData("peekSession.json")
        let envelope = try JSONDecoder().decode(ActionEnvelope<PeekResult>.self, from: data)
        let peek = try XCTUnwrap(envelope.result)
        XCTAssertEqual(peek.success, true)
        XCTAssertGreaterThan(try XCTUnwrap(peek.messages).count, 0)
        // What the offline prefetch reads: the envelope's transcript, not a bare top-level one.
        XCTAssertEqual(CompanionAPI.peekedMessages(fromReply: data), peek.messages)
        XCTAssertEqual(CompanionAPI.peekedMessages(fromReply: Data(#"{"messages":[]}"#.utf8)), [])
    }

    func testRuntimeGroupsDecodeOnTheTurnPresentationAndLayTheRailOut() throws {
        let json = #"""
        {"turnId":"t1","startedAt":5,
         "steps":[{"id":"a","kind":"tool","phase":"completed","title":"Reads","summary":"","icon":"read"},
                  {"id":"b","kind":"tool","phase":"completed","title":"Reads","summary":"","icon":"read"},
                  {"id":"m","kind":"answer","phase":"completed","title":"","summary":"Done reading.","icon":"tool"}],
         "groups":[{"id":"group_a","stepIds":["a","b"],"collapses":true,
                    "chips":[{"phrase":{"key":"explore.read","args":{"count":2}},"text":"Explored 2 files"}]}]}
        """#
        let presentation = try JSONDecoder().decode(LiveTurnPresentation.self, from: Data(json.utf8))
        let groups = try XCTUnwrap(presentation.groups)
        XCTAssertEqual(groups.first?.header(runningThoughtLabel: nil, expanded: false, hasFoldedRows: false).title.map(\.text), ["Explored 2 files"])
        let segments = TurnRailLayout.segments(
            steps: presentation.steps, groups: groups, id: \.id, isAnswer: { $0.kind == .answer }
        )
        XCTAssertEqual(segments.map(\.id), ["group_a", "m"])
        guard case .group(let rail) = segments[0] else { return XCTFail("group expected") }
        XCTAssertEqual(rail.steps.map(\.id), ["a", "b"])
        XCTAssertTrue(rail.collapses)
    }

    func testStepKeepsTheCatalogKeyBehindALocalizedTitleAndTheRowShowsThatTitle() throws {
        let json = #"""
        {"id":"s1","kind":"tool","phase":"completed","title":"Tâche shell","summary":"ok","icon":"terminal",
         "toolName":"shell_task","phrases":{"title":{"key":"shell_task"}}}
        """#
        let step = try JSONDecoder().decode(TurnStepSnapshot.self, from: Data(json.utf8))
        XCTAssertEqual(step.titleKey, "shell_task")
        XCTAssertEqual(step.displayTitle, "Tâche shell")
    }
}
