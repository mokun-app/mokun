import MokunGUIKit
import XCTest
@testable import MokunCompanion

/// Runs every case of `contracts/step-detail.json` through the companion's decoded `StepDetail`.
final class CompanionStepDetailContractTests: XCTestCase {
    private func cases() throws -> [[String: Any]] {
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent() // MokunCompanionTests
            .deletingLastPathComponent() // ios-gui
            .deletingLastPathComponent() // packages
            .deletingLastPathComponent() // repo root
            .appendingPathComponent("contracts/step-detail.json")
        let object = try JSONSerialization.jsonObject(with: Data(contentsOf: url))
        return try XCTUnwrap((object as? [String: Any])?["cases"] as? [[String: Any]])
    }

    func testRecordLinkDecodesAndLinksTheTitle() throws {
        let json = #"{"list":{"records":[{"title":"Raised beds","url":"https://garden.example/beds","site":"garden.example"},{"title":"Plain"}],"rawLabel":"Raw"}}"#
        let detail = try JSONDecoder().decode(StepDetail.self, from: Data(json.utf8))
        let records = try XCTUnwrap(detail.list?.records)
        XCTAssertEqual(records[0].site, "garden.example")
        XCTAssertEqual(records[0].titleText.runs.compactMap(\.link).first?.absoluteString, "https://garden.example/beds")
        XCTAssertTrue(String(records[0].titleText.characters).hasSuffix("garden.example"))
        XCTAssertNil(records[1].url)
        XCTAssertNil(records[1].titleText.runs.compactMap(\.link).first)
    }

    func testEveryContractCase() throws {
        let all = try cases()
        XCTAssertFalse(all.isEmpty)
        for item in all {
            let name = item["name"] as? String ?? "?"
            let detail = try JSONDecoder().decode(
                StepDetail.self, from: JSONSerialization.data(withJSONObject: try XCTUnwrap(item["detail"]))
            )
            let expected = try XCTUnwrap(item["expected"] as? [String: Any])
            XCTAssertEqual(detail.rawControlLabel, expected["rawControlLabel"] as? String, name)
            XCTAssertEqual(
                detail.output != nil && detail.rawControlLabel == nil,
                expected["showsOutputDirectly"] as? Bool, name
            )
            var present: Set<String> = []
            if detail.hasFailure { present.insert("failure") }
            if detail.hasFacts { present.insert("facts") }
            if detail.hasChecks { present.insert("checks") }
            if detail.list != nil { present.insert("list") }
            if detail.output != nil { present.insert("output") }
            if !(detail.images ?? []).isEmpty { present.insert("images") }
            XCTAssertEqual(present, Set(expected["blocks"] as? [String] ?? []), name)
        }
    }

    /// `contracts/legacy-session-backfill.json`: the rows the runtime restores for an old chat.
    func testARestoredOldChatDecodes() throws {
        struct Fixture: Decodable { let migrated: [ChatMessage] }
        var root = URL(fileURLWithPath: #filePath)
        for _ in 0..<4 { root.deleteLastPathComponent() }
        let data = try Data(contentsOf: root.appendingPathComponent("contracts/legacy-session-backfill.json"))
        let rows = try JSONDecoder().decode(Fixture.self, from: data).migrated
        func row(_ id: String) throws -> ChatMessage { try XCTUnwrap(rows.first { $0.id == id }) }

        XCTAssertEqual(try row("research").presentation?.detail?.list?.records.first?.snippet, "Layer green and brown.")
        XCTAssertEqual(try row("fetch").presentation?.detail?.output?.truncated, false)
        XCTAssertNil(try row("n1").subAgentRun?.agentType)
        XCTAssertEqual(try row("n1").subAgentRun?.steps.map(\.toolName), ["workspace_read"])
    }
}
