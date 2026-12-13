import XCTest
@testable import Mokun

@MainActor
final class TurnRailMemoTests: XCTestCase {
    private func step(_ id: String, kind: PresentationKind, messageId: String? = nil) -> TurnStepSnapshot {
        TurnStepSnapshot(
            id: id, kind: kind, phase: .completed, title: "T", summary: "Same words", subtitle: nil, icon: .tool,
            reasoning: nil, toolCallId: nil, toolName: nil, argsPreview: nil,
            startedAt: 1, messageId: messageId
        )
    }

    func testThePaintedRowsAreExactlyTheMessagesAnswerStepsName() {
        let steps = [
            step("s1", kind: .answer, messageId: "a1"),
            step("s2", kind: .answer),
            step("s3", kind: .tool, messageId: "a9")
        ]
        XCTAssertEqual(TurnRailDerivation.paintedMessageIds(in: steps), ["a1"])
        XCTAssertEqual(TurnRailDerivation.paintedMessageIds(in: []), [])
    }

    func testTokensThatDoNotChangeTheRailHitTheMemo() {
        let memo = TurnRailMemo()
        let presentation = LiveTurnPresentation(turnId: "t1", steps: [], startedAt: 1)
        let key = TurnRailMemo.Key(
            blocksVersion: 4, turnId: "turn_a1", itemCount: 2_000,
            liveHasToolMaterial: true, presentation: presentation
        )
        let derived = TurnRailDerivation(
            steps: [], summary: "s", coveredToolIds: [], paintedMessageIds: ["a1"]
        )
        var computed = 0
        for _ in 0..<2_000 {
            _ = memo.derive(key: key) { computed += 1; return derived }
        }
        XCTAssertEqual(computed, 1)
        XCTAssertEqual(memo.computeCount, 1)

        let next = TurnRailMemo.Key(
            blocksVersion: 5, turnId: "turn_a1", itemCount: 2_000,
            liveHasToolMaterial: true, presentation: presentation
        )
        _ = memo.derive(key: next) { computed += 1; return derived }
        XCTAssertEqual(computed, 2)
    }
}
