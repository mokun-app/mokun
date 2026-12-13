import XCTest
@testable import Mokun

@MainActor
final class SkillDetailViewModelTests: XCTestCase {
    func testLateFileResponseCannotOverwriteNewerSelection() async {
        let api = ControlledSkillDetailAPI()
        let first = SkillFileNode(name: "first.md", relativePath: "first.md", isDirectory: false, size: 5, children: nil)
        let second = SkillFileNode(name: "second.md", relativePath: "second.md", isDirectory: false, size: 6, children: nil)
        api.files = [first, second]
        let viewModel = SkillDetailViewModel()

        viewModel.load(apiService: api, skillID: "demo")
        await settle()
        viewModel.select(second, apiService: api, skillID: "demo")
        await settle()

        api.resolveRead(
            path: "second.md",
            content: SkillFileContent(relativePath: "second.md", content: "new", isBinary: false, size: 3, truncated: false)
        )
        await settle()
        api.resolveRead(
            path: "first.md",
            content: SkillFileContent(relativePath: "first.md", content: "old", isBinary: false, size: 3, truncated: false)
        )
        await settle()

        XCTAssertEqual(viewModel.selectedPath, "second.md")
        XCTAssertEqual(viewModel.fileContent?.content, "new")
        XCTAssertFalse(viewModel.isLoadingFile)
    }

    func testCancelInvalidatesAnInFlightRead() async {
        let api = ControlledSkillDetailAPI()
        let node = SkillFileNode(name: "SKILL.md", relativePath: "SKILL.md", isDirectory: false, size: 5, children: nil)
        api.files = [node]
        let viewModel = SkillDetailViewModel()

        viewModel.load(apiService: api, skillID: "demo")
        await settle()
        viewModel.cancelPendingWork()
        api.resolveRead(
            path: "SKILL.md",
            content: SkillFileContent(relativePath: "SKILL.md", content: "stale", isBinary: false, size: 5, truncated: false)
        )
        await settle()

        XCTAssertNil(viewModel.fileContent)
        XCTAssertFalse(viewModel.isLoadingFile)
    }

    func testABAReturnsToTheNewestRequestForTheSamePath() async {
        let api = ControlledSkillDetailAPI()
        let first = SkillFileNode(name: "first.md", relativePath: "first.md", isDirectory: false, size: 5, children: nil)
        let second = SkillFileNode(name: "second.md", relativePath: "second.md", isDirectory: false, size: 6, children: nil)
        api.files = [first, second]
        let viewModel = SkillDetailViewModel()

        viewModel.load(apiService: api, skillID: "demo")
        await settle()
        viewModel.select(second, apiService: api, skillID: "demo")
        viewModel.select(first, apiService: api, skillID: "demo")
        await settle()

        api.resolveLatestRead(
            path: "first.md",
            content: SkillFileContent(relativePath: "first.md", content: "new first", isBinary: false, size: 9, truncated: false)
        )
        await settle()
        api.resolveOldestRead(
            path: "first.md",
            content: SkillFileContent(relativePath: "first.md", content: "old first", isBinary: false, size: 9, truncated: false)
        )
        await settle()

        XCTAssertEqual(viewModel.selectedPath, "first.md")
        XCTAssertEqual(viewModel.fileContent?.content, "new first")
    }

    func testOldErrorCannotClearTheNewRequestLoadingState() async {
        let api = ControlledSkillDetailAPI()
        let first = SkillFileNode(name: "first.md", relativePath: "first.md", isDirectory: false, size: 5, children: nil)
        let second = SkillFileNode(name: "second.md", relativePath: "second.md", isDirectory: false, size: 6, children: nil)
        api.files = [first, second]
        let viewModel = SkillDetailViewModel()

        viewModel.load(apiService: api, skillID: "demo")
        await settle()
        viewModel.select(second, apiService: api, skillID: "demo")
        await settle()
        api.rejectOldestRead(path: "first.md", error: TestError.failed)
        await settle()

        XCTAssertNil(viewModel.errorMessage)
        XCTAssertTrue(viewModel.isLoadingFile)
        api.resolveOldestRead(
            path: "second.md",
            content: SkillFileContent(relativePath: "second.md", content: "current", isBinary: false, size: 7, truncated: false)
        )
        await settle()
        XCTAssertEqual(viewModel.fileContent?.content, "current")
        XCTAssertFalse(viewModel.isLoadingFile)
    }

    private func settle() async {
        for _ in 0..<8 {
            await Task.yield()
        }
    }
}

private enum TestError: Error {
    case failed
}

@MainActor
private final class ControlledSkillDetailAPI: SkillDetailAPI {
    var files: [SkillFileNode] = []
    private var pendingReads: [String: [CheckedContinuation<SkillFileContent?, Error>]] = [:]

    func listSkillFiles(id: String) async throws -> [SkillFileNode] {
        files
    }

    func readSkillFile(id: String, relativePath: String) async throws -> SkillFileContent? {
        try await withCheckedThrowingContinuation { continuation in
            pendingReads[relativePath, default: []].append(continuation)
        }
    }

    func resolveRead(path: String, content: SkillFileContent?) {
        resolveOldestRead(path: path, content: content)
    }

    func resolveOldestRead(path: String, content: SkillFileContent?) {
        guard var reads = pendingReads[path], !reads.isEmpty else { return }
        let continuation = reads.removeFirst()
        pendingReads[path] = reads.isEmpty ? nil : reads
        continuation.resume(returning: content)
    }

    func resolveLatestRead(path: String, content: SkillFileContent?) {
        guard var reads = pendingReads[path], !reads.isEmpty else { return }
        let continuation = reads.removeLast()
        pendingReads[path] = reads.isEmpty ? nil : reads
        continuation.resume(returning: content)
    }

    func rejectOldestRead(path: String, error: Error) {
        guard var reads = pendingReads[path], !reads.isEmpty else { return }
        let continuation = reads.removeFirst()
        pendingReads[path] = reads.isEmpty ? nil : reads
        continuation.resume(throwing: error)
    }
}
