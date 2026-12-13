import XCTest
@testable import MokunGUIKit

final class StepDetailRawControlTests: XCTestCase {
    private struct Contract: Decodable {
        struct Detail: Decodable {
            struct Output: Decodable { let rawLabel: String? }
            struct List: Decodable { let rawLabel: String? }
            let output: Output?
            let list: List?
        }

        struct Expected: Decodable {
            let showsOutputDirectly: Bool
            let rawControlLabel: String?
        }

        struct Case: Decodable {
            let name: String
            let detail: Detail
            let expected: Expected
        }

        let cases: [Case]
    }

    func testEveryContractCase() throws {
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .appendingPathComponent("contracts/step-detail.json")
        let contract = try JSONDecoder().decode(Contract.self, from: Data(contentsOf: url))
        XCTAssertFalse(contract.cases.isEmpty)
        for item in contract.cases {
            let hasOutput = item.detail.output != nil
            let label = StepDetailRawControl.label(
                hasOutput: hasOutput,
                hasList: item.detail.list != nil,
                outputRawLabel: item.detail.output?.rawLabel,
                listRawLabel: item.detail.list?.rawLabel
            )
            XCTAssertEqual(label, item.expected.rawControlLabel, item.name)
            XCTAssertEqual(hasOutput && label == nil, item.expected.showsOutputDirectly, item.name)
        }
    }
}
