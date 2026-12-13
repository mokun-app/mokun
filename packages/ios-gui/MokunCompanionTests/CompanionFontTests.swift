import SwiftUI
import XCTest
@testable import MokunCompanion

final class CompanionFontTests: XCTestCase {
    func testBaseSizeAtTheDefaultTextSize() {
        XCTAssertEqual(CompanionFont.points(base: 13, face: .chrome, at: .large), 13, accuracy: 0.01)
    }

    func testPointsGrowWithTheTextSizeAndStopAtTheCap() {
        let small = CompanionFont.points(base: 13, face: .chrome, at: .small)
        let large = CompanionFont.points(base: 13, face: .chrome, at: .large)
        let huge = CompanionFont.points(base: 13, face: .chrome, at: .accessibility5)
        XCTAssertLessThan(small, large)
        XCTAssertGreaterThan(huge, large)
        XCTAssertEqual(CompanionFont.points(base: 17, face: .prose, at: .accessibility5), 17 * 1.55, accuracy: 0.01)
        XCTAssertEqual(CompanionFont.points(base: 13, face: .mono, at: .accessibility5), 13 * 1.7, accuracy: 0.01)
    }

    func testChromeIsUncappedAndOutgrowsTheOldCapAtAccessibilitySizes() {
        XCTAssertNil(CompanionFont.growthCap(.chrome))
        XCTAssertGreaterThan(CompanionFont.points(base: 13, face: .chrome, at: .accessibility5), 13 * 1.7)
    }

    func testChromeRolesFollowTheirOwnTextStyleCurve() {
        let ramp: [(CGFloat, UIFont.TextStyle)] = [
            (34, .largeTitle), (22, .title2), (20, .title3), (17, .body), (16, .callout),
            (15, .subheadline), (13, .footnote), (12, .caption1), (11, .caption2), (14, .body),
        ]
        for (base, style) in ramp {
            XCTAssertEqual(CompanionFont.textStyle(base: base, face: .chrome), style, "\(base)")
        }
        XCTAssertEqual(CompanionFont.textStyle(base: 13, face: .prose), .body)
        XCTAssertEqual(CompanionFont.textStyle(base: 13, face: .mono), .body)
    }

    func testSmallRolesGrowFasterThanBodyAtLargeSizes() {
        let caption = CompanionFont.points(base: 12, face: .chrome, at: .accessibility2) / 12
        let body = CompanionFont.points(base: 17, face: .chrome, at: .accessibility2) / 17
        XCTAssertGreaterThan(caption, body)
    }

    func testRailRolesKeepTheirRatioToTheChatTextSize() {
        XCTAssertEqual(MokunType.railTitle.size, 15)
        XCTAssertEqual(MokunType.railDetail.size, 13)
        XCTAssertEqual(MokunType.railGlyph.weight, .medium)
        XCTAssertTrue(MokunType.railTitle.followsChatText)
        XCTAssertFalse(CompanionTheme.chrome(15).followsChatText, "other chrome follows Dynamic Type only")
        let atDefault = MokunType.railTitle.uiFont(at: .large).pointSize
        let atLargerChat = MokunType.railTitle.uiFont(at: .large, chatTextScale: 20.0 / 17).pointSize
        XCTAssertEqual(atDefault, 15, accuracy: 0.01)
        XCTAssertEqual(atLargerChat, 15 * 20.0 / 17, accuracy: 0.01)
        XCTAssertEqual(CompanionTheme.chrome(15).uiFont(at: .large, chatTextScale: 2).pointSize, 15, accuracy: 0.01)
        XCTAssertEqual(MokunType.proseLineSpacing(proseSize: 20), 6, accuracy: 0.001)
    }

    func testRailLengthsGrowWithTextAndChatSize() {
        XCTAssertEqual(TurnActivityMetrics.scaled(18, typeSize: .large, chatTextScale: 1), 18, accuracy: 0.01)
        XCTAssertEqual(TurnActivityMetrics.scaled(18, typeSize: .large, chatTextScale: 1.5), 27, accuracy: 0.01)
        XCTAssertGreaterThan(TurnActivityMetrics.scaled(18, typeSize: .accessibility2, chatTextScale: 1), 18)
    }

    func testLineHeightFollowsTheTextSize() {
        let font = CompanionTheme.chrome(15)
        XCTAssertGreaterThan(font.lineHeight(at: .accessibility3), font.lineHeight(at: .large))
    }
}

final class CompanionHostKindTests: XCTestCase {
    func testHealthAnswerNamesTheKindAndAnOldRuntimeIsAMac() {
        XCTAssertEqual(HostKind.parse(health: Data(#"{"ok":true,"host":"pc"}"#.utf8)), .pc)
        XCTAssertEqual(HostKind.parse(health: Data(#"{"ok":true,"host":"mac"}"#.utf8)), .mac)
        XCTAssertEqual(HostKind.parse(health: Data(#"{"ok":true}"#.utf8)), .mac)
        XCTAssertEqual(HostKind.parse(health: Data("nope".utf8)), .mac)
    }

    func testSavedHostWithoutKindDecodesAsMac() throws {
        let json = #"{"id":"6F9619FF-8B86-D011-B42D-00C04FC964FF","name":"Old","baseURL":"https://h:1"}"#
        XCTAssertEqual(try JSONDecoder().decode(CompanionHost.self, from: Data(json.utf8)).kind, .mac)
    }
}
