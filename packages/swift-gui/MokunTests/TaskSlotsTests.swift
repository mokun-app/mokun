import XCTest
@testable import Mokun

@MainActor
final class TaskSlotsTests: XCTestCase {
    func testSupersededTaskIsNotCurrentAndSkipsFinally() async {
        let slot = LatestTaskSlot()
        var busy = true
        var wrote: [String] = []
        var releaseFirst: CheckedContinuation<Void, Never>?
        slot.start({ isCurrent in
            await withCheckedContinuation { releaseFirst = $0 }
            if isCurrent() { wrote.append("first") }
        }, finally: { busy = false })
        await Task.yield()
        slot.start({ isCurrent in
            if isCurrent() { wrote.append("second") }
        }, finally: { })
        releaseFirst?.resume()
        await slot.waitUntilIdle()
        try? await Task.sleep(nanoseconds: 20_000_000)
        XCTAssertEqual(wrote, ["second"])
        XCTAssertTrue(busy, "a superseded task must not clear the newer task's busy flag")
    }

    func testFinallyRunsForTheNewestTask() async {
        let slot = LatestTaskSlot()
        var done = false
        slot.start({ _ in }, finally: { done = true })
        await slot.waitUntilIdle()
        XCTAssertTrue(done)
        XCTAssertFalse(slot.isRunning)
    }

    func testCancelledSlotSkipsFinally() async {
        let slot = LatestTaskSlot()
        var done = false
        slot.start({ _ in try? await Task.sleep(nanoseconds: 50_000_000) }, finally: { done = true })
        slot.cancel()
        try? await Task.sleep(nanoseconds: 100_000_000)
        XCTAssertFalse(done)
    }

    func testSerialQueueRunsEveryItemInOrderWithoutCancelling() async {
        let queue = SerialTaskQueue()
        var log: [String] = []
        queue.enqueue {
            log.append("a-start")
            try? await Task.sleep(nanoseconds: 30_000_000)
            log.append("a-end")
        }
        queue.enqueue { log.append("b") }
        await queue.waitUntilIdle()
        XCTAssertEqual(log, ["a-start", "a-end", "b"])
    }

    func testCancelAllStopsQueuedItems() async {
        let queue = SerialTaskQueue()
        var ran = false
        queue.enqueue { try? await Task.sleep(nanoseconds: 50_000_000) }
        queue.enqueue { ran = true }
        queue.cancelAll()
        try? await Task.sleep(nanoseconds: 120_000_000)
        XCTAssertFalse(ran)
    }
}
