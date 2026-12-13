import MokunGUIKit
import XCTest
@testable import MokunCompanion

/// The phone's Library: the projected listing decodes, the Mac's filters apply, and every file names the chat
/// its preview is read through.
final class CompanionLibraryTests: XCTestCase {
    private let reply = Data(#"""
    {"result":{"success":true,"scope":"all","truncated":false,
     "projects":[{"id":"p1","name":"Atlas"},{"id":"p2","name":"Garden"}],
     "entries":[
       {"path":"artifacts/plan.html","area":"session","size":10,"modifiedAt":3000,"projectId":"p1","sessionId":"s1","sessionTitle":"Trip plan"},
       {"path":"library/budget/budget.xlsx","area":"library","size":20,"modifiedAt":2000,"projectId":"p1","inContext":true,"origin":{"kind":"user"}},
       {"path":"library/beds/beds.pdf","area":"library","size":30,"modifiedAt":1000,"projectId":"p2","sessionId":"gone"},
       {"path":"documents/old.docx","area":"document","size":40,"modifiedAt":500,"projectId":"p2"},
       {"area":"session"}
     ]}}
    """#.utf8)

    private func session(_ id: String, project: String?, kind: String = "chat") -> SessionSummary {
        SessionSummary(
            id: id, title: id, projectName: nil, messageCount: 1, updatedAt: 1, projectId: project,
            workspaceRoot: nil, kind: kind, projectIcon: nil, projectColor: nil, projectPinned: nil)
    }

    func testTheListingDecodesAndSkipsARowItCannotRead() throws {
        let listing = try XCTUnwrap(CompanionLibrary.decode(reply: reply))
        XCTAssertEqual(listing.entries.map(\.name), ["plan.html", "budget.xlsx", "beds.pdf", "old.docx"])
        XCTAssertEqual(listing.projectName("p2"), "Garden")
        XCTAssertNil(CompanionLibrary.decode(reply: Data(#"{"error":"not allowed"}"#.utf8)))
    }

    func testKindTypeProjectAndSearchFilterLikeTheMac() throws {
        let entries = try XCTUnwrap(CompanionLibrary.decode(reply: reply)).entries
        XCTAssertEqual(CompanionLibrary.counts(entries), LibraryFileCounts(all: 4, kept: 2, fromChats: 1, inContext: 1))
        func names(_ kind: ProjectFilesFilter = .all, _ category: LibraryCategory? = nil, _ project: String? = nil, _ query: String = "") -> [String] {
            CompanionLibrary.filter(entries, kind: kind, category: category, projectId: project, query: query) {
                ["p1": "Atlas", "p2": "Garden"][$0]
            }.map(\.name)
        }
        XCTAssertEqual(names(.kept), ["budget.xlsx", "beds.pdf"])
        XCTAssertEqual(names(.fromChats), ["plan.html"])
        XCTAssertEqual(names(.inContext), ["budget.xlsx"])
        XCTAssertEqual(names(.all, .documents), ["beds.pdf", "old.docx"])
        XCTAssertEqual(names(.all, nil, "p2"), ["beds.pdf", "old.docx"])
        XCTAssertEqual(names(.all, nil, nil, "trip"), ["plan.html"], "the chat title matches")
        XCTAssertEqual(names(.all, nil, nil, "garden"), ["beds.pdf", "old.docx"], "the project name matches")
    }

    func testProjectChipsNeedTwoProjectsOrASelection() throws {
        let listing = try XCTUnwrap(CompanionLibrary.decode(reply: reply))
        XCTAssertEqual(
            CompanionLibrary.projectChips(listing.entries, projects: listing.projects, selected: nil).map(\.count), [2, 2])
        let one = listing.entries.filter { $0.projectId == "p1" }
        XCTAssertTrue(CompanionLibrary.projectChips(one, projects: listing.projects, selected: nil).isEmpty)
        XCTAssertEqual(CompanionLibrary.projectChips(one, projects: listing.projects, selected: "p2").map(\.id), ["p1", "p2"])
    }

    func testEachFileIsReadThroughAChatOfItsProject() throws {
        let entries = try XCTUnwrap(CompanionLibrary.decode(reply: reply)).entries
        let sessions = [session("s1", project: "p1"), session("c1", project: "p2", kind: "code"), session("g1", project: "p2")]
        let via = entries.map { CompanionLibrary.readingSessionId(for: $0, sessions: sessions) }
        XCTAssertEqual(via[0], "s1", "a chat's file opens through that chat")
        XCTAssertEqual(via[1], "s1", "a saved file without a chat opens through any chat of its project")
        XCTAssertEqual(via[2], "g1", "a saved file whose chat is gone opens through another chat of its project, never a code chat")
        XCTAssertNil(via[3], "an older project document has no chat ref")
    }
}
