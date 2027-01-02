import XCTest
@testable import Mokun

/// The sidebar's "Discard worktree" flow: wire parsing, who is offered the
/// item, and the confirm → (one confirm per loss → that loss's own flag) sequence.
@MainActor
final class SessionWorktreeDiscardTests: XCTestCase {
    private func session(worktreePath: String? = "/tmp/proj/.mokun/worktrees/a", branch: String? = "mokun/a") -> SessionSummary {
        SessionSummary(
            id: "chat-a",
            title: "Alpha",
            updatedAt: 1000,
            messageCount: 2,
            projectName: "proj",
            workspaceRoot: "/tmp/proj",
            gitBranch: branch,
            worktreePath: worktreePath
        )
    }

    /// Records each request and answers the queued outcomes in order.
    @MainActor
    private final class Runtime {
        var requests: [(sessionId: String, deleteBranch: Bool, force: SessionWorktreeDiscardForce)] = []
        var answers: [SessionWorktreeDiscardOutcome]

        init(_ answers: [SessionWorktreeDiscardOutcome]) { self.answers = answers }

        func send(_ sessionId: String, _ deleteBranch: Bool, _ force: SessionWorktreeDiscardForce) async throws -> SessionWorktreeDiscardOutcome {
            requests.append((sessionId, deleteBranch, force))
            return answers.removeFirst()
        }
    }

    func testParsesSuccessAndTheTwoRefusalsThatNeedForce() {
        XCTAssertEqual(
            SessionWorktreeDiscardOutcome(wire: [
                "success": true, "worktreeRemoved": true, "branch": "mokun/a",
                "branchDeleted": true, "stoppedBackgroundTasks": 1
            ]),
            .discarded(branch: "mokun/a", branchDeleted: true, branchDeleteError: nil)
        )
        XCTAssertEqual(
            SessionWorktreeDiscardOutcome(wire: ["success": false, "code": "worktree_dirty", "error": "x", "dirtyFiles": 3]),
            .needsForce(.uncommittedFiles(3))
        )
        XCTAssertEqual(
            SessionWorktreeDiscardOutcome(wire: ["success": false, "code": "branch_unmerged", "error": "x", "unmergedCommits": 2]),
            .needsForce(.unmergedCommits(2))
        )
        XCTAssertEqual(
            SessionWorktreeDiscardOutcome(wire: ["success": false, "code": "git_failed", "error": "boom"]),
            .refused(code: "git_failed", message: "boom")
        )
    }

    func testDeletingSaysThatAWorktreeStays() {
        XCTAssertTrue(SessionWorktreeDiscardPolicy.deleteMessage(for: session()).contains("worktree"))
        XCTAssertFalse(SessionWorktreeDiscardPolicy.deleteMessage(for: session(worktreePath: nil)).contains("worktree"))
    }

    func testOfferedOnlyForAChatWithItsOwnWorktreeAndNotWhileBusy() {
        XCTAssertTrue(SessionWorktreeDiscardPolicy.isOffered(for: session()))
        XCTAssertFalse(SessionWorktreeDiscardPolicy.isOffered(for: session(worktreePath: nil)))
        XCTAssertFalse(SessionWorktreeDiscardPolicy.isOffered(for: session(worktreePath: "")))
        XCTAssertTrue(SessionWorktreeDiscardPolicy.isBusy(.running))
        XCTAssertTrue(SessionWorktreeDiscardPolicy.isBusy(.needsApproval))
        XCTAssertFalse(SessionWorktreeDiscardPolicy.isBusy(.idle))
        XCTAssertFalse(SessionWorktreeDiscardPolicy.isBusy(.failed("x")))
    }

    func testBeginIgnoresAChatWithoutAWorktree() {
        let model = SessionWorktreeDiscardModel()
        model.begin(session(worktreePath: nil))
        XCTAssertNil(model.prompt)
        XCTAssertFalse(model.promptIsPresented)
    }

    func testConfirmSendsNoForceFlagAndKeepsTheBranchByDefault() async {
        let runtime = Runtime([.discarded(branch: "mokun/a", branchDeleted: false, branchDeleteError: nil)])
        let model = SessionWorktreeDiscardModel()
        model.begin(session())
        XCTAssertEqual(model.prompt, .confirm)
        XCTAssertFalse(model.deleteBranch)

        let report = await model.submit(send: runtime.send)

        XCTAssertEqual(runtime.requests.count, 1)
        XCTAssertEqual(runtime.requests[0].sessionId, "chat-a")
        XCTAssertFalse(runtime.requests[0].deleteBranch)
        XCTAssertEqual(runtime.requests[0].force, SessionWorktreeDiscardForce())
        XCTAssertEqual(report?.discarded, true)
        XCTAssertEqual(report?.isError, false)
        XCTAssertNil(model.prompt)
    }

    func testDirtyWorktreeAsksAgainThenResendsWithForceDirtyOnly() async {
        let runtime = Runtime([
            .needsForce(.uncommittedFiles(4)),
            .discarded(branch: "mokun/a", branchDeleted: true, branchDeleteError: nil)
        ])
        let model = SessionWorktreeDiscardModel()
        model.begin(session())
        model.deleteBranch = true

        let first = await model.submit(send: runtime.send)
        XCTAssertNil(first, "a refusal that needs the user's word is a prompt, not a message")
        XCTAssertEqual(model.prompt, .force(.uncommittedFiles(4)))
        XCTAssertTrue(model.promptIsPresented)

        let second = await model.submit(send: runtime.send)

        XCTAssertEqual(runtime.requests.map(\.force), [
            SessionWorktreeDiscardForce(),
            SessionWorktreeDiscardForce(dirty: true, unmerged: false)
        ])
        XCTAssertEqual(runtime.requests.map(\.deleteBranch), [true, true])
        XCTAssertEqual(second?.discarded, true)
        XCTAssertTrue(second?.message.contains("mokun/a") == true, "the report names the deleted branch")
    }

