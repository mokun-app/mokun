import XCTest
@testable import MokunGUIKit

final class RailBeatsTests: EnglishUITestCase {
    private struct Contract: Decodable {
        struct Step: Decodable {
            let id: String
            let kind: String
            let phase: String
            let title: String
            let subtitle: String?
            let icon: String?
            let subAgentId: String?
            let toolName: String?
            let targetPath: String?
        }

        struct Chip: Decodable, Equatable {
            let kind: String
            let stepIds: [String]
            let count: Int
            let title: String?
            let targets: [String]
            let moreTargets: Int
            let missingTargets: Int
            let phase: String
            let agentId: String?
            let runId: String?
            let retryIds: [String]?
        }

        struct Beat: Decodable, Equatable {
            let thoughtIds: [String]
            let chips: [Chip]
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
            let beats: [Beat]
            let liveThoughtId: String?
            let visibleFrom: Int
            let foldedSteps: Int
        }

        let liveWindow: Int
        let maxTargets: Int
        let exploreIcons: [String]
        let cases: [Case]
    }

    private func loadContract() throws -> Contract {
        // MokunGUIKitTests → Tests → MokunGUIKit → packages → repo root
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .appendingPathComponent("contracts/rail-beats.json")
        return try JSONDecoder().decode(Contract.self, from: Data(contentsOf: url))
    }

    private static let phases: [String: RailStep.Phase] = [
        "pending": .pending, "running": .running, "completed": .completed, "failed": .failed, "cancelled": .cancelled,
    ]
    private static let icons: [String: RailStep.Icon] = [
        "read": .read, "write": .write, "terminal": .terminal, "web": .web, "search": .search, "git": .git,
        "document": .document, "browser": .browser, "memory": .memory, "mcp": .mcp, "image": .image, "tool": .tool,
    ]

    private func railStep(_ step: Contract.Step) throws -> RailStep {
        let kind: RailStep.Kind
        switch step.kind {
        case "thinking": kind = .thinking
        case "tool": kind = .tool
        case "answer": kind = .answer
        default: throw XCTSkip("unknown step kind \(step.kind)")
        }
        return RailStep(
            id: step.id, kind: kind, phase: try XCTUnwrap(Self.phases[step.phase]), title: step.title,
            summary: "", subtitle: step.subtitle, icon: Self.icons[step.icon ?? "tool"] ?? .tool,
            toolName: step.toolName, targetPath: step.targetPath, subAgentId: step.subAgentId
        )
    }

    private func name(of kind: RailChip.Kind) -> String {
        switch kind {
        case .tool: return "tool"
        case .explore: return "explore"
        case .agent: return "agent"
        case .run: return "run"
        }
    }

    private func chip(_ chip: RailChip) -> Contract.Chip {
        Contract.Chip(
            kind: name(of: chip.kind), stepIds: chip.stepIds, count: chip.count, title: chip.title,
            targets: chip.targets, moreTargets: chip.moreTargets, missingTargets: chip.missingTargets,
            phase: Self.phases.first { $0.value == chip.phase }?.key ?? "?",
            agentId: chip.agentId, runId: chip.runId, retryIds: chip.retryIds.isEmpty ? nil : chip.retryIds
        )
    }

    func testProjectionMatchesTheSharedContract() throws {
        let contract = try loadContract()
        XCTAssertEqual(RailBeats.liveWindow, contract.liveWindow)
        XCTAssertEqual(RailBeats.maxTargets, contract.maxTargets)
        XCTAssertEqual(Set(contract.exploreIcons), Set(RailBeats.exploreIcons.compactMap { icon in
            Self.icons.first { $0.value == icon }?.key
        }))
        XCTAssertFalse(contract.cases.isEmpty)

        for testCase in contract.cases {
            let projection = RailBeats.project(
                steps: try testCase.steps.map(railStep), live: testCase.live,
                recoveredStepIds: testCase.recoveredStepIds ?? [],
                runs: (testCase.runs ?? []).map { TurnGroup.Run(id: $0.id, stepIds: $0.stepIds) }
            )
            let beats = projection.beats.map { Contract.Beat(thoughtIds: $0.thoughtIds, chips: $0.chips.map(chip)) }
            XCTAssertEqual(beats, testCase.beats, testCase.name)
            XCTAssertEqual(projection.liveThoughtId, testCase.liveThoughtId, testCase.name)
            XCTAssertEqual(projection.visibleFrom, testCase.visibleFrom, testCase.name)
            XCTAssertEqual(projection.foldedSteps, testCase.foldedSteps, testCase.name)
        }
    }

    func testOtherTargetsAreWordsNotABareCount() {
        let chip = RailChip(
            kind: .tool, stepIds: ["a"], title: "Edited", targets: ["a.ts", "b.ts", "c.ts"], moreTargets: 2,
            missingTargets: 0, phase: .completed, agentId: nil, runId: nil
        )
        XCTAssertEqual(chip.targetsDetail, "a.ts, b.ts, c.ts and 2 more")
        var one = chip
        one.moreTargets = 0
        XCTAssertEqual(one.targetsDetail, "a.ts, b.ts, c.ts")
    }

}
