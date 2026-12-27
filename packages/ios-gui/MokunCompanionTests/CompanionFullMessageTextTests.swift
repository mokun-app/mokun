import MokunGUIKit
import XCTest
@testable import MokunCompanion

/// Deferred user / assistant bodies: the wire flag, the details reply and the
/// per-chat cache behind the "Show full message" row.
@MainActor
final class CompanionFullMessageTextTests: XCTestCase {
    private func message(_ json: String) throws -> ChatMessage {
        try JSONDecoder().decode(ChatMessage.self, from: Data(json.utf8))
    }

    private final class Counter { var calls: [String] = [] }

    func testTextDeferredDecodesAndDefaultsToAbsent() throws {
        let cut = try message(#"{"id":"m1","role":"assistant","text":"First part","textDeferred":true}"#)
        XCTAssertEqual(cut.textDeferred, true)
        let whole = try message(#"{"id":"m2","role":"user","text":"Hi"}"#)
        XCTAssertNil(whole.textDeferred)
    }

    func testDetailsReplyYieldsTextOrNil() {
        let ok = Data(#"{"result":{"success":true,"message":{"messageId":"m1","text":"The whole body"}}}"#.utf8)
        XCTAssertEqual(CompanionAPI.fullText(fromMessageDetailsReply: ok), "The whole body")
        let noText = Data(#"{"result":{"success":true,"message":{"messageId":"m1","reasoning":"r"}}}"#.utf8)
        XCTAssertNil(CompanionAPI.fullText(fromMessageDetailsReply: noText))
        let refused = Data(#"{"result":{"success":false}}"#.utf8)
        XCTAssertNil(CompanionAPI.fullText(fromMessageDetailsReply: refused))
        XCTAssertNil(CompanionAPI.fullText(fromMessageDetailsReply: Data(#"{"error":{"message":"x"}}"#.utf8)))
    }

    func testLoadFetchesOnceAndServesTheWholeBodyFromCache() async throws {
        let store = FullMessageTextStore()
        let counter = Counter()
        store.bind { id in counter.calls.append(id); return "Whole " + id }
        let cut = try message(#"{"id":"m1","role":"assistant","text":"Part","textDeferred":true}"#)
        XCTAssertTrue(store.isPreview(cut))
        XCTAssertEqual(store.displayText(for: cut), "Part")

        let first = await store.load("m1")
        let second = await store.load("m1")
        XCTAssertEqual(first, "Whole m1")
        XCTAssertEqual(second, "Whole m1")
        XCTAssertEqual(counter.calls, ["m1"])
        XCTAssertFalse(store.isPreview(cut))
        XCTAssertEqual(store.displayText(for: cut), "Whole m1")
    }

    func testFailureIsRetryableAndKeepsThePreview() async throws {
        let store = FullMessageTextStore()
        let counter = Counter()
        store.bind { id in
            counter.calls.append(id)
            return counter.calls.count == 1 ? nil : "Whole"
        }
        let cut = try message(#"{"id":"m1","role":"user","text":"Part","textDeferred":true}"#)

        let failed = await store.load("m1")
        XCTAssertNil(failed)
        XCTAssertEqual(store.states["m1"], .failed)
        XCTAssertTrue(store.isPreview(cut))

        let retried = await store.load("m1")
        XCTAssertEqual(retried, "Whole")
        XCTAssertEqual(store.states["m1"], .loaded("Whole"))
        XCTAssertEqual(counter.calls.count, 2)
    }

    func testLoadBeforeBindFailsAndAnEmptyBodyCountsAsFailure() async {
        let store = FullMessageTextStore()
        let unbound = await store.load("m1")
        XCTAssertNil(unbound)
        XCTAssertEqual(store.states["m1"], .failed)
        store.bind { _ in "" }
        let empty = await store.load("m1")
        XCTAssertNil(empty)
        XCTAssertEqual(store.states["m1"], .failed)
    }

    func testConcurrentLoadsShareOneRequest() async {
        let store = FullMessageTextStore()
        let counter = Counter()
        store.bind { id in
            counter.calls.append(id)
            try? await Task.sleep(for: .milliseconds(50))
            return "Whole"
        }
        async let a = store.load("m1")
        async let b = store.load("m1")
        let results = await [a, b]
        XCTAssertEqual(results, ["Whole", "Whole"])
        XCTAssertEqual(counter.calls.count, 1)
    }

    func testActionTextUsesWholeBodyOnlyForDeferredRows() async throws {
        let store = FullMessageTextStore()
        let counter = Counter()
        store.bind { id in counter.calls.append(id); return "Whole" }
        let plain = try message(#"{"id":"m1","role":"user","text":"Short"}"#)
        let cut = try message(#"{"id":"m2","role":"assistant","text":"Part","textDeferred":true}"#)

        let plainText = await store.actionText(for: plain)
        let cutText = await store.actionText(for: cut)
        XCTAssertEqual(plainText, "Short")
        XCTAssertEqual(cutText, "Whole")
        XCTAssertEqual(counter.calls, ["m2"])
    }

    // MARK: - light turn bodies

    private func step(_ id: String, _ phase: String, reasoning: String) -> TurnStepSnapshot {
        let json = #"{"id":"\#(id)","kind":"thinking","phase":"\#(phase)","title":"Thinking","summary":"","icon":"memory","reasoning":"\#(reasoning)"}"#
        return try! JSONDecoder().decode(TurnStepSnapshot.self, from: Data(json.utf8))
    }

    private final class TurnCounter { var calls: [String] = [] }

    func testTurnDetailsReplyYieldsStepsOrNil() {
        let ok = Data(#"""
        {"result":{"success":true,"turn":{"turnId":"t1","assistantMessageId":"a1","turnPresentation":
          {"turnId":"t1","startedAt":1,"steps":[{"id":"s1","kind":"thinking","phase":"completed",
          "title":"Thinking","summary":"","icon":"memory","reasoning":"The whole thought."}]}}}}
        """#.utf8)
        XCTAssertEqual(CompanionAPI.turnSteps(fromTurnDetailsReply: ok)?.first?.reasoning, "The whole thought.")
        XCTAssertNil(CompanionAPI.turnSteps(fromTurnDetailsReply: Data(#"{"result":{"success":false}}"#.utf8)))
        XCTAssertNil(CompanionAPI.turnSteps(fromTurnDetailsReply: Data(#"{"error":{"message":"x"}}"#.utf8)))
    }

    func testAFinishedLightTurnIsFetchedOnceAndShownWhole() async {
        let store = FullMessageTextStore()
        let counter = TurnCounter()
        store.bind(fetch: { _ in nil }) { turnId in
            counter.calls.append(turnId)
            return [self.step("s1", "completed", reasoning: "First lines and the rest of the thought.")]
        }
        let light = [step("s1", "completed", reasoning: "First lines")]
        XCTAssertEqual(store.steps(light, turnId: "t1").first?.reasoning, "First lines")

        await store.loadTurnBodies(turnId: "t1", light: light)
        await store.loadTurnBodies(turnId: "t1", light: light)
        XCTAssertEqual(counter.calls, ["t1"])
        XCTAssertEqual(store.steps(light, turnId: "t1").first?.reasoning, "First lines and the rest of the thought.")
        XCTAssertEqual(store.steps(light, turnId: "t2").first?.reasoning, "First lines", "another turn stays light")
    }

    func testALiveTurnFetchesAgainOnlyForANewSettledStepAndKeepsRunningOnesLight() async {
        let store = FullMessageTextStore()
        let counter = TurnCounter()
        store.bind(fetch: { _ in nil }) { turnId in
            counter.calls.append(turnId)
            return [
                self.step("s1", "completed", reasoning: "Whole first thought."),
                self.step("s2", "running", reasoning: "Half of the second")
            ]
        }
        let first = [step("s1", "completed", reasoning: "Whole"), step("s2", "running", reasoning: "Half")]
        await store.loadTurnBodies(turnId: "t1", light: first)
        let shown = store.steps(first, turnId: "t1")
        XCTAssertEqual(shown.map(\.reasoning), ["Whole first thought.", "Half"])

        // Nothing new has settled: no second request.
        await store.loadTurnBodies(turnId: "t1", light: first)
        XCTAssertEqual(counter.calls.count, 1)

        let settled = [step("s1", "completed", reasoning: "Whole"), step("s2", "completed", reasoning: "Half")]
        await store.loadTurnBodies(turnId: "t1", light: settled)
        XCTAssertEqual(counter.calls.count, 2)
    }

    func testAWholeTurnAsksForNothing() {
        let store = FullMessageTextStore()
        let whole = LiveTurnPresentation(turnId: "t1", steps: [], startedAt: 1)
        XCTAssertNil(store.bodiesRequest(for: whole))
        XCTAssertNil(store.bodiesRequest(for: nil))
        var light = whole
        light.bodiesDeferred = true
        XCTAssertNotNil(store.bodiesRequest(for: light))
    }
}
