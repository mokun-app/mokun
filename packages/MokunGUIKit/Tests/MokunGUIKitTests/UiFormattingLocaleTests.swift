import XCTest
@testable import MokunGUIKit

final class UiFormattingLocaleTests: XCTestCase {
    func testUiLanguageWinsOverTheSystemLanguageAndKeepsTheSystemRegion() {
        let locale = UiFormattingLocale.current(uiLanguage: "de", system: Locale(identifier: "en_US"))
        XCTAssertEqual(locale.language.languageCode?.identifier, "de")
        XCTAssertEqual(locale.region?.identifier, "US")
    }

    func testScriptedLanguagesKeepTheirScript() {
        let locale = UiFormattingLocale.current(uiLanguage: "zh-Hans", system: Locale(identifier: "de_DE"))
        XCTAssertEqual(locale.language.languageCode?.identifier, "zh")
        XCTAssertEqual(locale.language.script?.identifier, "Hans")
        XCTAssertEqual(locale.region?.identifier, "DE")
    }

    func testNumbersFollowTheUiLanguage() {
        let de = UiFormattingLocale.current(uiLanguage: "de", system: Locale(identifier: "de_DE"))
        let en = UiFormattingLocale.current(uiLanguage: "en", system: Locale(identifier: "en_US"))
        XCTAssertEqual(1200.formatted(.number.locale(de)), "1.200")
        XCTAssertEqual(1200.formatted(.number.locale(en)), "1,200")
    }
}
