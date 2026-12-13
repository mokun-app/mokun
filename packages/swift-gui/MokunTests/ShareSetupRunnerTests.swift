import XCTest
@testable import Mokun

@MainActor
final class ShareSetupRunnerTests: XCTestCase {
    func testTheSetupRunnerKeepsWorkingUntilTheLastQueuedCallEnded() async {
        let runner = SetupRunner()
        var working: [Bool] = []
        var order: [Int] = []
        for index in 1...2 {
            runner.run({
                try? await Task.sleep(for: .milliseconds(20))
                order.append(index)
            }, working: { working.append($0) }, failure: { _ in })
        }
        await waitUntil("order == [1, 2] && working.last == false") { order == [1, 2] && working.last == false }
        XCTAssertEqual(order, [1, 2])
        XCTAssertEqual(working.filter { !$0 }.count, 1, "working ends once, after the last call")
    }
}
