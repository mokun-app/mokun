import MokunGUIKit
import XCTest

final class ThinkingLevelClampTests: XCTestCase {
    private let effort = ThinkingLevelCatalog(
        controllable: true, levelIds: ["off", "low", "high", "max"], defaultLevelId: "high")

    func testAStoredLevelTheModelOffersIsKept() {
        XCTAssertEqual(ThinkingLevelClamp.clamp("low", to: effort), "low")
    }

    func testLegacyAliasesMapOntoTheModelsOwnSteps() {
        XCTAssertEqual(ThinkingLevelClamp.clamp("fast", to: effort), "off")
        XCTAssertEqual(ThinkingLevelClamp.clamp("deep", to: effort), "max")
    }

    func testAutoAndUnknownLevelsFallToTheModelsDefault() {
        XCTAssertEqual(ThinkingLevelClamp.clamp("auto", to: effort), "high")
        XCTAssertEqual(ThinkingLevelClamp.clamp("xhigh", to: effort), "high")
    }

    func testAModelWithoutAControlShowsItsDefault() {
        let fixed = ThinkingLevelCatalog(controllable: false, levelIds: [], defaultLevelId: "")
        XCTAssertEqual(ThinkingLevelClamp.clamp("deep", to: fixed), "auto")
    }

    func testAStoredLevelIsKeptUntilTheModelNamesItsLevels() {
        let unlisted = ThinkingLevelCatalog(controllable: true, levelIds: [], defaultLevelId: "auto")
        XCTAssertEqual(ThinkingLevelClamp.clamp("deep", to: unlisted), "deep")
    }
}
