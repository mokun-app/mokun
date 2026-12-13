import XCTest
@testable import MokunGUIKit

final class RailHeaderTests: XCTestCase {
    private struct Contract: Decodable {
        struct Chip: Decodable {
            let key: String
            let text: String
            let failed: Bool?
        }

        struct Part: Decodable, Equatable {
            let text: String
            let failed: Bool
        }

        struct Case: Decodable {
            let name: String
            let headlineText: String?
            let chips: [Chip]
            let runningThoughtLabel: String?
            let expanded: Bool
            let hasFoldedRows: Bool
            let title: [Part]
            let clock: String?
            let trailing: String?
            let chipsLine: [Part]
            let showsDiff: Bool
        }

        let timeKeys: [String]
        let runningThoughtKey: String
        let cases: [Case]
    }

    private func loadContract() throws -> Contract {
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .appendingPathComponent("contracts/rail-header.json")
        return try JSONDecoder().decode(Contract.self, from: Data(contentsOf: url))
    }

    private func parts(_ list: [TurnGroup.HeaderPart]) -> [Contract.Part] {
        list.map { Contract.Part(text: $0.text, failed: $0.isFailed) }
    }

    func testEveryContractCase() throws {
        let contract = try loadContract()
        XCTAssertFalse(contract.cases.isEmpty)
        for entry in contract.cases {
            let group = TurnGroup(
                id: "group_a", stepIds: ["a", "b"], collapses: true, headlineText: entry.headlineText,
                chips: entry.chips.map { .init(key: $0.key, text: $0.text, failed: $0.failed == true) }
            )
            let header = group.header(runningThoughtLabel: entry.runningThoughtLabel, expanded: entry.expanded, hasFoldedRows: entry.hasFoldedRows)
            XCTAssertEqual(parts(header.title), entry.title, entry.name)
            XCTAssertEqual(header.clock, entry.clock, entry.name)
            XCTAssertEqual(header.trailing, entry.trailing, entry.name)
            XCTAssertEqual(parts(header.chipsLine), entry.chipsLine, entry.name)
            XCTAssertEqual(header.showsDiff, entry.showsDiff, entry.name)
        }
    }
}
