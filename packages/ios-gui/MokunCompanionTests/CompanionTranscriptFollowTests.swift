import MokunGUIKit
import SwiftUI
import XCTest
@testable import MokunCompanion

/// The transcript keeps its newest line in view only while the reader is there, and draws mid-turn
/// prose once: in the rail of its turn, not again as a message row.
final class CompanionTranscriptFollowTests: XCTestCase {
    private func row(_ fields: [String: Any]) throws -> ChatMessage {
        try JSONDecoder().decode(ChatMessage.self, from: JSONSerialization.data(withJSONObject: fields))
    }

    private func answerStep(_ id: String, _ text: String, paints messageId: String? = nil) -> [String: Any] {
        var step: [String: Any] = ["id": id, "kind": "answer", "phase": "completed", "title": "Answer", "summary": text, "icon": "tool"]
        if let messageId { step["messageId"] = messageId }
        return step
    }

    private func steps(_ raw: [[String: Any]]) throws -> [TurnStepSnapshot] {
        try JSONDecoder().decode([TurnStepSnapshot].self, from: JSONSerialization.data(withJSONObject: raw))
    }

    private let call: [[String: Any]] = [["id": "call_1", "type": "function", "function": ["name": "web_search", "arguments": "{}"]]]

    func testTheLiveRailCoversTheRowItNames() throws {
        let messages = [
            try row(["id": "u1", "role": "user", "text": "Find the opening hours"]),
            try row(["id": "a1", "role": "assistant", "text": "I'll look that up.\n", "toolCalls": call])
        ]
        let live = try steps([answerStep("s1", "I'll look that up.", paints: "a1")])
        XCTAssertEqual(RailNarration.coveredIds(in: messages, liveSteps: live), ["a1"])
        XCTAssertEqual(RailNarration.coveredIds(in: messages, liveSteps: []), [])
    }

    func testARailCoversExactlyTheRowsItsStepsName() throws {
        let rail: [String: Any] = [
            "turnId": "t1", "startedAt": 1,
            "steps": [answerStep("s1", "Checking the timetable.", paints: "a1"), answerStep("s2", "Unnamed prose")]
        ]
        let messages = [
            try row(["id": "u1", "role": "user", "text": "When does the ferry leave?"]),
            try row(["id": "a1", "role": "assistant", "text": "Checking the timetable.", "toolCalls": call]),
            // A step that names no row hides nothing, whatever the words.
            try row(["id": "a1b", "role": "assistant", "text": "Unnamed prose"]),
            try row(["id": "a2", "role": "assistant", "text": "At 9:40.", "turnPresentation": rail]),
            try row(["id": "u2", "role": "user", "text": "And back?"]),
            try row(["id": "a3", "role": "assistant", "text": "Checking the timetable.", "toolCalls": call])
        ]
        XCTAssertEqual(RailNarration.coveredIds(in: messages, liveSteps: []), ["a1"])
    }

    func testNarrationOfALongRunKeepsItsRowWhenNoStepNamesIt() throws {
        let rail: [String: Any] = ["turnId": "t1", "startedAt": 1, "steps": [answerStep("s1", String(repeating: "x", count: 3_997) + "…")]]
        let messages = [
            try row(["id": "u1", "role": "user", "text": "Plan my week"]),
            try row(["id": "a1", "role": "assistant", "text": String(repeating: "x", count: 4_200), "toolCalls": call]),
            try row(["id": "a2", "role": "assistant", "text": "Done.", "turnPresentation": rail])
        ]
        XCTAssertEqual(RailNarration.coveredIds(in: messages, liveSteps: []), [])
    }

