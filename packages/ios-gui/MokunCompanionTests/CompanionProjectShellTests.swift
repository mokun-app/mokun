import XCTest
@testable import MokunCompanion

/// The project shell on the phone: what the drawer lists, which project actions the tier admits, how a kept
/// file and its origin read, and the working dot.
final class CompanionProjectShellTests: XCTestCase {
    private func project(
        _ id: String, pinned: Bool = false, archived: Bool = false, root: String? = "/p/x"
    ) -> ChatProjectGroup {
        ChatProjectGroup(
            id: id, name: id, sessions: [], workspaceRoot: root, icon: nil, color: nil, pinned: pinned, archived: archived)
    }

    // MARK: - Tier-gated actions

    func testAnActiveProjectOffersEditPinArchiveAndDelete() {
        XCTAssertEqual(
            ProjectActionPolicy.actions(for: project("a"), on: .chat), [.edit, .pin, .archive, .delete])
        XCTAssertEqual(
            ProjectActionPolicy.actions(for: project("a", pinned: true), on: .chat), [.edit, .unpin, .archive, .delete])
    }

    func testAnArchivedProjectOffersRestoreAndDeleteOnly() {
        XCTAssertEqual(ProjectActionPolicy.actions(for: project("a", archived: true), on: .chat), [.restore, .delete])
    }

    func testDeleteNeedsTheFolderTheRuntimeNamesTheProjectBy() {
        XCTAssertEqual(ProjectActionPolicy.actions(for: project("a", root: nil), on: .chat), [.edit, .pin, .archive])
    }

    func testACodeRuntimeOffersNoProjectAction() {
        XCTAssertTrue(ProjectActionPolicy.actions(for: project("a"), on: .code(projectId: "r1")).isEmpty)
    }

    func testTheTierRefusesKeepAndMovingAChat() {
        XCTAssertTrue(CompanionTier.allows("updateChatProject", on: .chat))
        XCTAssertFalse(CompanionTier.allows("updateChatProject", on: .code(projectId: "r1")))
        XCTAssertFalse(CompanionTier.allows("promoteChatArtifact", on: .chat))
        XCTAssertFalse(CompanionTier.allows("moveSessionToProject", on: .chat))
    }

    // MARK: - New chat

    func testANewChatStartsInNoProjectUnlessItIsStartedFromAProjectsPage() {
        XCTAssertNil(ChatDraftPolicy.createRequest(for: DraftChat()).chatProjectId)
        let inProject = DraftChat(project: DraftProject(project("trip")))
        XCTAssertEqual(ChatDraftPolicy.createRequest(for: inProject).chatProjectId, "trip")
    }

    // MARK: - Refusals

