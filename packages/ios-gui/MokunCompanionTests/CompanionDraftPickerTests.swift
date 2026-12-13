import XCTest
@testable import MokunCompanion

/// The recents mix chat and code chats, one picker retargets a draft between chat and code, and an open
/// code chat is headed by its repo.
final class CompanionDraftPickerTests: XCTestCase {
    private func session(_ id: String, kind: String, project: String?, name: String? = nil) -> SessionSummary {
        SessionSummary(
            id: id, title: id, projectName: name, messageCount: 1, updatedAt: 1_700_000_000_000, projectId: project,
            workspaceRoot: nil, kind: kind, projectIcon: nil, projectColor: nil, projectPinned: nil)
    }

    private func repo(_ id: String, live: Bool = false) -> CodeProject { CodeProject(projectId: id, name: "repo-\(id)", live: live) }

    // MARK: - Recents

    func testTheRecentsHoldEveryChatAndTheRepoPageOnlyItsCodeChats() {
        let all = [
            session("a", kind: "chat", project: nil), session("p", kind: "chat", project: "trip"),
            session("c1", kind: "code", project: "r1"),
        ]
        let recents = ChatsListLayout.make(sessions: all, scope: .recents)
        XCTAssertEqual(Set(recents.rows.map(\.id)), ["a", "p", "c1"])
        let page = ChatsListLayout.make(sessions: all.filter(\.isCode), scope: .project("r1"))
        XCTAssertEqual(page.rows.map(\.id), ["c1"])
    }

    // MARK: - Retargeting

    func testARepoTurnsTheDraftIntoACodeDraftAndAProjectTurnsItBack() {
        let project = DraftProject(ChatProjectGroup(id: "p", name: "Trip", sessions: [], workspaceRoot: "/p", icon: nil, color: nil))
        let chat = DraftChat(project: project, incognito: true)
        let code = ChatDraftPolicy.retarget(chat, to: .code(repo("r1")))
        XCTAssertEqual(code.id, chat.id)
        XCTAssertEqual(code.codeProject?.projectId, "r1")
        XCTAssertNil(code.project)
        XCTAssertFalse(code.incognito)
        let back = ChatDraftPolicy.retarget(code, to: .chat(project))
        XCTAssertNil(back.codeProject)
        XCTAssertEqual(back.project, project)
        XCTAssertEqual(ChatDraftPolicy.retarget(code, to: .chat(nil)).project, nil)
    }

    func testTheViewIdChangesWithTheRuntimeSoTheComposerIsCarriedOver() {
        let chat = DraftChat()
        let code = ChatDraftPolicy.retarget(chat, to: .code(repo("r1")))
        let other = ChatDraftPolicy.retarget(code, to: .code(repo("r2")))
        XCTAssertEqual(Set([ChatTarget.draft(chat).viewId, ChatTarget.draft(code).viewId, ChatTarget.draft(other).viewId]).count, 3)
        var attachment = DraftAttachment(filename: "a.png", data: Data([1]))
        attachment.uploadedId = "u"
        let carried = DraftCarry(text: "hi", attachments: [attachment]).forNewSurface
        XCTAssertEqual(carried.text, "hi")
        XCTAssertNil(carried.attachments.first?.uploadedId)
    }

    func testThePickerTitleNamesTheRepoThenTheProject() {
        XCTAssertEqual(ChatDraftPolicy.pickerTitle(DraftChat(), generic: "Chats"), "Chats")
        XCTAssertEqual(ChatDraftPolicy.pickerTitle(DraftChat(codeProject: repo("r1")), generic: "Chats"), "repo-r1")
    }

    // MARK: - Picker layout

    func testTheCodeSectionNeedsTheSwitchAndFoldsPastEightRepos() {
        let repos = (1...11).map { repo("r\($0)") }
        let on = DraftPickerLayout.make(projects: [], code: CodeProjectsReply(enabled: true, projects: repos))
        XCTAssertEqual(on.repos.map(\.projectId), (1...8).map { "r\($0)" })
        XCTAssertEqual(on.moreRepos.map(\.projectId), ["r9", "r10", "r11"])
        let off = DraftPickerLayout.make(projects: [], code: CodeProjectsReply(enabled: false, projects: repos))
        XCTAssertTrue(off.repos.isEmpty && off.moreRepos.isEmpty)
    }

    // MARK: - Header

    func testAnOpenCodeChatIsHeadedByItsRepoNotTheGenericProject() {
        let open = session("c1", kind: "code", project: nil, name: nil).onRepo(repo("r1"))
        XCTAssertEqual(open.projectName, "repo-r1")
        XCTAssertEqual(open.projectId, "r1")
    }
}
