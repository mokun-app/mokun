import XCTest
@testable import MokunGUIKit

final class UiLocaleHeaderTests: XCTestCase {
    func testAppliesTheBundleLocalizationAndKeepsOtherHeaders() {
        let config = URLSessionConfiguration.ephemeral
        config.httpAdditionalHeaders = ["X-Other": "1"]
        UiLocaleHeader.apply(to: config, bundle: Bundle(for: Self.self))

        let headers = config.httpAdditionalHeaders as? [String: String]
        XCTAssertEqual(headers?["X-Other"], "1")
        XCTAssertEqual(headers?[UiLocaleHeader.name], UiLocaleHeader.value(bundle: Bundle(for: Self.self)))
        XCTAssertFalse(headers?[UiLocaleHeader.name]?.isEmpty ?? true)
    }

    func testHeaderNameMatchesTheContract() throws {
        let contract = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()
            .appendingPathComponent("../../../../contracts/ui-locale.json")
            .standardizedFileURL
        let json = try JSONSerialization.jsonObject(with: Data(contentsOf: contract)) as? [String: Any]
        XCTAssertEqual(json?["header"] as? String, UiLocaleHeader.name)
    }
}
