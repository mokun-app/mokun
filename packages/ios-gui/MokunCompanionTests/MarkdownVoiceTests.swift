import MokunGUIKit
import XCTest
@testable import MokunCompanion

final class MarkdownVoiceTests: XCTestCase {
    func testChatAnswerKeepsTheSerifAtTheChatSize() {
        let voice = MarkdownVoice(face: .body(isCodeSurface: false), isThought: false)
        XCTAssertFalse(voice.usesSans)
        XCTAssertEqual(voice.bodySize(proseSize: 17), 17)
    }

    func testCodeAnswerIsSansTwoPointsUnder() {
        let voice = MarkdownVoice(face: .body(isCodeSurface: true), isThought: false)
        XCTAssertTrue(voice.usesSans)
        XCTAssertEqual(voice.bodySize(proseSize: 17), 15)
        XCTAssertEqual(voice.bodySize(proseSize: 12), ProseFace.legibilityFloor)
    }

    func testThoughtIsSansAtItsOwnSizeOnEverySurface() {
        for code in [false, true] {
            let voice = MarkdownVoice(face: .body(isCodeSurface: code), isThought: true)
            XCTAssertTrue(voice.usesSans)
            XCTAssertEqual(voice.bodySize(proseSize: 13), 13)
        }
    }
}
