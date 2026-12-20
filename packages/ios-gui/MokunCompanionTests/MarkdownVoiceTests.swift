import MokunGUIKit
import SwiftUI
import XCTest
@testable import MokunCompanion

final class MarkdownVoiceTests: XCTestCase {
    func testChatAnswerKeepsTheSerifAtTheChatSize() {
        let voice = MarkdownVoice(face: .body(isCodeSurface: false), isThought: false)
        XCTAssertEqual(voice.bodySize(proseSize: 17), 17)
        XCTAssertEqual(voice.bodyFont(17).face, .prose)
        XCTAssertEqual(voice.bodyFont(17, italic: true).face, .proseItalic)
    }

    func testCodeAnswerIsSansALittleUnderTheSerif() {
        let voice = MarkdownVoice(face: .body(isCodeSurface: true), isThought: false)
        XCTAssertEqual(voice.bodySize(proseSize: 17), 17 * ProseFace.companionSansScale, accuracy: 0.001)
        XCTAssertEqual(voice.bodySize(proseSize: 17), 16, accuracy: 0.05)
        XCTAssertEqual(voice.bodySize(proseSize: 11), ProseFace.legibilityFloor)
        XCTAssertEqual(voice.bodyFont(16).face, .proseSans)
    }

    func testCodeAnswerGrowsWithDynamicTypeLikeTheSerif() {
        let chat = MarkdownVoice(face: .serif, isThought: false)
        let code = MarkdownVoice(face: .sans, isThought: false)
        let serifBase = chat.bodySize(proseSize: 17)
        let sansBase = code.bodySize(proseSize: 17)
        for typeSize in [DynamicTypeSize.xSmall, .large, .xxxLarge, .accessibility3, .accessibility5] {
            let serif = CompanionFont.points(base: serifBase, face: chat.bodyFont(serifBase).face, at: typeSize)
            let sans = CompanionFont.points(base: sansBase, face: code.bodyFont(sansBase).face, at: typeSize)
            XCTAssertEqual(sans / serif, ProseFace.companionSansScale, accuracy: 0.01, "\(typeSize)")
        }
    }

    func testThoughtIsChromeAtItsOwnSizeOnEverySurface() {
        for code in [false, true] {
            let voice = MarkdownVoice(face: .body(isCodeSurface: code), isThought: true)
            XCTAssertEqual(voice.bodySize(proseSize: 13), 13)
            XCTAssertEqual(voice.bodyFont(13).face, .chrome)
        }
    }
}
