import MokunGUIKit
import XCTest

/// Recipient row splitting over `contracts/email-recipients.json`, the table the runtime and the
/// desktop client read too.
final class EmailRecipientsContractTests: XCTestCase {
    private struct Contract: Decodable {
        struct Case: Decodable {
            let name: String
            let input: String
            let parts: [String]
        }
        let cases: [Case]
    }

    func testEveryRecipientCaseOfTheContract() throws {
        // MokunGUIKitTests → Tests → MokunGUIKit → packages → repo root
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("contracts/email-recipients.json")
        let cases = try JSONDecoder().decode(Contract.self, from: Data(contentsOf: url)).cases
        XCTAssertFalse(cases.isEmpty)
        for row in cases {
            XCTAssertEqual(EmailDraftFields.recipients(from: row.input), row.parts, row.name)
        }
    }
}
