import XCTest
@testable import MokunGUIKit

/// `contracts/rail-steps.json`: the rules of the rail's step summaries that the Android client reads too.
/// The iPhone-only half of the table (technical text, tool icons, live steps, narration) is read by
/// `CompanionRailStepsContractTests`.
final class RailStepsContractTests: EnglishUITestCase {
    private typealias Json = [String: Any]

    private func table() throws -> Json {
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("contracts/rail-steps.json")
        return try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? Json)
    }

    private func cases(_ key: String) throws -> [Json] {
        let all = try XCTUnwrap(try table()[key] as? [Json], key)
        XCTAssertFalse(all.isEmpty, key)
        return all
    }

    private func number(_ value: Any?) -> Double? {
        (value as? NSNumber).map(\.doubleValue)
    }

    private func railStep(_ raw: Json) -> RailStep {
        let kinds: [String: RailStep.Kind] = ["thinking": .thinking, "tool": .tool, "answer": .answer]
        let phases: [String: RailStep.Phase] = [
            "pending": .pending, "running": .running, "completed": .completed, "failed": .failed, "cancelled": .cancelled
        ]
        let icons: [String: RailStep.Icon] = [
            "read": .read, "write": .write, "terminal": .terminal, "web": .web, "search": .search, "git": .git,
            "document": .document, "browser": .browser, "memory": .memory, "mcp": .mcp, "image": .image, "tool": .tool
        ]
        return RailStep(
            id: raw["id"] as? String ?? "", kind: kinds[raw["kind"] as? String ?? "tool"] ?? .tool,
            phase: phases[raw["phase"] as? String ?? "completed"] ?? .completed,
            title: raw["title"] as? String ?? "", summary: raw["summary"] as? String ?? "",
            subtitle: raw["subtitle"] as? String, icon: icons[raw["icon"] as? String ?? "tool"] ?? .tool,
            reasoning: raw["reasoning"] as? String, toolName: raw["toolName"] as? String,
            targetPath: raw["targetPath"] as? String, startedAt: number(raw["startedAt"]),
            completedAt: number(raw["completedAt"]), thinkingDurationMs: number(raw["thinkingDurationMs"]).map(Int.init)
        )
    }

    private func collapseStep(_ raw: Json) -> CollapseStep {
        let step = railStep(raw)
        let kind: CollapseStep.Kind = step.kind == .thinking ? .thinking : step.kind == .tool ? .tool : .answer
        let phases: [RailStep.Phase: CollapseStep.Phase] = [
            .pending: .pending, .running: .running, .completed: .completed, .failed: .failed, .cancelled: .cancelled
        ]
        return CollapseStep(
            kind: kind, phase: phases[step.phase] ?? .completed, thinkingDurationMs: step.thinkingDurationMs,
            startedAt: step.startedAt, completedAt: step.completedAt)
    }

    func testCoalesceThinking() throws {
        for entry in try cases("coalesceThinking") {
            let name = entry["name"] as? String ?? ""
            let merged = TurnStepCoalesce.coalesceThinking((entry["steps"] as? [Json] ?? []).map(railStep))
            let expected = entry["expect"] as? [Json] ?? []
            XCTAssertEqual(merged.count, expected.count, name)
            for (step, want) in zip(merged, expected) {
                for (key, value) in want {
                    let got: Any? = {
                        switch key {
                        case "id": return step.id
                        case "phase": return "\(step.phase)"
                        case "title": return step.title
                        case "summary": return step.summary
                        case "subtitle": return step.subtitle
                        case "icon": return "\(step.icon)"
                        case "reasoning": return step.reasoning
                        case "thinkingDurationMs": return step.thinkingDurationMs
                        case "startedAt": return step.startedAt
                        case "completedAt": return step.completedAt
                        default: return "unknown key"
                        }
                    }()
                    if value is NSNull {
                        XCTAssertNil(got, "\(name): \(key)")
                    } else if let text = value as? String {
                        XCTAssertEqual(got as? String, text, "\(name): \(key)")
                    } else {
                        XCTAssertEqual(number(got), number(value), "\(name): \(key)")
                    }
                }
            }
        }
    }

    func testToolTitleBase() throws {
        for entry in try cases("toolTitleBase") {
            XCTAssertEqual(
                TurnStepCoalesce.toolTitleBase(entry["title"] as? String ?? ""), entry["base"] as? String,
                entry["name"] as? String ?? "")
        }
        XCTAssertEqual(try table()["repeatedTitleTemplate"] as? String, "{title}, {count} times")
        XCTAssertEqual(TurnStepCoalesce.repeatedTitle("Read", count: 4), "Read, 4 times")
    }

    func testThoughtDurationWords() throws {
        XCTAssertEqual(try number(table()["minDisplayedMs"]), Double(ThinkingDurationFormat.minDisplayedMs))
        for entry in try cases("thoughtDuration") {
            let ms = Int(number(entry["ms"]) ?? 0)
            XCTAssertEqual(ThinkingDurationFormat.formatThought(ms), entry["englishThought"] as? String, "\(ms)")
            XCTAssertEqual(ThinkingDurationFormat.formatThinking(ms), entry["englishThinking"] as? String, "\(ms)")
        }
    }

    func testThinkingStepMilliseconds() throws {
        for entry in try cases("thinkingStepMs") {
            let step = collapseStep(entry["step"] as? Json ?? [:])
            let now = Date(timeIntervalSince1970: (number(entry["nowMs"]) ?? 0) / 1000)
            XCTAssertEqual(
                ThinkingDurationFormat.stepMs(step, now: now), Int(number(entry["ms"]) ?? -1),
                entry["name"] as? String ?? "")
        }
    }

    func testSettledSecondsAndRunningSince() throws {
        XCTAssertEqual(try number(table()["minRunningSeconds"]), Double(RailStepDuration.minRunningSeconds))
        for entry in try cases("settledSeconds") {
            let steps = (entry["steps"] as? [Json] ?? []).map(railStep)
            XCTAssertEqual(
                RailStepDuration.settledSeconds(steps), (entry["seconds"] as? NSNumber).map(\.intValue),
                entry["name"] as? String ?? "")
        }
        for entry in try cases("runningSince") {
            let steps = (entry["steps"] as? [Json] ?? []).map(railStep)
            let expected = number(entry["startedAt"]).map { Date(timeIntervalSince1970: $0 / 1000) }
            XCTAssertEqual(RailStepDuration.runningSince(steps), expected, entry["name"] as? String ?? "")
        }
    }

    func testRunLabels() throws {
        for entry in try cases("roundSummary") {
            let round = TurnGroup.Run.Round(
                stepIds: ["a"], edits: Int(number(entry["edits"]) ?? 0), lookups: Int(number(entry["lookups"]) ?? 0))
            XCTAssertEqual(RailRunLabels.roundSummary(round), entry["english"] as? String, entry["name"] as? String ?? "")
        }
        for entry in try cases("checkLabel") {
            let steps = (entry["icons"] as? [String] ?? []).map {
                railStep(["id": "s", "kind": "tool", "icon": $0])
            }
            let key = entry["key"] as? String
            XCTAssertEqual(
                RailRunLabels.checkLabel(steps), key == "checkedInBrowser" ? RailRunLabels.checkedInBrowser : RailRunLabels.checked,
                entry["name"] as? String ?? "")
        }
    }
}

extension RailStep: RailSnapshot {
    public var asRailStep: RailStep { self }
    public var railThoughtText: String { reasoning ?? "" }
    public func applyingRailStep(_ rail: RailStep) -> RailStep { rail }
}
