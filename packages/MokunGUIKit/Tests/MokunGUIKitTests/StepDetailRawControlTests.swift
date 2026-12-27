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

    /// `contracts/legacy-session-backfill.json`: the rows the runtime restores for an old chat.
    func testARestoredOldChatDecodes() throws {
        struct Row: Decodable {
            let id: String
            let presentation: MessagePresentation?
            let subAgentRun: SubAgentRunPresentation?
        }
        struct Fixture: Decodable { let migrated: [Row] }
        let rows = try ContractFile.decode(Fixture.self, "legacy-session-backfill.json").migrated
        func row(_ id: String) throws -> Row { try XCTUnwrap(rows.first { $0.id == id }) }

        XCTAssertEqual(try row("search").presentation?.detail?.list?.records.map(\.site), ["garden.example"])
        XCTAssertNil(try row("fetch").presentation?.detail?.list)
        XCTAssertEqual(try row("research").presentation?.detail?.list?.records.first?.snippet, "Layer green and brown.")
        let run = try XCTUnwrap(try row("n1").subAgentRun)
        XCTAssertNil(run.agentType)
        XCTAssertEqual(run.steps.map(\.toolName), ["workspace_read"])
    }
}
