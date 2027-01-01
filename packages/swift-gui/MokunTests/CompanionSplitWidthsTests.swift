import XCTest
@testable import Mokun

@MainActor
final class CompanionSplitWidthsTests: XCTestCase {
    func testAWidthIsKeptWithTheRoomItWasDraggedIn() throws {
        let suite = "CompanionSplitWidthsTests"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let widths = CompanionSplitWidths(defaults: defaults)
        XCTAssertNil(widths.chosen(for: .browser))

        let layout = MainShellLayout.resolve(windowWidth: 1920, inspectorMode: "hidden", supportsInspector: true, companion: .browser)
        let binding = widths.binding(.browser, in: layout)
        XCTAssertEqual(binding.wrappedValue, 560)
        binding.wrappedValue = 900

        let expected = CompanionSplitWidths.Chosen(width: 900, room: 1648)
        XCTAssertEqual(widths.chosen(for: .browser), expected)
        XCTAssertEqual(CompanionSplitWidths(defaults: defaults).chosen(for: .browser), expected)
        XCTAssertNil(widths.chosen(for: .canvas))
    }

    func testAWidthStoredWithoutItsRoomIsTakenAsItIs() throws {
        let suite = "CompanionSplitWidthsTests.old"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        defaults.set(700.0, forKey: MokunDefaultsKey.browserSplitWidth)
        XCTAssertEqual(CompanionSplitWidths(defaults: defaults).chosen(for: .browser), .init(width: 700, room: nil))
    }
}
