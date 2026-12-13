import XCTest
@testable import MokunGUIKit

final class RailRowsTests: EnglishUITestCase {
    private struct Contract: Decodable {
        struct Step: Decodable {
            let id: String
            let kind: String
            let phase: String
            let title: String
            let subtitle: String?
            let subAgentId: String?
            let toolName: String?
            let targetPath: String?
        }

        struct Row: Decodable, Equatable {
            let kind: String
            let stepIds: [String]
            let thoughtIds: [String]
            let count: Int
            let targets: [String]
            let moreTargets: Int
            let missingTargets: Int
            let phase: String
            let agentId: String?
            let runId: String?
            let retryIds: [String]?
        }

        struct Run: Decodable {
            let id: String
            let stepIds: [String]
        }

        struct Case: Decodable {
            let name: String
            let live: Bool
            let steps: [Step]
            let recoveredStepIds: [String]?
            let runs: [Run]?
            let rows: [Row]
            let liveThoughtId: String?
            let visibleFrom: Int
            let foldedSteps: Int
        }

        struct Pulse: Decodable, Equatable {
            let stepId: String
            let thoughtIds: [String]
        }

        struct SettleCase: Decodable {
            let name: String
            let live: Bool
            let steps: [Step]
            let keptStepIds: [String]
            let pulses: [Pulse]
        }

        let liveWindow: Int
        let maxTargets: Int
        let cases: [Case]
        let settleCases: [SettleCase]
    }

    private func loadContract() throws -> Contract {
        // MokunGUIKitTests → Tests → MokunGUIKit → packages → repo root
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .appendingPathComponent("contracts/rail-rows.json")
        return try JSONDecoder().decode(Contract.self, from: Data(contentsOf: url))
    }

    private func railStep(_ step: Contract.Step) throws -> RailStep {
        let kind: RailStep.Kind
        switch step.kind {
        case "thinking": kind = .thinking
        case "tool": kind = .tool
        case "answer": kind = .answer
        default: throw XCTSkip("unknown step kind \(step.kind)")
        }
        let stepPhase = try phase(step.phase)
        return RailStep(
            id: step.id, kind: kind, phase: stepPhase, title: step.title,
            summary: "", subtitle: step.subtitle, icon: .tool, toolName: step.toolName, targetPath: step.targetPath,
            subAgentId: step.subAgentId
        )
    }

    private func phase(_ name: String) throws -> RailStep.Phase {
        switch name {
        case "pending": return .pending
        case "running": return .running
        case "completed": return .completed
        case "failed": return .failed
        case "cancelled": return .cancelled
        default: throw XCTSkip("unknown phase \(name)")
        }
    }

    private func kindName(_ kind: RailRow.Kind) -> String {
        switch kind {
        case .tool: return "tool"
        case .thought: return "thought"
        case .agent: return "agent"
        case .run: return "run"
        }
    }

    private func phaseName(_ phase: RailStep.Phase) -> String {
        switch phase {
        case .pending: return "pending"
        case .running: return "running"
        case .completed: return "completed"
        case .failed: return "failed"
        case .cancelled: return "cancelled"
        }
    }

    func testProjectionMatchesTheSharedContract() throws {
        let contract = try loadContract()
        XCTAssertEqual(RailRows.liveWindow, contract.liveWindow)
        XCTAssertEqual(RailRows.maxTargets, contract.maxTargets)
        XCTAssertFalse(contract.cases.isEmpty)

        for testCase in contract.cases {
            let projection = RailRows.project(
                steps: try testCase.steps.map(railStep), live: testCase.live,
                recoveredStepIds: testCase.recoveredStepIds ?? [],
                runs: (testCase.runs ?? []).map { TurnGroup.Run(id: $0.id, stepIds: $0.stepIds) }
            )
            let rows = projection.rows.map { row in
                Contract.Row(
                    kind: kindName(row.kind),
                    stepIds: row.stepIds,
                    thoughtIds: row.thoughtIds,
                    count: row.count,
                    targets: row.targets,
                    moreTargets: row.moreTargets,
                    missingTargets: row.missingTargets,
                    phase: phaseName(row.phase),
                    agentId: row.agentId,
                    runId: row.runId,
                    retryIds: row.retryIds.isEmpty ? nil : row.retryIds
                )
            }
            XCTAssertEqual(rows, testCase.rows, testCase.name)
            XCTAssertEqual(projection.liveThoughtId, testCase.liveThoughtId, testCase.name)
            XCTAssertEqual(projection.visibleFrom, testCase.visibleFrom, testCase.name)
            XCTAssertEqual(projection.foldedSteps, testCase.foldedSteps, testCase.name)
        }
    }

