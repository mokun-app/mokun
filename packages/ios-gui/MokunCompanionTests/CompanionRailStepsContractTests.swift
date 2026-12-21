import XCTest
@testable import MokunCompanion

/// The iPhone half of `contracts/rail-steps.json`: technical text, tool icons, live steps, elapsed time,
/// narration, the live reasoning overlay, the diff total and the one-line detail of a finished row.
/// The kit half is read by `RailStepsContractTests` in MokunGUIKit.
final class CompanionRailStepsContractTests: XCTestCase {
    private typealias Json = [String: Any]

    private func table() throws -> Json {
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("contracts/rail-steps.json")
        return try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? Json)
    }

    private func cases(_ key: String) throws -> [Json] {
        let all = try XCTUnwrap(try table()[key] as? [Json], key)
        XCTAssertFalse(all.isEmpty, key)
        return all
    }

    private func name(_ entry: Json) -> String { entry["name"] as? String ?? "" }

    private func wireStep(_ raw: Json) -> Json {
        var json = raw
        json["title"] = json["title"] ?? ""
        json["summary"] = json["summary"] ?? ""
        json["icon"] = json["icon"] ?? "tool"
        return json
    }

    private func snapshot(_ raw: Json) throws -> TurnStepSnapshot {
        try JSONDecoder().decode(TurnStepSnapshot.self, from: JSONSerialization.data(withJSONObject: wireStep(raw)))
    }

    private func snapshots(_ raw: Any?) throws -> [TurnStepSnapshot] {
        try (raw as? [Json] ?? []).map(snapshot)
    }

    private func ids(_ steps: [TurnStepSnapshot]) -> [String] { steps.map(\.id) }

    func testTechnicalDumpFailureLineAndUrlShape() throws {
        for entry in try cases("technicalDump") {
            XCTAssertEqual(
                looksLikeTechnicalDump(entry["text"] as? String ?? ""), entry["technical"] as? Bool, name(entry))
        }
        for entry in try cases("failureFallback") {
            let step = try snapshot(["id": "s", "kind": "tool", "phase": "failed", "summary": entry["summary"] ?? "",
                                     "subtitle": entry["subtitle"] ?? NSNull()])
            let line = entry["line"] as? String
            XCTAssertEqual(
                turnToolFailureFallback(raw: entry["raw"] as? String, step: step), line ?? "Something went wrong.", name(entry))
        }
        for entry in try cases("urlOrHost") {
            XCTAssertEqual(
                TurnRailRowFacts.looksLikeUrlOrHost(entry["text"] as? String ?? ""), entry["matches"] as? Bool, name(entry))
        }
    }

    func testToolIconAndLiveSteps() throws {
        for entry in try cases("toolIcon") {
            XCTAssertEqual(
                presentationIcon(forToolName: entry["toolName"] as? String).rawValue, entry["icon"] as? String,
                "\(entry["toolName"] ?? "nil")")
        }
        for entry in try cases("liveSteps") {
            let steps = try snapshots(entry["steps"])
            XCTAssertEqual(ids(liveRunningSteps(in: steps)), entry["live"] as? [String], name(entry))
            XCTAssertEqual(ids(collapsedHistorySteps(in: steps)), entry["history"] as? [String], name(entry))
        }
    }

    func testElapsedTime() throws {
        for entry in try cases("turnElapsed") {
            let now = Date(timeIntervalSince1970: ((entry["nowMs"] as? NSNumber)?.doubleValue ?? 0) / 1000)
            XCTAssertEqual(
                turnElapsedMs(try snapshots(entry["steps"]), now: now), (entry["ms"] as? NSNumber)?.intValue, name(entry))
        }
        let english = Locale(identifier: "en")
        for entry in try cases("elapsedLabel") {
            let seconds = (entry["totalSeconds"] as? NSNumber)?.intValue ?? 0
            if let label = entry["english"] as? String {
                XCTAssertEqual(elapsedLabel(seconds: seconds, locale: english), label)
            }
        }
        for entry in try cases("summaryCarriesDuration") {
            XCTAssertEqual(
                railSummaryCarriesDuration(try snapshots(entry["steps"])), entry["carries"] as? Bool, name(entry))
        }
    }

    func testNarration() throws {
        for entry in try cases("narrationCovered") {
            let rows: [ChatMessage] = try (entry["messages"] as? [Json] ?? []).map { raw in
                var json: Json = ["id": raw["id"] ?? "", "role": "assistant"]
                if let rail = raw["rail"] {
                    json["turnPresentation"] = ["turnId": "t", "steps": (rail as? [Json] ?? []).map(wireStep), "startedAt": 0]
                }
                return try JSONDecoder().decode(ChatMessage.self, from: JSONSerialization.data(withJSONObject: json))
            }
            XCTAssertEqual(
                RailNarration.coveredIds(in: rows, liveSteps: try snapshots(entry["liveSteps"])),
                Set(entry["covered"] as? [String] ?? []), name(entry))
        }
        for entry in try cases("narrationOwnSteps") {
            let steps = RailNarration.railSteps(try snapshots(entry["steps"]), ownId: entry["ownId"] as? String ?? "")
            XCTAssertEqual(ids(steps), entry["ids"] as? [String], name(entry))
        }
    }

    func testLiveReasoningOverlay() throws {
        for entry in try cases("liveReasoningOverlay") {
            let result = overlayLiveStreamingReasoning(
                try snapshots(entry["steps"]), streamingReasoning: entry["streaming"] as? String)
            let want = (entry["reasoning"] as? [Json] ?? []).map { [$0["id"] as? String, $0["reasoning"] as? String] }
            XCTAssertEqual(result.map { [$0.id, $0.reasoning] }, want, name(entry))
        }
    }

    func testDiffTotalFilesAndFinishedDetail() throws {
        for entry in try cases("filesChanged") {
            let steps = try snapshots(entry["steps"])
            let total = aggregateDiffStats(from: steps)
            let want = entry["total"] as? Json ?? [:]
            XCTAssertEqual(total.additions, (want["additions"] as? NSNumber)?.intValue, name(entry))
            XCTAssertEqual(total.deletions, (want["deletions"] as? NSNumber)?.intValue, name(entry))
            let files = buildFilesChangedSummary(from: steps)?.files.map {
                [$0.path, $0.displayName, "\($0.additions)", "\($0.deletions)"]
            }
            let wantFiles = (entry["files"] as? [Json])?.map {
                [$0["path"] as? String ?? "", $0["displayName"] as? String ?? "",
                 "\(($0["additions"] as? NSNumber)?.intValue ?? -1)", "\(($0["deletions"] as? NSNumber)?.intValue ?? -1)"]
            }
            XCTAssertEqual(files, wantFiles, name(entry))
        }
        for entry in try cases("finishedDetail") {
            let step = try snapshot(["id": "s", "kind": "tool", "phase": "completed"].merging(
                entry["step"] as? Json ?? [:]) { _, new in new })
            XCTAssertEqual(turnToolFinishedCollapsedDetail(step: step), entry["detail"] as? String, name(entry))
        }
    }
}
