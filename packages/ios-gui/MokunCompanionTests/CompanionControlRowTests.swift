import MokunGUIKit
import XCTest
@testable import MokunCompanion

/// Rows the runtime marks `audience: "control"` are harness-only: not listed, and never the body of a step.
final class CompanionControlRowTests: XCTestCase {
    private func rows(_ json: String) throws -> [ChatMessage] {
        try JSONDecoder().decode([ChatMessage].self, from: Data(json.utf8))
    }

    func testControlRowsAreNotListed() throws {
        let messages = try rows(#"""
        [{"id":"u1","role":"user","text":"Plan the herb beds"},
         {"id":"s1","role":"system","text":"Press [Enter] to resume","audience":"control"},
         {"id":"t1","role":"tool","toolCallId":"c1","audience":"control",
          "presentation":{"kind":"tool","phase":"running","title":"Draft e-mail","summary":"","icon":"tool",
                          "emailDraft":{"to":["sam@example.com"],"cc":[],"bcc":[],"subject":"Seeds","body":"Hello",
                                          "mailtoUrl":"mailto:sam@example.com"}}},
         {"id":"a1","role":"assistant","text":"Here is the plan","audience":"user"}]
        """#)
        XCTAssertEqual(messages.filter(\.isTranscriptRow).map(\.id), ["u1", "a1"])
    }

    func testASupersededRowNeverReplacesTheSettledOneOfItsCall() throws {
        let messages = try rows(#"""
        [{"id":"t1","role":"tool","toolCallId":"c1","text":"done"},
         {"id":"t2","role":"tool","toolCallId":"c1","text":"started","audience":"control"}]
        """#)
        let step = try JSONDecoder().decode(
            TurnStepSnapshot.self,
            from: Data(#"{"id":"x","kind":"tool","phase":"completed","title":"Read","summary":"","icon":"read","toolCallId":"c1"}"#.utf8))
        XCTAssertEqual(ToolMessageIndex(messages).message(for: step)?.id, "t1")
    }
}
