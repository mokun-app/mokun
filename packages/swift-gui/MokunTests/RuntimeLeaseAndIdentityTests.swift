import XCTest
@testable import Mokun

final class RuntimeLeaseReapTests: XCTestCase {
    private let now: Double = 1_000_000

    func testYieldLiveWhenHeartbeatFresh() {
        let decision = RuntimeLeaseReap.decide(
            lease: RuntimeLeaseSnapshot(pid: 7, heartbeatAt: now - 10_000),
            nowMs: now,
            selfPid: 1,
            isAlive: { _ in true },
            readStart: { _ in nil }
        )
        XCTAssertEqual(decision, .yieldLive)
    }

    func testReapWhenHeartbeatStale() {
        let decision = RuntimeLeaseReap.decide(
            lease: RuntimeLeaseSnapshot(pid: 7, heartbeatAt: now - 60_000),
            nowMs: now,
            selfPid: 1,
            isAlive: { _ in true },
            readStart: { _ in nil }
        )
        XCTAssertEqual(decision, .reap)
    }

    func testPidReusedWhenStartTimeDiffers() {
        let decision = RuntimeLeaseReap.decide(
            lease: RuntimeLeaseSnapshot(pid: 7, heartbeatAt: now, pidStartTime: "Mon A"),
            nowMs: now,
            selfPid: 1,
            isAlive: { _ in true },
            readStart: { _ in "Mon B" }
        )
        XCTAssertEqual(decision, .pidReused)
    }

    func testRemoveStaleWhenDead() {
        let decision = RuntimeLeaseReap.decide(
            lease: RuntimeLeaseSnapshot(pid: 7, heartbeatAt: now),
            nowMs: now,
            selfPid: 1,
            isAlive: { _ in false },
            readStart: { _ in nil }
        )
        XCTAssertEqual(decision, .removeStale)
    }

    func testSkipSelf() {
        let decision = RuntimeLeaseReap.decide(
            lease: RuntimeLeaseSnapshot(pid: 42),
            nowMs: now,
            selfPid: 42,
            isAlive: { _ in true },
            readStart: { _ in nil }
        )
        XCTAssertEqual(decision, .skipSelf)
    }
}

final class RuntimeIdentityTests: XCTestCase {
    func testProtocolMismatchBlocksConnect() {
        let mismatch = RuntimeHealthProbe.evaluate(
            expectedBuildHash: "app",
            health: RuntimeHealthPayload(ok: true, buildHash: "app", protocolVersion: 9)
        )
        XCTAssertEqual(mismatch, .protocolVersion(expected: 1, actual: 9))
        XCTAssertTrue(mismatch?.blocksConnect == true)
    }

    func testBuildHashMismatchWarnsOnly() {
        let mismatch = RuntimeHealthProbe.evaluate(
            expectedBuildHash: "aaaa",
            health: RuntimeHealthPayload(ok: true, buildHash: "bbbb", protocolVersion: 1)
        )
        XCTAssertEqual(mismatch, .buildHash(app: "aaaa", runtime: "bbbb"))
        XCTAssertFalse(mismatch?.blocksConnect == true)
    }

    func testMatchingIdentityIsNil() {
        let mismatch = RuntimeHealthProbe.evaluate(
            expectedBuildHash: "same",
            health: RuntimeHealthPayload(ok: true, buildHash: "same", protocolVersion: 1)
        )
        XCTAssertNil(mismatch)
    }
}

final class StructuredToolTimelineTests: XCTestCase {
    private func toolMessage(
        id: String,
        order: Int,
        callId: String,
        phase: PresentationPhase?,
        text: String
    ) -> StoreMessage {
        var message = StoreMessage(
            id: id,
            order: order,
            role: .tool,
            text: text,
            reasoning: nil,
            createdAt: 1_700_000_000 + Double(order),
            agentId: nil,
            toolName: "workspace_read",
            toolCallId: callId,
            toolCalls: nil,
            attachmentPaths: nil,
            documentAttachments: nil,
            isError: nil,
            checkpointRunId: nil,
            citations: nil,
            inlineWidget: nil
        )
        if let phase {
            message.presentation = MessagePresentation(
                kind: .tool,
                phase: phase,
                title: "Read",
                subtitle: nil,
                summary: "Read",
                icon: .read,
                argsPreview: nil,
                targetPath: nil,
                command: nil,
                query: nil,
                startedAt: nil,
                completedAt: nil,
                thinkingDurationMs: nil
            )
        }
        return message
    }

    func testStructuredPathCollapsesWithoutEternalRunning() {
        let running = toolMessage(id: "a", order: 0, callId: "call_1", phase: .running, text: "⚙ Reading…")
        let done = toolMessage(id: "b", order: 1, callId: "call_1", phase: .completed, text: "✓ Read file")
        let collapsed = collapseToolMessagesByCallId([running, done])
        XCTAssertEqual(collapsed.count, 1)
        XCTAssertEqual(toolStatus(for: collapsed[0]), "Done")
        XCTAssertTrue(sessionHasStructuredToolData([running, done]))
        let timeline = toolTimelineMessages([running, done])
        XCTAssertEqual(timeline.count, 1)
        XCTAssertEqual(toolStatus(for: timeline[0]), "Done")
    }

    func testStructuredWinsOverLegacySibling() {
        let structured = toolMessage(id: "a", order: 0, callId: "call_1", phase: .completed, text: "✓ done")
        let legacyRunning = toolMessage(id: "b", order: 1, callId: "call_1", phase: .running, text: "⚙ Reading…")
        let firstWins = collapseToolMessagesByCallId([structured, legacyRunning])
        XCTAssertEqual(firstWins.count, 1)
        XCTAssertEqual(toolStatus(for: firstWins[0]), "Done")
    }

    func testLegacyMergeStillUsedWithoutPresentation() {
        let placeholder = toolMessage(id: "a", order: 0, callId: "call_9", phase: nil, text: "⚙ creating…")
        let result = toolMessage(
            id: "b",
            order: 1,
            callId: "call_9",
            phase: nil,
            text: "✓ Document created successfully"
        )
        XCTAssertFalse(sessionHasStructuredToolData([placeholder, result]))
        let merged = toolTimelineMessages([placeholder, result])
        XCTAssertEqual(merged.count, 1)
        XCTAssertEqual(toolStatus(for: merged[0]), "Done")
    }
}

final class RuntimeInertBootTests: XCTestCase {
    @MainActor
    func testKillStaleProcessesIsNoOpWhenInert() {
        let manager = RuntimeManager()
        // Must not throw or attempt to reap when inert is forced true.
        manager.killStaleProcesses(isInert: true)
        XCTAssertNil(manager.port)
    }
}