    func testTheRowCarryingTheRailStaysEvenWhenItsOwnStepNamesIt() throws {
        let rail: [String: Any] = [
            "turnId": "t1", "startedAt": 1,
            "steps": [
                answerStep("s1", "Checking the timetable.", paints: "a1"),
                answerStep("s2", "The ferry leaves at 9:40.", paints: "a2")
            ]
        ]
        let messages = [
            try row(["id": "u1", "role": "user", "text": "When does the ferry leave?"]),
            try row(["id": "a1", "role": "assistant", "text": "Checking the timetable.", "toolCalls": call]),
            try row(["id": "a2", "role": "assistant", "text": "The ferry leaves at 9:40.", "toolCalls": call,
                     "turnPresentation": rail])
        ]
        XCTAssertEqual(RailNarration.coveredIds(in: messages, liveSteps: []), ["a1"])
        let drawn = RailNarration.railSteps(messages[2].turnPresentation?.steps ?? [], ownId: "a2")
        XCTAssertEqual(drawn.map(\.id), ["s1"])
    }

    func testTheBottomHoldsWithinOneLineOfSlack() {
        // Scrolled to the end under a 150 pt header: the offset stops at content - container - top inset.
        XCTAssertTrue(TranscriptFollowPolicy.isAtBottom(contentHeight: 2256, offsetY: 1489, containerHeight: 617, topInset: 150))
        XCTAssertTrue(TranscriptFollowPolicy.isAtBottom(contentHeight: 2256, offsetY: 1459, containerHeight: 617, topInset: 150))
        XCTAssertFalse(TranscriptFollowPolicy.isAtBottom(contentHeight: 2256, offsetY: 1189, containerHeight: 617, topInset: 150))
        XCTAssertTrue(TranscriptFollowPolicy.isAtBottom(contentHeight: 300, offsetY: -150, containerHeight: 800, topInset: 150))
    }

    func testADragLetsGoAndWhereItRestsDecides() {
        XCTAssertFalse(TranscriptFollowPolicy.following(after: .interacting, atBottom: true, current: true))
        XCTAssertTrue(TranscriptFollowPolicy.following(after: .idle, atBottom: true, current: false))
        XCTAssertFalse(TranscriptFollowPolicy.following(after: .idle, atBottom: false, current: false))
        XCTAssertTrue(TranscriptFollowPolicy.following(after: .decelerating, atBottom: false, current: true))
    }

    func testARestTheReaderDidNotCauseKeepsFollowing() {
        // The transcript's own scroll comes to rest a few points short because a run added a row meanwhile.
        XCTAssertTrue(TranscriptFollowPolicy.following(after: .idle, atBottom: false, current: true))
    }

    func testOnlyAFlingThatReachesTheBottomHoldsAgain() {
        XCTAssertTrue(TranscriptFollowPolicy.followsOnReachingBottom(phase: .decelerating))
        XCTAssertFalse(TranscriptFollowPolicy.followsOnReachingBottom(phase: .idle))
        XCTAssertFalse(TranscriptFollowPolicy.followsOnReachingBottom(phase: .interacting))
    }

    func testEitherHeightMovingReAnchorsOnlyWhileFollowing() {
        let tall = TranscriptExtent(contentHeight: 2000, containerHeight: 800)
        let keyboardUp = TranscriptExtent(contentHeight: 2000, containerHeight: 500)
        XCTAssertTrue(TranscriptFollowPolicy.shouldAnchor(following: true, old: tall, new: keyboardUp))
        XCTAssertTrue(TranscriptFollowPolicy.shouldAnchor(
            following: true, old: tall, new: TranscriptExtent(contentHeight: 2100, containerHeight: 800)))
        XCTAssertFalse(TranscriptFollowPolicy.shouldAnchor(following: true, old: tall, new: tall))
        XCTAssertFalse(TranscriptFollowPolicy.shouldAnchor(following: false, old: tall, new: keyboardUp))
    }

    func testAShortTranscriptFitsAndReadsFromTheTop() {
        XCTAssertTrue(TranscriptExtent(contentHeight: 400, containerHeight: 700).fits)
        XCTAssertTrue(TranscriptExtent(contentHeight: 700, containerHeight: 700).fits)
        XCTAssertFalse(TranscriptExtent(contentHeight: 701, containerHeight: 700).fits)
    }

