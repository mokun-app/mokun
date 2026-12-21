import XCTest
@testable import MokunCompanion

/// The approval card's half of `contracts/companion-asks.json`: how the card reads and which buttons it offers.
final class CompanionApprovalContractTests: XCTestCase {
    private typealias Json = [String: Any]

    private func cases() throws -> [Json] {
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("contracts/companion-asks.json")
        let table = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? Json)
        return try XCTUnwrap(table["approvals"] as? [Json])
    }

    private func ask(_ entry: Json) throws -> PendingPermission {
        let options = (entry["alwaysOptionIds"] as? [String] ?? []).map {
            ["id": $0, "kind": "rule", "label": "Scope", "help": "Help", "value": $0]
        }
        var json: Json = [
            "presentation": ["title": "Run", "subtitle": "Tool", "alwaysLabel": "Always", "alwaysOptions": options]
        ]
        if let level = entry["safetyLevel"] as? String { json["safetyLevel"] = level }
        if let warning = entry["safetyWarning"] as? String { json["safetyWarning"] = warning }
        if entry["dryRun"] as? Bool == true { json["dryRun"] = [String: Any]() }
        return try JSONDecoder().decode(PendingPermission.self, from: JSONSerialization.data(withJSONObject: json))
    }

    func testEveryApprovalCase() throws {
        let all = try cases()
        XCTAssertFalse(all.isEmpty)
        for entry in all {
            let name = entry["name"] as? String ?? ""
            let choices = ApprovalChoices.make(for: try ask(entry))
            let want = entry["expect"] as? Json ?? [:]
            let kinds: [ApprovalChoices.Kind: String] = [.command: "command", .dryRun: "dryRun", .refused: "refused"]
            XCTAssertEqual(kinds[choices.kind], want["kind"] as? String, name)
            XCTAssertEqual(choices.canAllow, want["canAllow"] as? Bool, name)
            XCTAssertEqual(choices.denyIsDefault, want["denyIsDefault"] as? Bool, name)
            XCTAssertEqual(choices.remember.map(\.id), want["remember"] as? [String], name)
            XCTAssertEqual(choices.directRemember?.id, want["directRemember"] as? String, name)
        }
    }
}
