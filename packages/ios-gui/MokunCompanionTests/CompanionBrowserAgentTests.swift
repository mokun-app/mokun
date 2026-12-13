import XCTest
@testable import MokunCompanion

/// The agent intent the pane state carries and where it lands over the drawn page.
final class CompanionBrowserAgentTests: XCTestCase {
    private func state(_ extra: String) throws -> BrowserPaneState {
        let json = #"{"url":"https://example.test/","tabs":[{"id":"t1","active":true,"crashed":false}],"# + extra + "}"
        return try JSONDecoder().decode(BrowserPaneState.self, from: Data(json.utf8))
    }

    func testIntentAndDrivingDecode() throws {
        let decoded = try state(#"""
        "agentActing":true,"userDriving":true,"agentIntent":{"seq":4,"verb":"drag",
        "rect":{"x":10,"y":20,"width":30,"height":40},"to":{"x":100,"y":120,"width":0,"height":0},
        "step":{"index":2,"total":5},"ageMs":120,"tabId":"t1"}
        """#)
        let intent = try XCTUnwrap(decoded.agentIntent)
        XCTAssertTrue(decoded.userDriving)
        XCTAssertEqual(intent.seq, 4)
        XCTAssertEqual(intent.verb, .drag)
        XCTAssertEqual(intent.to?.x, 100)
        XCTAssertEqual(intent.step, .init(index: 2, total: 5))
    }

    func testReshapedIntentReadsAsAbsentAndUnknownVerbDegrades() throws {
        XCTAssertNil(try state(#""agentIntent":{"seq":"x"}"#).agentIntent)
        let unknown = try state(#""agentIntent":{"seq":1,"verb":"teleport","rect":{"x":0,"y":0,"width":0,"height":0}}"#)
        XCTAssertEqual(unknown.agentIntent?.verb, .hover)
        XCTAssertFalse(unknown.userDriving)
    }

    func testRegionMapsThroughTheDrawnImageRect() throws {
        let image = CGRect(x: 20, y: 0, width: 200, height: 400)
        let viewport = CGSize(width: 400, height: 800)
        let rect = try XCTUnwrap(BrowserAgentGeometry.surfaceRect(
            CGRect(x: 100, y: 200, width: 40, height: 20), imageRect: image, viewport: viewport))
        XCTAssertEqual(rect, CGRect(x: 70, y: 100, width: 20, height: 10))
        XCTAssertNil(BrowserAgentGeometry.surfaceRect(.zero, imageRect: .zero, viewport: viewport))
    }

    func testTipIsTheCentreKeptInsideThePage() throws {
        let image = CGRect(x: 0, y: 0, width: 200, height: 400)
        let viewport = CGSize(width: 400, height: 800)
        let centre = BrowserAgentGeometry.tip(of: CGRect(x: 100, y: 100, width: 100, height: 100), imageRect: image, viewport: viewport)
        XCTAssertEqual(centre, CGPoint(x: 75, y: 75))
        let outside = BrowserAgentGeometry.tip(of: CGRect(x: 900, y: 900, width: 0, height: 0), imageRect: image, viewport: viewport)
        XCTAssertEqual(outside, CGPoint(x: 200, y: 400))
    }

    func testOldOrForeignTabIntentIsNotShown() throws {
        let fresh = try XCTUnwrap(state(#""agentIntent":{"seq":1,"verb":"click","rect":{"x":0,"y":0,"width":1,"height":1},"ageMs":100,"tabId":"t1"}"#).agentIntent)
        XCTAssertTrue(BrowserAgentGeometry.isFresh(fresh, activeTabId: "t1"))
        XCTAssertFalse(BrowserAgentGeometry.isFresh(fresh, activeTabId: "t2"))
        let old = try XCTUnwrap(state(#""agentIntent":{"seq":1,"verb":"click","rect":{"x":0,"y":0,"width":1,"height":1},"ageMs":4000}"#).agentIntent)
        XCTAssertFalse(BrowserAgentGeometry.isFresh(old, activeTabId: "t1"))
    }
}
