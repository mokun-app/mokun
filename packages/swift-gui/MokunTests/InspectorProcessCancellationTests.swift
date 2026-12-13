import XCTest
@testable import Mokun

final class InspectorProcessCancellationTests: XCTestCase {
    /// A superseded reload cancels its `git status`; the child must end with it
    /// instead of running to completion.
    func testCancellingTheCallerEndsTheChildProcess() async throws {
        let started = ContinuousClock.now
        let task = Task { () -> Bool in
            do {
                _ = try await InspectorProcess.run("/bin/sleep", ["30"])
                return false
            } catch {
                return true
            }
        }
        try await Task.sleep(for: .milliseconds(300))
        task.cancel()
        let failed = await task.value
        XCTAssertTrue(failed)
        XCTAssertLessThan(ContinuousClock.now - started, .seconds(10))
    }
}
