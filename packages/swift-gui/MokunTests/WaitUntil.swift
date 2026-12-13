import XCTest

/// Polls `condition` on the main actor until it holds, failing the test when
/// `timeout` passes. Use it instead of a fixed sleep or a bounded retry loop, so
/// a slow machine only makes the test slower and a missed state is reported at
/// the wait that missed it.
@MainActor
func waitUntil(
    _ what: String = "condition",
    timeout: Duration = .seconds(5),
    file: StaticString = #filePath,
    line: UInt = #line,
    _ condition: @MainActor () -> Bool
) async {
    let deadline = ContinuousClock.now + timeout
    while !condition() {
        guard ContinuousClock.now < deadline else {
            XCTFail("timed out waiting for \(what)", file: file, line: line)
            return
        }
        try? await Task.sleep(for: .milliseconds(10))
    }
}
