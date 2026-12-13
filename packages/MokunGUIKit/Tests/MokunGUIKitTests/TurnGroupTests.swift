import XCTest
@testable import MokunGUIKit

final class TurnGroupTests: XCTestCase {
    private func decode(_ json: String) throws -> TurnGroup {
        try JSONDecoder().decode(TurnGroup.self, from: Data(json.utf8))
    }

    func testDecodesTheRuntimeWireShape() throws {
        let group = try decode("""
        {"id":"group_s1","stepIds":["s1","s2"],"collapses":true,
         "headline":{"key":"text","args":{"text":"Reads the config"}},
         "headlineText":"Reads the config",
         "chips":[{"phrase":{"key":"explore.read","args":{"count":2}},"text":"Explored 2 files"},
                  {"phrase":{"key":"collapse.failed_count","args":{"count":1}},"text":"1 failed","failed":true}]}
        """)
        XCTAssertEqual(group.id, "group_s1")
        XCTAssertEqual(group.stepIds, ["s1", "s2"])
        XCTAssertTrue(group.collapses)
        XCTAssertEqual(group.headlineText, "Reads the config")
        XCTAssertEqual(group.chips.map(\.text), ["Explored 2 files", "1 failed"])
        XCTAssertEqual(group.chips.map(\.isFailed), [false, true])
    }

    func testOptionalFieldsMayBeAbsent() throws {
        let group = try decode(#"{"id":"group_a","stepIds":["a"],"collapses":false,"chips":[]}"#)
        XCTAssertNil(group.headlineText)
        XCTAssertTrue(group.chips.isEmpty)
    }

    // MARK: layout

    private struct Step { let id: String; let answer: Bool }

    private func layout(_ steps: [Step], _ groups: [TurnGroup]) -> [TurnRailSegment<Step>] {
        TurnRailLayout.segments(steps: steps, groups: groups, id: \.id, isAnswer: \.answer)
    }

    func testSegmentsFollowTheRuntimeGroupsAndKeepAnswersBetween() {
        let steps = [Step(id: "a", answer: false), Step(id: "b", answer: false), Step(id: "m", answer: true),
                     Step(id: "c", answer: false)]
        let groups = [
            TurnGroup(id: "group_a", stepIds: ["a", "b"], collapses: true),
            TurnGroup(id: "group_c", stepIds: ["c"], collapses: false)
        ]
        let segments = layout(steps, groups)
        XCTAssertEqual(segments.map(\.id), ["group_a", "m", "group_c"])
        guard case .group(let first) = segments[0] else { return XCTFail("group expected") }
        XCTAssertEqual(first.steps.map(\.id), ["a", "b"])
        XCTAssertTrue(first.collapses)
        guard case .group(let last) = segments[2] else { return XCTFail("group expected") }
        XCTAssertFalse(last.collapses)
    }

    func testAGroupSitsWhereItsFirstStepDoesAndNeverRepeats() {
        let steps = [Step(id: "a", answer: false), Step(id: "b", answer: false), Step(id: "c", answer: false)]
        let segments = layout(steps, [TurnGroup(id: "group_a", stepIds: ["a", "b", "c"], collapses: true)])
        XCTAssertEqual(segments.map(\.id), ["group_a"])
    }

    func testStepsNoGroupNamesStayPlainRowsInOneGroup() {
        let steps = [Step(id: "x", answer: false), Step(id: "y", answer: false), Step(id: "m", answer: true)]
        let segments = layout(steps, [])
        XCTAssertEqual(segments.map(\.id), ["group_x", "m"])
        guard case .group(let plain) = segments[0] else { return XCTFail("group expected") }
        XCTAssertEqual(plain.steps.map(\.id), ["x", "y"])
        XCTAssertFalse(plain.collapses)
        XCTAssertNil(plain.group)
    }
}