    func testSettleMatchesTheSharedContract() throws {
        let contract = try loadContract()
        XCTAssertFalse(contract.settleCases.isEmpty)
        for testCase in contract.settleCases {
            let settled = RailRows.settle(steps: try testCase.steps.map(railStep), live: testCase.live)
            XCTAssertEqual(settled.steps.map(\.id), testCase.keptStepIds, testCase.name)
            let pulses = settled.pulses.map { Contract.Pulse(stepId: $0.stepId, thoughtIds: $0.thoughtIds) }
            XCTAssertEqual(pulses, testCase.pulses, testCase.name)
        }
    }

    func testMergedRowRendersCountAndTargets() {
        func search(_ id: String, _ target: String?) -> RailStep {
            RailStep(
                id: id, kind: .tool, phase: .completed, title: "Searched web", summary: "",
                subtitle: target, icon: .search
            )
        }
        let rows = RailRows.project(
            steps: [search("a", "cats"), search("b", "dogs"), search("c", "cats"), search("d", "birds"), search("e", "fish")],
            live: false
        ).rows
        XCTAssertEqual(rows.count, 1)
        XCTAssertEqual(rows[0].displayTitle, "Searched web, 5 times")
        XCTAssertEqual(rows[0].targetsDetail, "cats, dogs, birds +1")
    }

    func testSingleStepKeepsItsTitleAndHasNoTargetsDetailWithoutSubtitle() {
        let step = RailStep(id: "a", kind: .tool, phase: .completed, title: "Ran a command", summary: "", icon: .terminal)
        let row = RailRows.project(steps: [step], live: false).rows[0]
        XCTAssertEqual(row.displayTitle, "Ran a command")
        XCTAssertNil(row.targetsDetail)
    }

    func testFoldedLabel() {
        XCTAssertEqual(RailRows.foldedLabel(3), "3 earlier steps")
        XCTAssertEqual(RailRows.foldedLabel(1), "1 earlier step")
    }
}

final class RailRunLabelsTests: EnglishUITestCase {
    func testRoundSummaryNamesEditsAndSearches() {
        let round = TurnGroup.Run.Round(stepIds: ["a"], edits: 5, lookups: 1, checks: 1, checked: true, checkMs: 3000)
        XCTAssertEqual(RailRunLabels.roundSummary(round), "5 edits · 1 search")
        XCTAssertEqual(RailRunLabels.roundSummary(TurnGroup.Run.Round(stepIds: ["a"], edits: 1)), "1 edit")
        XCTAssertEqual(RailRunLabels.retries(2), "2 retries")
    }

    func testDisplayRowCarriesRunRoundsAndRetries() throws {
        struct Snap: RailSnapshot, Equatable {
            var rail: RailStep
            var id: String { rail.id }
            var asRailStep: RailStep { rail }
            var railThoughtText: String { "" }
            func applyingRailStep(_ rail: RailStep) -> Snap { Snap(rail: rail) }
        }
        func step(_ id: String, _ phase: RailStep.Phase, _ icon: RailStep.Icon = .write) -> Snap {
            Snap(rail: RailStep(id: id, kind: .tool, phase: phase, title: "Edited board", summary: "", subtitle: "b.html", icon: icon))
        }
        let steps = [step("a", .failed), step("b", .completed), step("c", .completed, .browser), step("d", .completed)]
        let run = TurnGroup.Run(
            id: "run_a", stepIds: ["a", "b", "c", "d"], targetLabel: "b.html", title: "Edited board",
            rounds: [.init(stepIds: ["a", "b", "c"], edits: 1, checks: 1, retries: 1, checked: true), .init(stepIds: ["d"], edits: 1)]
        )
        let group = TurnGroup(id: "g", stepIds: ["a", "b", "c", "d"], collapses: true, runs: [run], recoveredStepIds: ["a"])
        let rows = RailDisplay.project(steps, live: false, group: group).rows
        XCTAssertEqual(rows.count, 1)
        let shown = try XCTUnwrap(rows.first?.run)
        XCTAssertEqual(shown.rounds.map(\.number), [1, 2])
        XCTAssertEqual(shown.rounds[0].retried.map(\.id), ["a"])
        XCTAssertEqual(rows[0].step.id, "d")
    }
}
