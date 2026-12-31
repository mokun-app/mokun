import XCTest
@testable import Mokun

@MainActor
private final class FakeGit: GitCommitting {
    var files: [GitCommitFile] = []
    var draft: String?
    var whileDrafting: () -> Void = {}
    var outcome = GitCommitOutcome.committed
    private(set) var drafted: [[String]] = []
    private(set) var commits: [(paths: [String], message: String)] = []

    func loadGitCommitFiles() async throws -> [GitCommitFile] { files }

    func draftGitCommitMessage(paths: [String]) async -> String? {
        drafted.append(paths)
        whileDrafting()
        return draft
    }

    func commitGitFiles(paths: [String], message: String) async -> GitCommitOutcome {
        commits.append((paths, message))
        return outcome
    }
}

@MainActor
final class GitCommitModelTests: XCTestCase {
    private func file(_ path: String, included: Bool = true) -> GitCommitFile {
        GitCommitFile(path: path, change: .modified, insertions: 1, deletions: 0, included: included)
    }

    private func loaded(_ git: FakeGit) async -> GitCommitModel {
        git.files = [file("a.txt"), file("b.txt"), file("notes.txt", included: false)]
        let model = GitCommitModel(git: git)
        await model.load()
        return model
    }

    func testAllFilesLeavesOutWhatMayHoldCredentials() async {
        let git = FakeGit()
        git.files = [file("a.txt"), file("notes.txt", included: false)]
            + [GitCommitFile(path: ".env", change: .added, insertions: 1, deletions: 0, included: false, sensitive: true)]
        let model = GitCommitModel(git: git)
        await model.load()
        XCTAssertFalse(model.includesAll)
        model.includesAll = true
        XCTAssertEqual(model.chosen, ["a.txt", "notes.txt"])
        model.includesAll = false
        XCTAssertTrue(model.chosen.isEmpty)
    }

    func testTheCardOpensWithTheIncludedFilesAndADraft() async {
        let git = FakeGit()
        git.draft = "Blend colours in one place"
        let model = await loaded(git)
        XCTAssertEqual(model.chosen, ["a.txt", "b.txt"])
        XCTAssertEqual(git.drafted, [["a.txt", "b.txt"]])
        XCTAssertTrue(model.isDrafted)
        XCTAssertTrue(git.commits.isEmpty)
        model.message += "."
        XCTAssertFalse(model.isDrafted)
    }

    func testOnlyTheChosenFilesAreCommitted() async {
        let git = FakeGit()
        git.draft = "Blend colours"
        let model = await loaded(git)
        model.selected = ["notes.txt", "a.txt"]
        let done = await model.commit()
        XCTAssertTrue(done)
        XCTAssertEqual(git.commits.map(\.paths), [["a.txt", "notes.txt"]])
        XCTAssertEqual(git.commits.map(\.message), ["Blend colours"])
    }

    func testAChoiceMadeDuringTheDraftIsDraftedAgain() async {
        let git = FakeGit()
        git.draft = "Blend colours"
        let model = GitCommitModel(git: git)
        git.whileDrafting = { [weak model] in model?.selected = ["a.txt"] }
        git.files = [file("a.txt"), file("b.txt")]
        await model.load()
        XCTAssertEqual(git.drafted, [["a.txt", "b.txt"], ["a.txt"]])
        XCTAssertTrue(model.isDrafted)
    }

    func testTextTypedDuringTheDraftStays() async {
        let git = FakeGit()
        git.draft = "Mokun's words"
        git.files = [file("a.txt")]
        let model = GitCommitModel(git: git)
        git.whileDrafting = { model.message = "Mine" }
        await model.load()
        XCTAssertEqual(model.message, "Mine")
        XCTAssertFalse(model.isWriting)
    }

    func testNoDraftAndNoAuthorSayWhatToDo() async {
        let git = FakeGit()
        let model = await loaded(git)
        XCTAssertNotNil(model.notice)
        XCTAssertFalse(model.canCommit)
        model.message = "Mine"
        git.outcome = .identityMissing
        let done = await model.commit()
        XCTAssertFalse(done)
        XCTAssertTrue(model.notice?.contains("user.email") == true)
    }
}