    func testUnmergedBranchAsksAgainThenResendsWithForceUnmergedOnly() async {
        let runtime = Runtime([
            .needsForce(.unmergedCommits(2)),
            .discarded(branch: "mokun/a", branchDeleted: true, branchDeleteError: nil)
        ])
        let model = SessionWorktreeDiscardModel()
        model.begin(session())
        model.deleteBranch = true

        let first = await model.submit(send: runtime.send)
        XCTAssertNil(first)
        XCTAssertEqual(model.prompt, .force(.unmergedCommits(2)))
        _ = await model.submit(send: runtime.send)

        XCTAssertEqual(runtime.requests.map(\.force), [
            SessionWorktreeDiscardForce(),
            SessionWorktreeDiscardForce(dirty: false, unmerged: true)
        ])
    }

    func testUnmergedBranchNeedsItsOwnConfirmAfterTheDirtyFilesWereConfirmed() async {
        let runtime = Runtime([
            .needsForce(.uncommittedFiles(4)),
            .needsForce(.unmergedCommits(2)),
            .discarded(branch: "mokun/a", branchDeleted: true, branchDeleteError: nil)
        ])
        let model = SessionWorktreeDiscardModel()
        model.begin(session())
        model.deleteBranch = true

        _ = await model.submit(send: runtime.send)
        let afterDirtyConfirm = await model.submit(send: runtime.send)
        XCTAssertNil(afterDirtyConfirm)
        XCTAssertEqual(model.prompt, .force(.unmergedCommits(2)), "the branch is asked about on its own")
        XCTAssertEqual(runtime.requests.count, 2)
        XCTAssertEqual(runtime.requests[1].force, SessionWorktreeDiscardForce(dirty: true, unmerged: false))

        let final = await model.submit(send: runtime.send)

        XCTAssertEqual(runtime.requests[2].force, SessionWorktreeDiscardForce(dirty: true, unmerged: true))
        XCTAssertEqual(final?.discarded, true)
    }

    func testUnmergedFirstThenDirtyKeepsEachFlagBehindItsOwnConfirm() async {
        let runtime = Runtime([
            .needsForce(.unmergedCommits(2)),
            .needsForce(.uncommittedFiles(4)),
            .discarded(branch: "mokun/a", branchDeleted: true, branchDeleteError: nil)
        ])
        let model = SessionWorktreeDiscardModel()
        model.begin(session())
        model.deleteBranch = true

        _ = await model.submit(send: runtime.send)
        _ = await model.submit(send: runtime.send)
        XCTAssertEqual(runtime.requests[1].force, SessionWorktreeDiscardForce(dirty: false, unmerged: true))
        XCTAssertEqual(model.prompt, .force(.uncommittedFiles(4)))
        _ = await model.submit(send: runtime.send)
        XCTAssertEqual(runtime.requests[2].force, SessionWorktreeDiscardForce(dirty: true, unmerged: true))
    }

    func testAcceptedLossesDoNotSurviveCancellingTheFlow() async {
        let runtime = Runtime([
            .needsForce(.uncommittedFiles(1)),
            .needsForce(.unmergedCommits(1)),
            .needsForce(.uncommittedFiles(1))
        ])
        let model = SessionWorktreeDiscardModel()
        model.begin(session())
        _ = await model.submit(send: runtime.send)
        _ = await model.submit(send: runtime.send)
        model.promptIsPresented = false

        model.begin(session())
        _ = await model.submit(send: runtime.send)

        XCTAssertEqual(runtime.requests[2].force, SessionWorktreeDiscardForce())
    }

    func testCancellingTheSecondConfirmSendsNothingMore() async {
        let runtime = Runtime([.needsForce(.uncommittedFiles(1))])
        let model = SessionWorktreeDiscardModel()
        model.begin(session())
        _ = await model.submit(send: runtime.send)

        model.promptIsPresented = false

        XCTAssertNil(model.prompt)
        XCTAssertEqual(runtime.requests.count, 1)
    }

    func testRunningTurnAndOtherRefusalsAreReportedAsErrors() async {
        let running = Runtime([.refused(code: "session_running", message: "busy")])
        let model = SessionWorktreeDiscardModel()
        model.begin(session())
        let first = await model.submit(send: running.send)
        XCTAssertEqual(first?.message, SessionWorktreeDiscardPolicy.runningText)
        XCTAssertEqual(first?.isError, true)
        XCTAssertEqual(first?.discarded, false)

        let other = Runtime([.refused(code: "git_failed", message: "git exploded")])
        model.begin(session())
        let second = await model.submit(send: other.send)
        XCTAssertTrue(second?.message.contains("git exploded") == true)
        XCTAssertEqual(second?.isError, true)
    }

    func testABranchThatCouldNotBeDeletedIsStillADiscardButReadsAsAnError() async {
        let runtime = Runtime([.discarded(branch: "mokun/a", branchDeleted: false, branchDeleteError: "checked out elsewhere")])
        let model = SessionWorktreeDiscardModel()
        model.begin(session())
        let report = await model.submit(send: runtime.send)
        XCTAssertEqual(report?.discarded, true)
        XCTAssertEqual(report?.isError, true)
        XCTAssertTrue(report?.message.contains("checked out elsewhere") == true)
    }
}
