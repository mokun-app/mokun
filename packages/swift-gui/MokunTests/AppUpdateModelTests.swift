import XCTest
@testable import Mokun

@MainActor
private final class StubUpdateDriver: AppUpdateDriving {
    var canCheckForUpdates = true
    var automaticallyChecksForUpdates = true
    private(set) var checks = 0
    private var handler: (@MainActor () -> Void)?
    func checkForUpdates() { checks += 1 }
    func onCanCheckChange(_ handler: @escaping @MainActor () -> Void) { self.handler = handler }
    func flipCanCheck(_ value: Bool) { canCheckForUpdates = value; handler?() }
}

@MainActor
final class AppUpdateModelTests: XCTestCase {
    func testStartsFromTheDriversState() {
        let driver = StubUpdateDriver()
        driver.automaticallyChecksForUpdates = false
        let model = AppUpdateModel(driver: driver)
        XCTAssertTrue(model.canCheck)
        XCTAssertFalse(model.automaticChecks)
    }

    func testSwitchWritesThroughAndReadsBack() {
        let driver = StubUpdateDriver()
        let model = AppUpdateModel(driver: driver)
        model.setAutomaticChecks(false)
        XCTAssertFalse(driver.automaticallyChecksForUpdates)
        XCTAssertFalse(model.automaticChecks)
    }

    func testCheckForwardsAndFollowsAvailability() {
        let driver = StubUpdateDriver()
        let model = AppUpdateModel(driver: driver)
        model.checkForUpdates()
        XCTAssertEqual(driver.checks, 1)
        driver.flipCanCheck(false)
        XCTAssertFalse(model.canCheck)
    }
}
