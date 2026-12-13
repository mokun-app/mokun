import UIKit
import XCTest
@testable import MokunCompanion

final class CompanionIncognitoTests: XCTestCase {
    private func decode(_ json: String) throws -> CompanionState {
        try JSONDecoder().decode(CompanionState.self, from: Data(json.utf8))
    }

    func testOnlyTheFocusedIncognitoChatReadsAsIncognito() throws {
        let state = try decode(#"{"sessionId":"s1","incognito":true}"#)
        XCTAssertTrue(IncognitoChatPolicy.isIncognito(state, sessionId: "s1"))
        XCTAssertFalse(IncognitoChatPolicy.isIncognito(state, sessionId: "s2"), "another chat is not the incognito one")
    }

    func testOrdinaryAndUnknownChatsAreNotIncognito() throws {
        XCTAssertFalse(IncognitoChatPolicy.isIncognito(try decode(#"{"sessionId":"s1","incognito":false}"#), sessionId: "s1"))
        XCTAssertFalse(IncognitoChatPolicy.isIncognito(try decode(#"{"sessionId":"s1"}"#), sessionId: "s1"))
        XCTAssertFalse(IncognitoChatPolicy.isIncognito(try decode(#"{"sessionId":"s1","incognito":"yes"}"#), sessionId: "s1"))
    }

    func testBundledGlyphsExistAndTheRobotMarksSubAgents() {
        XCTAssertNotNil(UIImage(named: CompanionSymbol.incognito))
        XCTAssertNotNil(UIImage(named: CompanionSymbol.robot))
        XCTAssertEqual(ChatInfoSlot.agents.icon, CompanionSymbol.robot)
        XCTAssertTrue(CompanionSymbol.isAsset(ChatInfoSlot.agents.icon))
        XCTAssertFalse(CompanionSymbol.isAsset(ChatInfoSlot.files.icon))
    }
}
