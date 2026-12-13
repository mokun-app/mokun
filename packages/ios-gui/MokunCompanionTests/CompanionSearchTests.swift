import XCTest
@testable import MokunCompanion

/// The drawer search's request and the lenient read of `searchEverything` replies.
final class CompanionSearchTests: XCTestCase {
    func testScopesRequestTheGroupsTheyShow() {
        let all = CompanionAPI.searchParams(query: "plan", scope: .all)
        XCTAssertEqual(all["scope"] as? String, "all")
        XCTAssertEqual(all["kinds"] as? [String], ["chat", "project", "artifact"])
        let archived = CompanionAPI.searchParams(query: "", scope: .archived)
        XCTAssertEqual(archived["scope"] as? String, "archived")
        XCTAssertEqual(archived["kinds"] as? [String], ["chat"])
        XCTAssertEqual(archived["query"] as? String, "")
    }

    func testReplyDecodesGroupsAndOpensFilesThroughTheirChat() throws {
        let reply = Data(#"""
        {"result":{"query":"plan",
          "chats":[{"kind":"chat","id":"s1","title":"Trip plan","subtitle":"…","score":0.9,"modifiedAt":1000,
                    "projectName":"Travel","archived":true,"archivedAt":5}],
          "projects":[{"kind":"project","id":"p1","title":"Travel","subtitle":"","score":0.5,"modifiedAt":900,"chatCount":3}],
          "artifacts":[{"kind":"artifact","id":"plan.md","title":"plan.md","subtitle":"Trip plan","score":0.4,
                        "modifiedAt":800,"path":"plan.md","sessionId":"s1"},
                       {"kind":"artifact","id":"loose.md","title":"loose.md","subtitle":"","score":0.1,"modifiedAt":700}]}}
        """#.utf8)
        let result = try XCTUnwrap(CompanionSearchResult.decode(reply: reply))
        XCTAssertEqual(result.chats.map(\.id), ["s1"])
        XCTAssertTrue(result.chats[0].archived)
        XCTAssertEqual(result.chats[0].chatId, "s1")
        XCTAssertEqual(result.projects[0].chatCount, 3)
        XCTAssertEqual(result.artifacts.map(\.chatId), ["s1", nil])
        XCTAssertFalse(result.isEmpty)
    }

    func testAReshapedFieldDoesNotDropTheResult() throws {
        let reply = Data(#"{"result":{"chats":[{"kind":"chat","id":"s1","title":7,"modifiedAt":"x"}],"projects":"no"}}"#.utf8)
        let result = try XCTUnwrap(CompanionSearchResult.decode(reply: reply))
        XCTAssertEqual(result.chats.map(\.id), ["s1"])
        XCTAssertEqual(result.chats[0].title, "")
        XCTAssertTrue(result.projects.isEmpty)
        XCTAssertNil(CompanionSearchResult.decode(reply: Data("{}".utf8)))
    }

    func testHighlightMarksEveryFoldedMatch() {
        XCTAssertEqual(
            CompanionSearchHighlight.matches("Kosten für Hausmeister und hausmeister-Dienst", query: "Hausmeister"),
            ["Hausmeister", "hausmeister"])
        XCTAssertEqual(CompanionSearchHighlight.matches("Café open", query: "cafe"), ["Café"])
        XCTAssertTrue(CompanionSearchHighlight.matches("nothing here", query: "  ").isEmpty)
    }
}
