import XCTest
@testable import MokunCompanion

/// The chat on screen never loses text it showed when the state stream moves to another chat: it keeps
/// the newest copy the stream gave it, and only a frame of its own chat replaces that copy.
final class CompanionTranscriptSourceTests: XCTestCase {
    private let garden = "chat-garden"
    private let recipes = "chat-recipes"

    private func frame(_ json: String) throws -> CompanionState {
        try JSONDecoder().decode(CompanionState.self, from: Data(json.utf8))
    }

    private func message(_ id: String, _ role: String, _ text: String, order: Int) -> String {
        #"{"id":"\#(id)","role":"\#(role)","text":"\#(text)","createdAt":\#(order),"order":\#(order)}"#
    }

    /// The stream as `CompanionAPI` applies it: full frames replace, patches merge, every change updates the held copy.
    private struct Stream {
        var state = CompanionState()
        var held: HeldTranscript?
        let shown: String

        mutating func full(_ next: CompanionState) {
            state = next
            held = HeldTranscript.after(state, shown: shown, current: held)
        }

        mutating func patch(_ patch: CompanionState) {
            state.apply(patch: patch)
            held = HeldTranscript.after(state, shown: shown, current: held)
        }

        func visibleTexts(of sessionId: String, stored: [ChatMessage] = []) -> [String] {
            TranscriptSource.messages(of: sessionId, live: state, held: held, stored: stored)
                .filter(\.isTranscriptRow).compactMap(\.text)
        }
    }

    private var question: String { message("u1", "user", "How tall do sunflowers grow?", order: 1) }
    private var answer: String { message("a1", "assistant", "Most reach two to three metres by late summer.", order: 2) }

    func testAFinishedAnswerStaysWhenTheStreamMovesToAnotherChat() throws {
        var stream = Stream(shown: garden)
        stream.full(try frame(
            #"{"sessionId":"\#(garden)","generating":true,"streamingText":"Most reach","messages":[\#(question)],"todos":[{"id":"t1","content":"Answer","status":"in_progress"}]}"#
        ))
        stream.patch(try frame(
            #"{"generating":false,"streamingText":null,"messagesDelta":{"upsert":[\#(answer)]},"todos":[{"id":"t1","content":"Answer","status":"completed"}]}"#
        ))
        let settled = stream.visibleTexts(of: garden)
        XCTAssertEqual(settled, ["How tall do sunflowers grow?", "Most reach two to three metres by late summer."])

        // Another chat takes the stream (the offline prefetch, another device, a restarted runtime).
        stream.full(try frame(
            #"{"sessionId":"\#(recipes)","messages":[\#(message("r1", "user", "A soup for four?", order: 1))]}"#
        ))
        // The chat opened empty from disk; it keeps what the stream gave it, not that older copy.
        XCTAssertEqual(stream.visibleTexts(of: garden), settled)
        XCTAssertEqual(
            TranscriptSource.todos(of: garden, live: stream.state, held: stream.held, stored: []).map(\.status),
            ["completed"])

        // Its own full frame (the resync after a refocus) is the copy again.
        stream.full(try frame(
            #"{"sessionId":"\#(garden)","messages":[\#(question),\#(answer),\#(message("u2", "user", "And in pots?", order: 3))]}"#
        ))
        XCTAssertEqual(stream.visibleTexts(of: garden).last, "And in pots?")
    }

    func testTheStoredCopyShowsOnlyUntilTheStreamCarriedTheChat() throws {
        let stored = try JSONDecoder().decode([ChatMessage].self, from: Data("[\(question)]".utf8))
        var stream = Stream(shown: garden)
        stream.full(try frame(#"{"sessionId":"\#(recipes)","messages":[]}"#))
        XCTAssertEqual(stream.visibleTexts(of: garden, stored: stored), ["How tall do sunflowers grow?"])

        stream.full(try frame(#"{"sessionId":"\#(garden)","messages":[\#(question),\#(answer)]}"#))
        stream.full(try frame(#"{"sessionId":"\#(recipes)","messages":[]}"#))
        XCTAssertEqual(stream.visibleTexts(of: garden, stored: stored).count, 2)
    }

    func testTheChatsOwnFramesStayAuthoritativeAfterARewind() throws {
        var stream = Stream(shown: garden)
        stream.full(try frame(#"{"sessionId":"\#(garden)","messages":[\#(question),\#(answer)]}"#))
        stream.patch(try frame(#"{"messagesDelta":{"upsert":[],"removeIds":["u1","a1"]}}"#))
        XCTAssertEqual(stream.visibleTexts(of: garden), [])
        // The held copy follows the rewind too, so a later stream move does not bring the old rows back.
        stream.full(try frame(#"{"sessionId":"\#(recipes)","messages":[]}"#))
        XCTAssertEqual(stream.visibleTexts(of: garden), [])
    }

    func testOnlyTheChatOnScreenIsHeld() throws {
        var stream = Stream(shown: garden)
        stream.full(try frame(#"{"sessionId":"\#(recipes)","messages":[\#(question)]}"#))
        XCTAssertNil(stream.held)
    }

    func testANotOpenReadOfAnotherChatNeverRefocuses() {
        XCTAssertTrue(CompanionAPI.refocusesOnNotOpen(target: garden, shown: garden))
        XCTAssertFalse(CompanionAPI.refocusesOnNotOpen(target: recipes, shown: garden))
        XCTAssertFalse(CompanionAPI.refocusesOnNotOpen(target: recipes, shown: nil))
        XCTAssertFalse(CompanionAPI.refocusesOnNotOpen(target: "", shown: ""))
    }
}
