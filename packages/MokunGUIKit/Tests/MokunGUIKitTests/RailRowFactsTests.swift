import XCTest
@testable import MokunGUIKit

final class RailRowFactsTests: XCTestCase {
    private struct Contract: Decodable {
        struct Expect: Decodable, Equatable {
            let detail: String?
            let programs: [String]
            let morePrograms: Int
            let outcome: String?
        }

        struct Case: Decodable {
            let name: String
            let title: String
            let detail: String?
            let programs: [String]
            let outcome: String?
            let running: Bool
            let failed: Bool
            let merged: Bool
            let expect: Expect
        }

        let maxPrograms: Int
        let cases: [Case]
    }

    func testEveryContractCase() throws {
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("contracts/rail-row-facts.json")
        let contract = try JSONDecoder().decode(Contract.self, from: Data(contentsOf: url))
        XCTAssertFalse(contract.cases.isEmpty)
        for entry in contract.cases {
            let facts = RailRowFacts.resolve(
                title: entry.title, detail: entry.detail, programs: entry.programs, outcome: entry.outcome,
                running: entry.running, failed: entry.failed, merged: entry.merged, maxPrograms: contract.maxPrograms
            )
            let got = Contract.Expect(
                detail: facts.detail, programs: facts.programs, morePrograms: facts.morePrograms, outcome: facts.outcome
            )
            XCTAssertEqual(got, entry.expect, entry.name)
        }
    }

    func testWordsAreUnicodeNotAscii() {
        let facts = RailRowFacts.resolve(
            title: "Führe ärger aus", detail: nil, programs: ["ärger", "är"], outcome: nil,
            running: false, failed: false, merged: false
        )
        XCTAssertEqual(facts.programs, ["är"])
    }
}