    func testDistanceFromBottomCountsTheInsetAndNeverGoesNegative() {
        XCTAssertEqual(TranscriptFollowPolicy.distanceFromBottom(
            contentHeight: 2000, offsetY: 900, containerHeight: 800, topInset: 0), 300)
        XCTAssertEqual(TranscriptFollowPolicy.distanceFromBottom(
            contentHeight: 2000, offsetY: 780, containerHeight: 800, topInset: 120), 300)
        XCTAssertEqual(TranscriptFollowPolicy.distanceFromBottom(
            contentHeight: 2000, offsetY: 1260, containerHeight: 800, topInset: 0), 0)
    }

    func testAShortChatPulledPastItsTopHasNothingBelow() {
        // An empty chat with the keyboard up, dragged down: the keyboard shrinks the container, not the content.
        XCTAssertEqual(TranscriptFollowPolicy.distanceFromBottom(
            contentHeight: 234, offsetY: -232, containerHeight: 357, topInset: 116), 0)
        XCTAssertFalse(JumpToLatest.isFar(distanceFromBottom: TranscriptFollowPolicy.distanceFromBottom(
            contentHeight: 234, offsetY: -116, containerHeight: 357, topInset: 116)))
    }

    func testEachMessageKnowsTheCheckpointOfItsTurnsUserMessage() throws {
        let messages = [
            try row(["id": "u1", "role": "user", "text": "a", "checkpointRunId": "run-1"]),
            try row(["id": "a1", "role": "assistant", "text": "b"]),
            try row(["id": "u2", "role": "user", "text": "c"]),
            try row(["id": "a2", "role": "assistant", "text": "d"])
        ]
        let runs = TranscriptSnapshot.revertRunIds(in: messages)
        XCTAssertNil(runs["u1"])
        XCTAssertEqual(runs["a1"], "run-1")
        XCTAssertEqual(runs["u2"], "run-1")
        XCTAssertNil(runs["a2"])
    }

    func testAMessageSentIntoARunKeepsTheRunsCheckpoint() throws {
        let messages = [
            try row(["id": "u1", "role": "user", "text": "a", "checkpointRunId": "run-1"]),
            try row(["id": "u2", "role": "user", "text": "b", "continuesRun": true]),
            try row(["id": "a1", "role": "assistant", "text": "c"])
        ]
        XCTAssertEqual(TranscriptSnapshot.revertRunIds(in: messages)["a1"], "run-1")
    }

    func testTheLiveAnswerAndTheFinishedAnswerShareOneRow() throws {
        let asked = [try row(["id": "u1", "role": "user", "text": "a"])]
        let live = TranscriptRow.items(asked, answering: true).map(\.id)
        let finished = TranscriptRow.items(
            asked + [try row(["id": "a1", "role": "assistant", "text": "b"])], answering: false).map(\.id)
        XCTAssertEqual(live, ["u1", "answer:u1"])
        XCTAssertEqual(finished, live)
    }

    func testOnlyTheLatestAnswerTakesTheTurnIdentity() throws {
        let rows = [
            try row(["id": "u1", "role": "user", "text": "a"]),
            try row(["id": "a1", "role": "assistant", "text": "b"]),
            try row(["id": "u2", "role": "user", "text": "c"])
        ]
        XCTAssertEqual(TranscriptRow.items(rows, answering: false).map(\.id), ["u1", "a1", "u2"])
        // While the run writes, an answer it already stored keeps its own id beside the live row.
        let stored = rows + [try row(["id": "a2", "role": "assistant", "text": "d"])]
        XCTAssertEqual(TranscriptRow.items(stored, answering: true).map(\.id), ["u1", "a1", "u2", "a2", "answer:u2"])
    }
}
