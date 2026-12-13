import XCTest
@testable import Mokun

final class HighlightLimitTests: XCTestCase {
    /// 150,000 CJK characters are 150,000 UTF-16 units but 450,000 bytes.
    func testTheLimitCountsBytesNotUTF16Units() {
        let cjk = String(repeating: "漢", count: 150_000)
        XCTAssertEqual((cjk as NSString).length, 150_000)
        XCTAssertFalse(WorkspaceCodeEditor.withinHighlightLimit(cjk))
        XCTAssertTrue(WorkspaceCodeEditor.withinHighlightLimit(String(repeating: "a", count: 400_000)))
        XCTAssertFalse(WorkspaceCodeEditor.withinHighlightLimit(String(repeating: "a", count: 400_001)))
    }
}
