import XCTest
@testable import Mokun

final class AgentWorkspaceKeepAliveTests: XCTestCase {
    func testThePlanIsTheRuntimesAndTheNoteNamesWhatDoesNotFit() throws {
        let plan = try JSONDecoder().decode(AgentWorkspacePlan.self, from: Data(#"""
        {"keep":["/w/new"],"dropped":["/w/mid",{"path":"/w/old"},{"nope":1}]}
        """#.utf8))
        XCTAssertEqual(plan.keep, ["/w/new"])
        XCTAssertEqual(plan.dropped, ["/w/mid", "/w/old"])
        XCTAssertEqual(plan.total, 3)
        XCTAssertEqual(plan.note, "3 code projects with schedules; only 1 can run in the background.")
    }

    func testNothingDroppedMeansNoNote() throws {
        let plan = try JSONDecoder().decode(AgentWorkspacePlan.self, from: Data(#"{"keep":["/w/a"],"dropped":[]}"#.utf8))
        XCTAssertNil(plan.note)
        XCTAssertEqual(try JSONDecoder().decode(AgentWorkspacePlan.self, from: Data("{}".utf8)), .empty)
    }
}
