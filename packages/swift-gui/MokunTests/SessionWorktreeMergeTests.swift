import XCTest
@testable import Mokun

/// "Merge into main…": what the answers mean, the message for uncommitted files, and what brings the dialog back.
@MainActor
final class SessionWorktreeMergeTests: XCTestCase {
    private final class Runtime: SessionWorktreeMerging {
        var info: SessionWorktreeInfo
        var draft: String? = "Warn about frost"
        var answers: [SessionWorktreeMergeOutcome] = []
        var messages: [String?] = []
        var whileDrafting: (() -> Void)?
        var whileMerging: (() async -> Void)?

        init(commits: Int = 2, files: Int = 3, uncommitted: [String] = []) {
            info = SessionWorktreeInfo(
                branch: "frost-warning", base: "main", commits: commits, files: files, uncommitted: uncommitted
            )
        }

        func loadSessionWorktree(sessionId: String) async throws -> SessionWorktreeInfo { info }

        func draftGitCommitMessage(paths: [String]) async -> String? {
            whileDrafting?()
            return draft
        }

        func mergeSessionWorktree(sessionId: String, message: String?) async throws -> SessionWorktreeMergeOutcome {
            messages.append(message)
            await whileMerging?()
            return answers.removeFirst()
        }
    }

    private func opened(_ git: Runtime) async -> SessionWorktreeMergeModel {
        let model = SessionWorktreeMergeModel()
        await model.load(sessionId: "chat-a", git: git)
        await model.begin(git: git)
        return model
    }

    func testReadsTheRefusalsTheDialogHasWordsFor() {
        XCTAssertEqual(
            SessionWorktreeMergeOutcome(wire: ["success": true, "base": "main", "worktreeRemoved": false]),
            .merged(base: "main", worktreeRemoved: false)
        )
        XCTAssertEqual(
            SessionWorktreeMergeOutcome(wire: ["success": false, "code": "conflict", "files": ["bed.ts"]]),
            .conflict(["bed.ts"])
        )
        XCTAssertEqual(
            SessionWorktreeMergeOutcome(wire: ["success": false, "code": "git_failed", "error": "locked"]),
            .refused("locked")
        )
    }

    func testAsksForAMessageOnlyWhenSomethingIsUncommitted() async {
        let clean = Runtime()
        clean.answers = [.merged(base: "main", worktreeRemoved: true)]
        let model = await opened(clean)
        XCTAssertTrue(model.isPresented)
        XCTAssertFalse(model.needsMessage)
        let report = await model.merge(git: clean)
        XCTAssertEqual(report?.isError, false)
        XCTAssertEqual(clean.messages, [nil])

        let dirty = Runtime(uncommitted: ["bed.ts"])
        dirty.answers = [.merged(base: "main", worktreeRemoved: true)]
        let asking = await opened(dirty)
        XCTAssertEqual(asking.message, "Warn about frost")
        _ = await asking.merge(git: dirty)
        XCTAssertEqual(dirty.messages, ["Warn about frost"])
    }

    func testKeepsWhatWasTypedWhileTheMessageIsWritten() async {
        let git = Runtime(uncommitted: ["bed.ts"])
        let model = SessionWorktreeMergeModel()
        await model.load(sessionId: "chat-a", git: git)
        git.whileDrafting = { model.message = "My words" }
        await model.begin(git: git)
        XCTAssertEqual(model.message, "My words")
    }

    func testKeepsTheUsersWordsWhenTheDialogIsOpenedAgain() async {
        let git = Runtime(uncommitted: ["bed.ts"])
        let model = await opened(git)
        model.isPresented = false
        git.draft = "Warn about ice"
        await model.begin(git: git)
        XCTAssertEqual(model.message, "Warn about ice")

        model.message = "My words"
        model.isPresented = false
        await model.begin(git: git)
        XCTAssertEqual(model.message, "My words")
    }

    func testAConflictBringsTheDialogBackWithItsFiles() async {
        let git = Runtime()
        git.answers = [.conflict(["bed.ts"])]
        let model = await opened(git)
        model.isPresented = false
        let report = await model.merge(git: git)
        XCTAssertNil(report)
        XCTAssertEqual(model.stage, .conflict(["bed.ts"]))
        XCTAssertTrue(model.isPresented)
    }

    func testAnotherChatIsNotHeldUpByADialogLeftOpen() async {
        let git = Runtime()
        let model = await opened(git)
        await model.load(sessionId: "chat-b", git: git)
        XCTAssertEqual(model.info, git.info)
        XCTAssertFalse(model.isPresented)
    }

    func testAMergeThatEndsInAnotherChatLeavesThatChatAlone() async {
        for answer in [
            SessionWorktreeMergeOutcome.merged(base: "main", worktreeRemoved: true),
            .conflict(["bed.ts"]), .projectChanges(["bed.ts"]), .identityMissing
        ] {
            let git = Runtime()
            git.answers = [answer]
            let model = await opened(git)
            model.isPresented = false
            git.whileMerging = {
                await model.load(sessionId: "chat-b", git: git)
                XCTAssertTrue(model.canMerge)
            }
            let report = await model.merge(git: git)
            XCTAssertNotNil(report, "the user still hears how it ended")
            XCTAssertEqual(model.info, git.info)
            XCTAssertNil(model.stage)
        }
    }

    func testNothingToMergeDoesNotOpenTheDialog() async {
        let git = Runtime(commits: 0, files: 0)
        let model = await opened(git)
        XCTAssertFalse(model.isPresented)
    }

    func testANewChatKeepsItsOwnPlaceOfWork() {
        var picks = ComposerWorkplacePicks()
        picks["chat-a"] = "frost-warning"
        XCTAssertEqual(picks["chat-a"], "frost-warning")
        XCTAssertNil(picks["chat-b"])
        XCTAssertEqual(MokunAPIService.createSessionParams(
            worktreeBranch: "", incognito: false, chatProjectId: nil
        )["useWorktree"] as? Bool, true)
    }
}

@MainActor
final class WorktreeStartRetryTests: XCTestCase {
    func testAStartWithoutItsWorktreeKeepsTheChoiceWithTheMessage() {
        let inbox = ComposerUnsentInbox()
        inbox.leave(for: "chat-a", text: "Warn about frost", uploaded: [], worktreeBranch: "frost-warning")
        XCTAssertEqual(inbox.take(for: "chat-a")?.worktreeBranch, "frost-warning")
    }
}
