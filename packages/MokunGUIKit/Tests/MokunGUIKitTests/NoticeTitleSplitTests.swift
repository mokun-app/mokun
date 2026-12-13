import XCTest
@testable import MokunGUIKit

final class NoticeTitleSplitTests: XCTestCase {
    func testSplitsTheColonOfEveryDisplayLanguage() {
        XCTAssertEqual(GenerationNoticePresentation.splitTitle("Rate limited: Wait a moment.")?.title, "Rate limited")
        let french = GenerationNoticePresentation.splitTitle("Limite atteinte\u{202F}: patientez un instant.")
        XCTAssertEqual(french?.title, "Limite atteinte")
        XCTAssertEqual(french?.detail, "patientez un instant.")
        let chinese = GenerationNoticePresentation.splitTitle("额度已用完：请为账户充值后继续。")
        XCTAssertEqual(chinese?.title, "额度已用完")
        XCTAssertEqual(chinese?.detail, "请为账户充值后继续。")
        XCTAssertEqual(GenerationNoticePresentation.splitTitle("失敗：再試行してください")?.title, "失敗")
    }

    func testAnHttpStatusIsATitleButAUrlIsNot() {
        XCTAssertEqual(GenerationNoticePresentation.splitTitle("HTTP 429: Rate limited")?.title, "HTTP 429")
        XCTAssertEqual(GenerationNoticePresentation.splitTitle("HTTP error: upstream closed")?.detail, "upstream closed")
        XCTAssertNil(GenerationNoticePresentation.splitTitle("https://example.com/x: failed"))
    }

    func testTakesTheFirstColonAndKeepsTheBounds() {
        XCTAssertEqual(
            GenerationNoticePresentation.splitTitle("Out of credits: top up: then continue")?.detail,
            "top up: then continue"
        )
        XCTAssertNil(GenerationNoticePresentation.splitTitle("Err: too short title"))
        XCTAssertNil(GenerationNoticePresentation.splitTitle("https://x.y: link"))
        XCTAssertNil(GenerationNoticePresentation.splitTitle(#"Failed: {"error":"x"}"#))
    }

    func testShortStopNoticeIsItsOwnTitleInAnyLanguage() throws {
        let german = try XCTUnwrap(
            GenerationNoticePresentation(phase: "stopped", notice: "Vom Nutzer gestoppt", generating: false)
        )
        XCTAssertEqual(german.title, "Vom Nutzer gestoppt")
        XCTAssertNil(german.detail)
        let japanese = try XCTUnwrap(
            GenerationNoticePresentation(phase: "stopped", notice: "ユーザーが停止しました", generating: false)
        )
        XCTAssertEqual(japanese.title, "ユーザーが停止しました")
    }
}
