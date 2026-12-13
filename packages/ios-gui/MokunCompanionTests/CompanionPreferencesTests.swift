import UserNotifications
import XCTest
@testable import MokunCompanion

/// The phone's own choices: its notification level over the computer's, and the appearance override.
final class CompanionPreferencesTests: XCTestCase {
    func testFollowingTheComputerAppliesItsLevelAndOwnChoicesOverrideIt() {
        XCTAssertEqual(NotificationPreference.followComputer.level(computerSetting: "important"), .important)
        XCTAssertEqual(NotificationPreference.followComputer.level(computerSetting: nil), .all, "an unknown level reads as all")
        XCTAssertEqual(NotificationPreference.off.level(computerSetting: "all"), .off)
        XCTAssertEqual(NotificationPreference.all.level(computerSetting: "off"), .all)
        XCTAssertEqual(NotificationPreference.important.level(computerSetting: "all"), .important)
    }

    func testAnOverrideFiltersEventsLikeTheComputerLevelWould() {
        let level = NotificationPreference.important.level(computerSetting: "all")
        XCTAssertFalse(CompanionNotificationPlanner.shouldPost(.runCompleted, level: level, appIsActive: false, sessionFocused: false))
        XCTAssertTrue(CompanionNotificationPlanner.shouldPost(.needsYou, level: level, appIsActive: false, sessionFocused: false))
    }

    func testSystemAppearanceLeavesTheSchemeToTheDevice() {
        XCTAssertNil(AppearancePreference.system.colorScheme)
        XCTAssertEqual(AppearancePreference.light.colorScheme, .light)
        XCTAssertEqual(AppearancePreference.dark.colorScheme, .dark)
    }
}

final class CompanionPermissionAskTests: XCTestCase {
    func testOnlyAnUndeterminedStatusIsAsked() {
        XCTAssertTrue(CompanionNotificationPlanner.shouldAskPermission(.notDetermined))
        for answered: UNAuthorizationStatus in [.authorized, .denied, .provisional, .ephemeral] {
            XCTAssertFalse(CompanionNotificationPlanner.shouldAskPermission(answered))
        }
    }
}
