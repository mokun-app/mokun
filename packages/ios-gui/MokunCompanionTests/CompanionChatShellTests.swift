import CoreGraphics
import XCTest
@testable import MokunCompanion

/// The shell around the chat: Design projects stay off the phone, a draft starts where it was told to, the
/// open chat falls back when it leaves the list, and the drawer's gestures.
final class CompanionChatShellTests: XCTestCase {
    private func rows(_ json: String) throws -> [SessionSummary] {
        try JSONDecoder().decode([SessionSummary].self, from: Data(json.utf8))
    }

    private func group(_ id: String, design: Bool = false) throws -> ChatProjectGroup {
        let sessions = try rows(#"[{"id":"\#(id)-chat","projectId":"\#(id)","projectName":"\#(id) name"\#(design ? #","projectDesign":true"# : "")}]"#)
        return ChatProjectGroup(id: id, name: "\(id) name", sessions: sessions, workspaceRoot: "/p/\(id)", icon: "rocket-launch", color: "teal")
    }

    // MARK: - Design projects

    func testTheDesignFlagDecodesAndMarksTheChat() throws {
        let sessions = try rows(#"[{"id":"a","projectDesign":true},{"id":"b"},{"id":"c","projectDesign":false}]"#)
        XCTAssertEqual(sessions.filter(\.isDesignProject).map(\.id), ["a"])
    }

    func testSearchDropsEveryHitOfADesignProject() throws {
        let reply = Data(#"""
        {"result":{"query":"x",
          "chats":[{"kind":"chat","id":"s1","title":"A","design":true},{"kind":"chat","id":"s2","title":"B"}],
          "projects":[{"kind":"project","id":"d1","title":"Landing","design":true},{"kind":"project","id":"p1","title":"Trip"}],
          "artifacts":[{"kind":"artifact","id":"f1","title":"f","design":true},{"kind":"artifact","id":"f2","title":"g"}]}}
        """#.utf8)
        let result = try XCTUnwrap(CompanionSearchResult.decode(reply: reply)).withoutDesign
        XCTAssertEqual(result.chats.map(\.id), ["s2"])
        XCTAssertEqual(result.projects.map(\.id), ["p1"])
        XCTAssertEqual(result.artifacts.map(\.id), ["f2"])
    }

    // MARK: - Draft chat

    @MainActor
    func testAChatMadeToTalkInStartsTalkOnceAndOnlyThere() throws {
        let made = try XCTUnwrap(rows(#"[{"id":"made"}]"#).first)
        let shell = ChatShellModel()
        shell.showToTalk(made)
        XCTAssertEqual(shell.target.viewId, ChatTarget.chat(made).viewId)
        XCTAssertTrue(shell.takeTalk(in: "made"))
        XCTAssertFalse(shell.takeTalk(in: "made"))
        shell.showToTalk(made)
        XCTAssertFalse(shell.takeTalk(in: "other"))
    }

    func testTheProjectPickerOffersLiveChatProjectsOnly() throws {
        let archived = ChatProjectGroup(
            id: "old", name: "Old", sessions: [], workspaceRoot: "/p/old", icon: nil, color: nil, archived: true)
        let choices = ChatDraftPolicy.projectChoices([archived, try group("trip"), try group("landing", design: true)])
        XCTAssertEqual(choices.map(\.id), ["trip"])
    }

    func testCreateRequestNamesTheProjectOrNoneAndIncognitoLivesInNoProject() throws {
        let trip = DraftProject(try group("trip"))
        XCTAssertNil(ChatDraftPolicy.createRequest(for: DraftChat()).chatProjectId)
        XCTAssertEqual(ChatDraftPolicy.createRequest(for: DraftChat(project: trip)).chatProjectId, "trip")
        let incognito = ChatDraftPolicy.createRequest(for: DraftChat(project: trip, incognito: true))
        XCTAssertNil(incognito.chatProjectId)
        XCTAssertTrue(incognito.incognito)
    }

    func testThePlaceholderCarriesTheDraftsProjectAndNoServerChat() throws {
        let draft = DraftChat(project: DraftProject(try group("trip")))
        let placeholder = ChatDraftPolicy.placeholder(for: draft, genericRoot: "/chat")
        XCTAssertEqual(placeholder.projectId, "trip")
        XCTAssertEqual(placeholder.workspaceRoot, "/p/trip")
        XCTAssertTrue(placeholder.id.hasPrefix("draft-"))
        XCTAssertEqual(ChatDraftPolicy.placeholder(for: DraftChat(), genericRoot: "/chat").workspaceRoot, "/chat")
        XCTAssertEqual(ChatTarget.draft(draft).viewId, placeholder.id, "the view keeps its composer while the project changes")
    }

    func testChangingTheDraftProjectKeepsTheViewIdentity() throws {
        var draft = DraftChat()
        let before = ChatTarget.draft(draft).viewId
        draft.project = DraftProject(try group("trip"))
        XCTAssertEqual(ChatTarget.draft(draft).viewId, before)
    }

    // MARK: - Shell moves

    func testTheOpenChatFallsBackWhenItIsDeletedOrArchived() throws {
        let old = try rows(#"[{"id":"a"},{"id":"b"}]"#)
        XCTAssertTrue(ChatShellPolicy.chatLeftList(id: "a", old: old, new: try rows(#"[{"id":"b"}]"#)))
        XCTAssertTrue(ChatShellPolicy.chatLeftList(id: "a", old: old, new: try rows(#"[{"id":"a","archivedAt":5},{"id":"b"}]"#)))
        XCTAssertFalse(ChatShellPolicy.chatLeftList(id: "a", old: old, new: old))
        XCTAssertFalse(ChatShellPolicy.chatLeftList(id: "fresh", old: old, new: old), "a chat never listed has not left")
    }

    func testOnlyAnIncognitoChatAsksBeforeYouLeaveIt() throws {
        let chat = ChatTarget.chat(try XCTUnwrap(rows(#"[{"id":"a"}]"#).first))
        let draft = ChatTarget.draft(DraftChat())
        XCTAssertTrue(ChatShellPolicy.asksBeforeLeaving(current: chat, next: draft, currentIsIncognito: true))
        XCTAssertFalse(ChatShellPolicy.asksBeforeLeaving(current: chat, next: draft, currentIsIncognito: false))
        XCTAssertFalse(ChatShellPolicy.asksBeforeLeaving(current: chat, next: chat, currentIsIncognito: true))
    }

    func testStayingIsToldApartFromLeaving() throws {
        let chat = ChatTarget.chat(try XCTUnwrap(rows(#"[{"id":"a"}]"#).first))
        let next = ChatTarget.draft(DraftChat())
        XCTAssertTrue(ChatShellPolicy.declinedLeaving(pending: next, new: nil, current: chat))
        XCTAssertFalse(ChatShellPolicy.declinedLeaving(pending: next, new: nil, current: next))
        XCTAssertFalse(ChatShellPolicy.declinedLeaving(pending: nil, new: next, current: chat))
    }

    func testDiscardingAShareRemovesItsBatchFolder() throws {
        let inbox = FileManager.default.temporaryDirectory.appendingPathComponent("share-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: inbox) }
        var share = PendingShare(text: "see attached", inbox: nil)
        let batch = inbox.appendingPathComponent("batch")
        try FileManager.default.createDirectory(at: batch, withIntermediateDirectories: true)
        try Data("x".utf8).write(to: batch.appendingPathComponent("note.txt"))
        share.batchFolder = batch
        share.discard()
        XCTAssertFalse(FileManager.default.fileExists(atPath: batch.path))
    }

    // MARK: - Drawer gestures

    func testTheDrawerCoversMostOfTheScreen() {
        XCTAssertEqual(DrawerGesture.width(container: 400), 336, accuracy: 0.001)
    }

    func testARightwardHorizontalDragFromTheLeftOpens() {
        XCTAssertTrue(DrawerGesture.opens(startX: 10, translation: CGSize(width: 60, height: 8), container: 400))
        XCTAssertFalse(DrawerGesture.opens(startX: 10, translation: CGSize(width: 60, height: 50), container: 400), "mostly vertical")
        XCTAssertFalse(DrawerGesture.opens(startX: 10, translation: CGSize(width: -60, height: 0), container: 400), "leftward")
        XCTAssertFalse(DrawerGesture.opens(startX: 300, translation: CGSize(width: 60, height: 0), container: 400), "starts too far right")
        XCTAssertFalse(DrawerGesture.opens(startX: 10, translation: CGSize(width: 6, height: 0), container: 400), "too short")
    }

    func testSidewaysContentKeepsARightwardDragUntilItsStart() {
        XCTAssertTrue(DrawerGesture.contentKeepsRightwardDrag(
            offsetX: 120, leadingInset: 0, contentWidth: 900, viewportWidth: 360), "a table scrolled to its middle")
        XCTAssertFalse(DrawerGesture.contentKeepsRightwardDrag(
            offsetX: 0, leadingInset: 0, contentWidth: 900, viewportWidth: 360), "at its start the drawer opens")
        XCTAssertFalse(DrawerGesture.contentKeepsRightwardDrag(
            offsetX: -16, leadingInset: 16, contentWidth: 900, viewportWidth: 328), "start behind a leading inset")
        XCTAssertFalse(DrawerGesture.contentKeepsRightwardDrag(
            offsetX: 40, leadingInset: 0, contentWidth: 300, viewportWidth: 360), "content that fits never scrolls")
    }

    func testALeftwardHorizontalDragAnywhereCloses() {
        XCTAssertTrue(DrawerGesture.closes(translation: CGSize(width: -60, height: 5)))
        XCTAssertFalse(DrawerGesture.closes(translation: CGSize(width: -60, height: 60)), "mostly vertical scrolls the list")
        XCTAssertFalse(DrawerGesture.closes(translation: CGSize(width: 60, height: 5)))
    }

    func testADragHasOneOwnerDecidedAtItsStart() {
        XCTAssertEqual(DrawerGesture.owner(
            open: false, startX: 10, translation: CGSize(width: 8, height: 2), container: 400), .undecided)
        XCTAssertEqual(DrawerGesture.owner(
            open: false, startX: 10, translation: CGSize(width: 14, height: 3), container: 400), .drawer)
        XCTAssertEqual(DrawerGesture.owner(
            open: false, startX: 10, translation: CGSize(width: 5, height: 14), container: 400), .content,
            "a scroll that starts vertical stays the content's")
        XCTAssertEqual(DrawerGesture.owner(
            open: false, startX: 300, translation: CGSize(width: 20, height: 0), container: 400), .content)
        XCTAssertEqual(DrawerGesture.owner(
            open: true, startX: 200, translation: CGSize(width: -20, height: 4), container: 400), .drawer)
        XCTAssertEqual(DrawerGesture.owner(
            open: true, startX: 200, translation: CGSize(width: -4, height: 20), container: 400), .content,
            "the open drawer's list scrolls")
    }

    func testTheDrawerDriftsInUnderTheCardAsItOpens() {
        XCTAssertEqual(DrawerGesture.drawerOffset(progress: 1, width: 336), 0)
        XCTAssertEqual(DrawerGesture.drawerOffset(progress: 0, width: 336), -84, accuracy: 0.001)
    }

    func testProgressFollowsTheFingerAndClamps() {
        XCTAssertEqual(DrawerGesture.progress(open: false, drag: 168, width: 336), 0.5, accuracy: 0.001)
        XCTAssertEqual(DrawerGesture.progress(open: true, drag: -84, width: 336), 0.75, accuracy: 0.001)
        XCTAssertEqual(DrawerGesture.progress(open: false, drag: 900, width: 336), 1)
        XCTAssertEqual(DrawerGesture.progress(open: true, drag: -900, width: 336), 0)
        XCTAssertEqual(DrawerGesture.progress(open: false, drag: 10, width: 0), 0)
    }

    func testTheDrawerSettlesByWhereTheDragWouldEnd() {
        XCTAssertTrue(DrawerGesture.settlesOpen(open: false, predictedTravel: 200, width: 336))
        XCTAssertFalse(DrawerGesture.settlesOpen(open: false, predictedTravel: 100, width: 336))
        XCTAssertFalse(DrawerGesture.settlesOpen(open: true, predictedTravel: -200, width: 336))
        XCTAssertTrue(DrawerGesture.settlesOpen(open: true, predictedTravel: -100, width: 336))
    }
}