    func testARefusedActionShowsTheRuntimesOwnText() {
        let body = Data(#"{"error":{"code":500,"message":"A design project cannot be archived"}}"#.utf8)
        XCTAssertEqual(ActionRefusal.message(status: 500, data: body), "A design project cannot be archived")
        XCTAssertNil(ActionRefusal.message(status: 200, data: Data("{}".utf8)))
        XCTAssertEqual(ActionRefusal.message(status: nil, data: nil), String(localized: "The \(HostKind.current.name) did not answer."))
        XCTAssertEqual(
            ActionRefusal.message(status: 500, data: Data("{}".utf8)),
            String(localized: "The \(HostKind.current.name) refused this."))
    }

    // MARK: - Files of a chat

    private func listing(_ entries: String) throws -> [ArtifactEntry] {
        try JSONDecoder().decode(ArtifactListResult.self, from: Data(#"{"artifacts":[\#(entries)]}"#.utf8)).artifacts
    }

    func testAKeptFileIsMarkedKeptAndInContextWhereTheListingSaysSo() throws {
        let rows = try listing(#"""
        {"path":"library/plan/plan.md","size":10,"modifiedAt":1,"promoted":true,"inContext":true,
         "keptFrom":"artifacts/plan.md","sourceSessionId":"s1","absolutePath":"/p/library/plan/plan.md",
         "origin":{"kind":"chat","sessionId":"s1"}},
        {"path":"artifacts/draft.md","size":4,"modifiedAt":2}
        """#)
        let kept = ChatFileRowFacts.make(rows[0], listedFor: "s1") { _ in "never asked" }
        XCTAssertTrue(kept.isKept)
        XCTAssertTrue(kept.isInContext)
        XCTAssertNil(kept.originText, "the chat the list belongs to words nothing")
        let own = ChatFileRowFacts.make(rows[1], listedFor: "s1") { _ in nil }
        XCTAssertFalse(own.isKept)
        XCTAssertFalse(own.isInContext)
    }

    func testAChatListsOnlyItsOwnFilesNotTheWholeLibrary() throws {
        let rows = try listing(#"""
        {"path":"artifacts/draft.md"},
        {"path":"library/plan/plan.md","origin":{"kind":"chat","sessionId":"s1"}},
        {"path":"library/trip/trip.md","origin":{"kind":"chat","sessionId":"other"}},
        {"path":"library/deck/deck.html","origin":{"kind":"design","designName":"Landing"}},
        {"path":"library/notes/notes.docx","inContext":true}
        """#)
        XCTAssertEqual(rows.filter { $0.belongs(to: "s1") }.map(\.path), ["artifacts/draft.md", "library/plan/plan.md"])
    }

    func testOriginsAreWordedLikeTheMac() throws {
        let rows = try listing(#"""
        {"path":"library/a/a.html","origin":{"kind":"design","designProjectId":"d1","designName":"Landing"}},
        {"path":"library/b/b.md","origin":{"kind":"automation","name":"Weekly digest"}},
        {"path":"library/c/c.md","origin":{"kind":"user"}},
        {"path":"library/d/d.md","origin":{"kind":"chat","sessionId":"other"}},
        {"path":"library/e/e.md","origin":{"kind":"someday"}},
        {"path":"library/f/f.md"}
        """#)
        let texts = rows.map { ChatFileRowFacts.make($0, listedFor: "s1") { $0 == "other" ? "Trip notes" : nil }.originText }
        XCTAssertEqual(texts[0], String(localized: "From design “Landing”"))
        XCTAssertEqual(texts[1], String(localized: "From automation “Weekly digest”"))
        XCTAssertEqual(texts[2], String(localized: "Added by you"))
        XCTAssertEqual(texts[3], "Trip notes")
        XCTAssertNil(texts[4])
        XCTAssertNil(texts[5])
        XCTAssertEqual(
            ChatFileRowFacts.originText(.chat(sessionId: "gone"), listedFor: "s1") { _ in nil },
            String(localized: "Untitled chat"))
    }

    func testOnlyAChatsOwnFolderNamesItsKind() {
        XCTAssertEqual(ChatFileRowFacts.kindText(of: "skill_output/x.md"), String(localized: "Skill output"))
        XCTAssertEqual(ChatFileRowFacts.kindText(of: "uploads/x.pdf"), String(localized: "Upload"))
        XCTAssertNil(ChatFileRowFacts.kindText(of: "library/x/x.md"))
        XCTAssertNil(ChatFileRowFacts.kindText(of: "artifacts/x.md"))
    }

    // MARK: - Working dot

    func testTheWorkingDotBreathesSlowlyAndStandsStillUnderReduceMotion() {
        XCTAssertTrue(CompanionWorkingDot.animates(reduceMotion: false))
        XCTAssertFalse(CompanionWorkingDot.animates(reduceMotion: true))
        XCTAssertEqual(CompanionWorkingDot.breathCycle, 4)
        XCTAssertGreaterThan(CompanionWorkingDot.opacity(fuller: true), CompanionWorkingDot.opacity(fuller: false))
        XCTAssertLessThan(CompanionWorkingDot.scale(fuller: false), CompanionWorkingDot.scale(fuller: true))
    }

    func testWorkingDotsStartOnTheSharedBoundary() {
        for offset in [0.0, 0.3, 1.9, 3.99] {
            let date = Date(timeIntervalSinceReferenceDate: 1_000 * CompanionWorkingDot.breathCycle + offset)
            let delay = CompanionWorkingDot.lockDelay(at: date)
            XCTAssertEqual(delay, offset == 0 ? 0 : CompanionWorkingDot.breathCycle - offset, accuracy: 0.001)
            let quick = CompanionWorkingDot.railBreathCycle
            let railDate = Date(timeIntervalSinceReferenceDate: 1_000 * quick + offset / 4)
            XCTAssertEqual(
                CompanionWorkingDot.lockDelay(at: railDate, cycle: quick),
                offset == 0 ? 0 : quick - offset / 4, accuracy: 0.001)
        }
    }
}
