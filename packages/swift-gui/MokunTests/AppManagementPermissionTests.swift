import XCTest
@testable import Mokun

final class AppManagementPermissionTests: XCTestCase {
    func testToolCallRecordDecodesTheRuntimesBrowserLaunchFlag() throws {
        let launched = Data(
            """
            {"id":"c1","toolName":"browser_navigate","arguments":"{}","status":"running","createdAt":1,"launchedBrowser":true}
            """.utf8
        )
        let plain = Data(
            """
            {"id":"c2","toolName":"web_fetch","arguments":"{}","status":"finished","createdAt":2}
            """.utf8
        )
        XCTAssertEqual(try JSONDecoder().decode(ToolCallRecord.self, from: launched).launchedBrowser, true)
        XCTAssertNil(try JSONDecoder().decode(ToolCallRecord.self, from: plain).launchedBrowser)
    }
}
