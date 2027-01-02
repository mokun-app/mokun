import XCTest
@testable import MokunCompanion
import MokunGUIKit

/// What a phone rail row prints at its right edge: program chips, the outcome phrase and the
/// monospace rule for paths and hosts.
final class CompanionRailRowFactsTests: XCTestCase {
    private func shell(_ id: String, program: String?, outcome: String? = nil, phase: PresentationPhase = .completed)
        -> TurnStepSnapshot {
        var step = TurnStepSnapshot(
            id: id, kind: .tool, phase: phase, title: "Ran a command", summary: "", subtitle: nil,
            icon: .terminal, reasoning: nil, toolCallId: id, toolName: "shell_exec", argsPreview: nil,
            startedAt: 1, completedAt: 2
        )
        step.program = program
        step.outcome = outcome
        return step
    }

    /// A step with every field set: the rail rebuild must hand all of them on.
    private func fullStep() -> TurnStepSnapshot {
        TurnStepSnapshot(
            id: "s1", kind: .tool, phase: .running, title: "Writing plan.md", summary: "Write", subtitle: "docs",
            icon: .write, reasoning: "why", toolCallId: "c1", toolName: "write_file", argsPreview: "{}",
            targetPath: "docs/plan.md", mcpServer: "Garden", subAgentId: "a1", resolvedPath: "/work/docs/plan.md",
            resolvedAccess: "write", command: "ls", startedAt: 1, completedAt: 2, thinkingDurationMs: 3,
            additions: 4, deletions: 5, diff: "+a", actions: ["opened"], activity: "Writing", liveOutput: "line",
            shellTaskId: "shell_1", mcpApp: McpAppBinding(serverId: "s", toolName: "t", resourceUri: "ui://a"),
            designDraft: DesignDraftStep(ref: "artifacts/a/a.html", revision: 1),
            phrases: StepPhraseKeys(titleKey: "step.write"), browser: BrowserStepFacts(url: "http://localhost/"),
            outcome: "done", program: "ls", messageId: "m1", countsInDiff: true,
            detail: StepDetail(list: StepDetailList(records: [StepDetailRecord(title: "Page", url: "https://example.com")], rawLabel: "")),
            tone: .warning
        )
    }

    func testACopyOfAStepKeepsEveryField() {
        let step = fullStep()
        let unset = Mirror(reflecting: step).children.filter { Mirror(reflecting: $0.value).displayStyle == .optional
            && Mirror(reflecting: $0.value).children.isEmpty }
        XCTAssertEqual(unset.compactMap(\.label), [], "the fixture must set every field")
        XCTAssertEqual(step.applyingRailStep(step.asRailStep), step)
        XCTAssertEqual(step.asRailStep.mcpServer, "Garden")
        XCTAssertEqual(step.withReasoning("why"), step)
        var rail = step.asRailStep
        rail.title = "Wrote plan.md"
        var expected = step
        expected.title = "Wrote plan.md"
        XCTAssertEqual(step.applyingRailStep(rail), expected)
    }

    func testOutcomeAndProgramDecodeOnStepAndPresentationAndSurviveCopies() throws {
        let wire = """
        {"id":"s1","kind":"tool","phase":"completed","title":"Ran","summary":"","icon":"terminal",
         "outcome":"5 of 6 passed","program":"pytest"}
        """
        let step = try JSONDecoder().decode(TurnStepSnapshot.self, from: Data(wire.utf8))
        XCTAssertEqual(step.outcome, "5 of 6 passed")
        XCTAssertEqual(step.program, "pytest")
        XCTAssertEqual(step.withReasoning("x").program, "pytest")
        XCTAssertEqual(step.applyingRailStep(step.asRailStep).outcome, "5 of 6 passed")

        let presentation = """
        {"kind":"tool","phase":"completed","title":"Ran","summary":"","icon":"terminal",
         "outcome":"12 passed","program":"npm"}
        """
        let decoded = try JSONDecoder().decode(MessagePresentation.self, from: Data(presentation.utf8))
        XCTAssertEqual(decoded.outcome, "12 passed")
        XCTAssertEqual(decoded.program, "npm")
    }

