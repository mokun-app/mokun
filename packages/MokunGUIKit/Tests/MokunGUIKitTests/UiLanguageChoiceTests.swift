import XCTest
@testable import MokunGUIKit

final class UiLanguageChoiceTests: XCTestCase {
    private let shipped = ["en", "de", "es", "fr", "ja", "zh-Hans"]

    func testNoAppLanguageIsSystem() {
        XCTAssertEqual(UiLanguageChoice.choice(appDomain: nil, shipped: shipped), UiLanguageChoice.system)
        XCTAssertEqual(UiLanguageChoice.choice(appDomain: ["Other": 1], shipped: shipped), UiLanguageChoice.system)
    }

    func testReadsTheCatalogTheAppLanguageResolvesTo() {
        XCTAssertEqual(UiLanguageChoice.choice(appDomain: ["AppleLanguages": ["ja"]], shipped: shipped), "ja")
        XCTAssertEqual(UiLanguageChoice.choice(appDomain: ["AppleLanguages": ["de-DE"]], shipped: shipped), "de")
        XCTAssertEqual(UiLanguageChoice.choice(appDomain: ["AppleLanguages": ["zh-Hans-CN"]], shipped: shipped), "zh-Hans")
    }

    func testStoreWritesAndClearsTheAppLanguage() throws {
        let suite = "UiLanguageChoiceTests.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }

        UiLanguageChoice.store("fr", defaults: defaults)
        XCTAssertEqual(UiLanguageChoice.choice(appDomain: defaults.persistentDomain(forName: suite), shipped: shipped), "fr")
        UiLanguageChoice.store(UiLanguageChoice.system, defaults: defaults)
        XCTAssertNil(defaults.persistentDomain(forName: suite)?["AppleLanguages"])
    }

    func testNamesEachLanguageInItself() {
        XCTAssertEqual(UiLanguageChoice.endonym("de"), "Deutsch")
        XCTAssertEqual(UiLanguageChoice.endonym("fr"), "Français")
        XCTAssertEqual(UiLanguageChoice.endonym("ja"), "日本語")
    }
}
