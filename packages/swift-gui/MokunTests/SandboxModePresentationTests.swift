import XCTest
@testable import Mokun

final class SandboxModePresentationTests: XCTestCase {
    func testWithoutAFloorTheStoredChoiceIsShownAndEditable() {
        for stored in ["off", "prefer", "require"] {
            let shown = SandboxModePresentation.make(stored: stored, runtimeFloor: nil)
            XCTAssertEqual(shown, SandboxModePresentation(shown: stored, isLocked: false, lockReason: nil))
        }
    }

    func testARequireFloorShowsAlwaysAndLocksItWithAReason() {
        for stored in ["off", "prefer", "require"] {
            let shown = SandboxModePresentation.make(stored: stored, runtimeFloor: "require")
            XCTAssertEqual(shown.shown, "require")
            XCTAssertTrue(shown.isLocked)
            XCTAssertNotNil(shown.lockReason)
        }
    }

    func testALowerFloorOnlyRaisesWhatFallsBelowIt() {
        XCTAssertEqual(SandboxModePresentation.make(stored: "off", runtimeFloor: "prefer").shown, "prefer")
        XCTAssertEqual(SandboxModePresentation.make(stored: "require", runtimeFloor: "prefer").shown, "require")
        XCTAssertEqual(SandboxModePresentation.make(stored: "off", runtimeFloor: "off").shown, "off")
        XCTAssertFalse(SandboxModePresentation.make(stored: "off", runtimeFloor: "prefer").isLocked)
    }
}