    func testDiffTotalSumsOnlyStepsTheRuntimeMarksAndSurvivesCopies() throws {
        let wire = """
        {"id":"w1","kind":"tool","phase":"completed","title":"Edited","summary":"","icon":"write",
         "toolName":"workspace_edit","additions":3,"deletions":1,"countsInDiff":true}
        """
        let write = try JSONDecoder().decode(TurnStepSnapshot.self, from: Data(wire.utf8))
        var other = shell("s1", program: nil)
        other.additions = 9
        XCTAssertEqual(write.countsInDiff, true)
        XCTAssertEqual(write.withReasoning("x").countsInDiff, true)
        let totals = aggregateDiffStats(from: [write, other])
        XCTAssertEqual(totals.additions, 3)
        XCTAssertEqual(totals.deletions, 1)
    }

    private func facts(
        _ step: TurnStepSnapshot, members: [TurnStepSnapshot] = [], detail: String? = nil, running: Bool = false
    ) -> RailRowFacts {
        TurnRailRowFacts.resolve(step: step, members: members, title: "Ran a command", detail: detail, running: running)
    }

    func testOldTurnsWithoutTheFieldsDrawNothing() {
        let result = facts(shell("a", program: nil))
        XCTAssertTrue(result.programs.isEmpty)
        XCTAssertNil(result.outcome)
    }

    func testMergedRowDrawsDistinctProgramsInOrderUpToThree() {
        let same = [shell("a", program: "npm"), shell("b", program: "npm")]
        XCTAssertEqual(facts(same[1], members: same).programs, ["npm"])
        let mixed = ["npm", "git", "npm", "ls", "ioreg"].enumerated().map { shell("m\($0.offset)", program: $0.element) }
        let chips = facts(mixed[0], members: mixed)
        XCTAssertEqual(chips.programs, ["npm", "git", "ls"])
        XCTAssertEqual(chips.morePrograms, 1)
    }

    func testOutcomeShowsOnlyOnFinishedSingleRowsThatDoNotRepeatTheDetail() {
        let step = shell("a", program: "pytest", outcome: "5 of 6 passed")
        XCTAssertEqual(facts(step).outcome, "5 of 6 passed")
        XCTAssertNil(facts(step, running: true).outcome)
        XCTAssertNil(facts(step, detail: "5 of 6 PASSED").outcome)
        XCTAssertNil(facts(step, members: [step, step]).outcome)
        let failed = shell("f", program: "pytest", outcome: "exit 1", phase: .failed)
        XCTAssertNil(facts(failed).outcome)
    }

    func testPathsAndHostsReadInMonospace() {
        var read = shell("r", program: nil)
        XCTAssertFalse(TurnRailRowFacts.detailIsMonospace("a quick note", step: read, members: []))
        XCTAssertTrue(TurnRailRowFacts.detailIsMonospace("example.org/docs", step: read, members: []))
        XCTAssertTrue(TurnRailRowFacts.detailIsMonospace("https://example.org/a", step: read, members: []))
        read.targetPath = "src/app.ts"
        XCTAssertTrue(TurnRailRowFacts.detailIsMonospace("app.ts", step: read, members: []))
    }

    func testAShellRowsRawCommandNeverBecomesItsCollapsedDetail() {
        var step = shell("c", program: "npm")
        step.command = "npm test --silent"
        XCTAssertNil(turnToolFinishedCollapsedDetail(step: step))
    }

    func testTheRowLabelNamesTitleDetailProgramAndOutcome() {
        let label = TurnRailRowFacts.accessibilityText(
            title: "Ran a command",
            facts: RailRowFacts(detail: "api", programs: ["npm"], morePrograms: 0, outcome: "5 of 6 passed")
        )
        XCTAssertEqual(label, "Ran a command, api, npm, 5 of 6 passed")
    }
}
