import UIKit
import XCTest
@testable import MokunCompanion

@MainActor
final class ComposerFieldHeightTests: XCTestCase {
    private let font = UIFont.systemFont(ofSize: 17)

    func testEmptyFieldIsOneLineTall() {
        let content = ComposerFieldHeight.contentHeight(of: "", font: font, width: 300)
        XCTAssertEqual(
            ComposerFieldHeight.height(content: content, lineHeight: font.lineHeight, cap: 400), ceil(font.lineHeight))
    }

    func testFieldGrowsWithItsLines() {
        let one = ComposerFieldHeight.contentHeight(of: "A short note", font: font, width: 300)
        let three = ComposerFieldHeight.contentHeight(of: "First\nSecond\nThird", font: font, width: 300)
        XCTAssertGreaterThan(three, one * 2.5)
    }

    func testLongTextStopsAtTheCap() {
        let long = String(repeating: "A sentence that wraps across the field. ", count: 60)
        let content = ComposerFieldHeight.contentHeight(of: long, font: font, width: 300)
        let cap = ComposerFieldHeight.cap(lineHeight: font.lineHeight, windowHeight: 874)
        XCTAssertGreaterThan(content, cap)
        XCTAssertEqual(ComposerFieldHeight.height(content: content, lineHeight: font.lineHeight, cap: cap), cap)
    }

    func testCapIsAShareOfTheWindowAndFiveLinesWithoutOne() {
        XCTAssertEqual(ComposerFieldHeight.cap(lineHeight: 20, windowHeight: 1000), 1000 * ComposerFieldHeight.windowShare)
        XCTAssertEqual(ComposerFieldHeight.cap(lineHeight: 20, windowHeight: nil), 20 * ComposerFieldHeight.fallbackLines)
        XCTAssertEqual(ComposerFieldHeight.cap(lineHeight: 20, windowHeight: 10), 20, "never under one line")
    }
}
