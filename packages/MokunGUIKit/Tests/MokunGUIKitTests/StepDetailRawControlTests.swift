import XCTest
import MokunGUIKit

final class StepDetailRawControlTests: XCTestCase {
    private struct Contract: Decodable {
        struct Expected: Decodable {
            let showsOutputDirectly: Bool
            let rawControlLabel: String?
            let blocks: [String]
        }

        struct Case: Decodable {
            let name: String
            let detail: StepDetail
            let expected: Expected
        }

        let cases: [Case]
    }

    func testEveryContractCase() throws {
        let contract = try ContractFile.decode(Contract.self, "step-detail.json")
        XCTAssertFalse(contract.cases.isEmpty)
        for item in contract.cases {
            let detail = item.detail
            XCTAssertEqual(detail.rawControlLabel, item.expected.rawControlLabel, item.name)
            XCTAssertEqual(
                detail.output != nil && detail.rawControlLabel == nil,
                item.expected.showsOutputDirectly, item.name
            )
            let present = [
                ("failure", detail.hasFailure), ("facts", detail.hasFacts), ("checks", detail.hasChecks),
                ("list", detail.list != nil), ("output", detail.output != nil), ("images", detail.hasPictures),
            ].filter(\.1).map(\.0)
            XCTAssertEqual(present, item.expected.blocks, item.name)
        }
    }

}
