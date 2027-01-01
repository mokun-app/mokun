import XCTest
@testable import Mokun

@MainActor
private final class FakeGit: GitCommitting {
    var files: [GitCommitFile] = []
    var hunks: [GitCommitHunk] = []
    var draft: String?
    var whileDrafting: () -> Void = {}
    var outcome = GitCommitOutcome.committed
    private(set) var drafted: [[String]] = []
    private(set) var commits: [(choice: GitCommitChoice, message: String)] = []

    func loadGitCommitFiles() async throws -> [GitCommitFile] { files }

    func loadGitCommitHunks(path: String) async throws -> [GitCommitHunk] { hunks }

    func draftGitCommitMessage(for choice: GitCommitChoice) async -> String? {
        drafted.append(choice.paths)
        whileDrafting()
        return draft
    }

    func commitGitFiles(_ choice: GitCommitChoice, message: String) async -> GitCommitOutcome {
        commits.append((choice, message))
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
        XCTAssertTrue(model.includesSome)
        model.includesAll = true
        XCTAssertEqual(model.chosen, ["a.txt", "notes.txt"])
        model.includesAll = false
        XCTAssertTrue(model.chosen.isEmpty)
        XCTAssertFalse(model.includesSome)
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
        model.setWhole("notes.txt", true)
        model.setWhole("b.txt", false)
        let done = await model.commit()
        XCTAssertTrue(done)
        XCTAssertEqual(git.commits.map(\.choice.paths), [["a.txt", "notes.txt"]])
        XCTAssertEqual(git.commits.map(\.message), ["Blend colours"])
    }

    func testAFileOthersChangedTooStartsWithTheChatsOwnPlaces() async {
        let git = FakeGit()
        git.draft = "Fix the table"
        git.files = [GitCommitFile(
            path: "tide.ts", change: .modified, insertions: 2, deletions: 2, included: false,
            otherChanges: true, chatHunks: ["h2"], divisible: true)]
        git.hunks = [GitCommitHunk(id: "h1", text: "", otherChanges: true), GitCommitHunk(id: "h2", text: "")]
        let model = GitCommitModel(git: git)
        await model.load()
        XCTAssertEqual(model.selection.extent(of: "tide.ts"), .part)
        XCTAssertEqual(model.choice, GitCommitChoice(paths: ["tide.ts"], parts: ["tide.ts": ["h2"]]))

        await model.toggleOpened("tide.ts")
        model.toggleHunk("h1", of: "tide.ts")
        XCTAssertEqual(model.choice, GitCommitChoice(paths: ["tide.ts"]))
        model.toggleHunk("h1", of: "tide.ts")
        model.toggleHunk("h2", of: "tide.ts")
        XCTAssertTrue(model.chosen.isEmpty)
    }

    func testAChoiceMadeDuringTheDraftIsDraftedAgain() async {
        let git = FakeGit()
        git.draft = "Blend colours"
        let model = GitCommitModel(git: git)
        git.whileDrafting = { [weak model] in model?.setWhole("b.txt", false) }
        git.files = [file("a.txt"), file("b.txt")]
        await model.load()
        XCTAssertEqual(git.drafted, [["a.txt", "b.txt"], ["a.txt"]])
        XCTAssertTrue(model.isDrafted)
    }

    func testMokunsMessageFollowsTheFilesAndTheUsersStays() async {
        let git = FakeGit()
        git.draft = "Blend colours"
        git.files = [file("a.txt"), file("b.txt")]
        let model = GitCommitModel(git: git, choicePause: .zero)
        await model.load()
        git.draft = "Blend one colour"
        model.setWhole("b.txt", false)
        await model.settle()
        XCTAssertEqual(git.drafted.last, ["a.txt"])
        XCTAssertEqual(model.message, "Blend one colour")

        model.message = "Mine"
        model.setWhole("b.txt", true)
        await model.settle()
        XCTAssertEqual(git.drafted.count, 2)
        XCTAssertEqual(model.message, "Mine")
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

    func testAnUnfinishedMergeNamesItsFiles() async {
        let git = FakeGit()
        git.files = [file("a.txt")]
        let model = await loaded(git)
        model.message = "Mine"
        git.outcome = .unfinishedMerge(UnfinishedMerge(["conflicts": [], "leftOut": ["b.txt"]]))
        _ = await model.commit()
        XCTAssertTrue(model.notice?.contains("b.txt") == true)
        git.outcome = .unfinishedMerge(UnfinishedMerge(["conflicts": ["a.txt"], "leftOut": ["b.txt"]]))
        _ = await model.commit()
        XCTAssertTrue(model.notice?.contains("a.txt") == true)
    }
}
