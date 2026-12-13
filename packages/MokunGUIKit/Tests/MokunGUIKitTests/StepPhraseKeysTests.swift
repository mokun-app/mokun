import XCTest
@testable import MokunGUIKit

final class StepPhraseKeysTests: XCTestCase {
    func testDecodesOnlyTheTitleKeyAndIgnoresArgsAndOtherFields() throws {
        let json = #"""
        {"title":{"key":"label.running_tool","args":{"tool":"invented_tool"},"capitalize":true},
         "summary":[{"key":"text","args":{"text":"a"}}]}
        """#
        let keys = try JSONDecoder().decode(StepPhraseKeys.self, from: Data(json.utf8))
        XCTAssertEqual(keys.title?.key, "label.running_tool")
    }

    func testAbsentTitleMeansDataTitle() throws {
        let keys = try JSONDecoder().decode(StepPhraseKeys.self, from: Data(#"{"subtitle":{"key":"text"}}"#.utf8))
        XCTAssertNil(keys.title)
    }
}
