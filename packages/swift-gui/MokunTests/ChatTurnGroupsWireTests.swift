import XCTest
import MokunGUIKit
@testable import Mokun

/// The runtime forms a turn's groups (`build-turn-groups.ts`); the Mac decodes them and lays the
/// rail out by them. This file keeps its historical name; the collapse classifier it once tested
/// is gone from the client.
final class ChatTurnGroupsWireTests: XCTestCase {
    private let wire = """
    {"turnId":"t1","startedAt":5,"steps":[],
     "groups":[{"id":"group_s1","stepIds":["s1","s2"],"collapses":true,
                "headline":{"key":"text","args":{"text":"Reads the config"}},"headlineText":"Reads the config",
                "chips":[{"phrase":{"key":"explore.read","args":{"count":2}},"text":"Explored 2 files"},
                         {"phrase":{"key":"collapse.failed_count","args":{"count":1}},"text":"1 failed","failed":true}]}]}
    """

    func testLiveTurnPresentationDecodesTheRuntimeGroups() throws {
        let presentation = try JSONDecoder().decode(LiveTurnPresentation.self, from: Data(wire.utf8))
        let group = try XCTUnwrap(presentation.groups?.first)
        XCTAssertEqual(group.id, "group_s1")
        XCTAssertEqual(group.stepIds, ["s1", "s2"])
        XCTAssertTrue(group.collapses)
        let header = group.header(runningThoughtLabel: nil, expanded: false, hasFoldedRows: false)
        XCTAssertEqual(header.title.map(\.text), ["Reads the config", "1 failed"])
        XCTAssertEqual(header.title.map(\.isFailed), [false, true])
    }

    func testAStoredTurnWithoutGroupsStillDecodes() throws {
        let presentation = try JSONDecoder().decode(
            LiveTurnPresentation.self, from: Data(#"{"turnId":"t1","startedAt":5,"steps":[]}"#.utf8)
        )
        XCTAssertNil(presentation.groups)
    }

    func testGroupsSurviveAnEncodeDecodeRoundTrip() throws {
        let presentation = try JSONDecoder().decode(LiveTurnPresentation.self, from: Data(wire.utf8))
        let again = try JSONDecoder().decode(LiveTurnPresentation.self, from: JSONEncoder().encode(presentation))
        XCTAssertEqual(again.groups, presentation.groups)
    }
}
