import XCTest
@testable import Mokun

@MainActor
private final class CopiesPort: KeptWorktreesPort {
    var listed: [KeptWorktree] = []
    var answer = KeptWorktreeDiscardReply(success: true, code: nil, error: nil)
    private(set) var calls: [String] = []

    func listKeptWorktrees() async throws -> [KeptWorktree] {
        calls.append("list")
        return listed
    }

    func discardKeptWorktree(id: String) async throws -> KeptWorktreeDiscardReply {
        calls.append("discard \(id)")
        if answer.success { listed.removeAll { $0.id == id } }
        return answer
    }
}

@MainActor
final class KeptWorktreesTests: XCTestCase {
    private func copy(
        _ id: String, project: String = "/Volumes/Work/orchard", reasons: [KeptWorktree.Reason] = [], complete: Bool = true
    ) -> KeptWorktree {
        KeptWorktree(
            id: id, projectRoot: project, path: "\(project)/.mokun/worktrees/\(id)", keptAt: "2026-03-04T10:15:00.000Z",
            sessionId: "c1", reasons: reasons, sizeBytes: 2_000_000, sizeComplete: complete
        )
    }

    func testAnEntryDecodesFromTheWire() throws {
        let json = """
        {"id":"subagent-a1","projectRoot":"/Volumes/Work/orchard","path":"/Volumes/Work/orchard/.mokun/worktrees/subagent-a1",
         "origin":"kept","keptAt":"2026-03-04T10:15:00.000Z","sessionId":"c1","agentId":"a1",
         "reasons":[{"path":"notes.md","reason":"parent-changed","detail":"x"},{"path":"plan.md"}],
         "sizeBytes":4096,"sizeComplete":false}
        """
        let entry = try JSONDecoder().decode(KeptWorktree.self, from: Data(json.utf8))

        XCTAssertNotNil(entry.keptDate)
        XCTAssertFalse(entry.sizeComplete)
        XCTAssertEqual(entry.reasons.map(\.path), ["notes.md", "plan.md"])
    }

    func testWhatDifferedIsWordedAndCounted() {
        let reasons = ["a.md", "b.md", "c.md", "d.md", "e.md"].map { KeptWorktree.Reason(path: $0, reason: nil) }

        XCTAssertEqual(
            KeptWorktreeWording.differences(copy("w", reasons: reasons)),
            ["a.md", "b.md", "c.md", String(localized: "and \(2) more")]
        )
        XCTAssertEqual(KeptWorktreeWording.differences(copy("w")), [String(localized: "Left over from an earlier run")])
        XCTAssertEqual(
            KeptWorktreeWording.line(.init(path: ".", reason: "run-ended-unmerged")),
            String(localized: "The copy could not be compared with your project")
        )
        XCTAssertEqual(
            KeptWorktreeWording.line(.init(path: "settings.json", reason: "consent")),
            String(localized: "Only you can change \("settings.json"), so it was not copied over")
        )
        let size = ByteCountFormatter.string(fromByteCount: 2_000_000, countStyle: .file)
        XCTAssertEqual(KeptWorktreeWording.size(copy("w", complete: false)), String(localized: "At least \(size)"))
    }

    func testAnotherKnownProjectsCopiesStayOffThePage() async {
        let port = CopiesPort()
        port.listed = [copy("w1"), copy("w2", project: "/Volumes/Work/meadow"), copy("w3", project: "/Volumes/Work/orchard-branch")]
        let model = KeptWorktreesModel()

        await model.load(port: port, root: "/Volumes/Work/orchard", otherRoots: ["/Volumes/Work/meadow", "/Volumes/Work/orchard"])

        XCTAssertEqual(model.entries.map(\.id), ["w1", "w3"])
    }

    func testDiscardingReadsTheListAgain() async {
        let port = CopiesPort()
        port.listed = [copy("w1")]
        let model = KeptWorktreesModel()
        await model.load(port: port, root: "/Volumes/Work/orchard", otherRoots: [])

        await model.discard(port.listed[0], port: port)

        XCTAssertEqual(port.calls, ["list", "discard w1", "list"])
        XCTAssertTrue(model.entries.isEmpty)
        XCTAssertNil(model.failure)
    }

    func testACopyStillInUseStaysAndSaysWhy() async {
        let port = CopiesPort()
        port.listed = [copy("w1")]
        port.answer = KeptWorktreeDiscardReply(success: false, code: "running", error: nil)
        let model = KeptWorktreesModel()
        await model.load(port: port, root: "/Volumes/Work/orchard", otherRoots: [])

        await model.discard(port.listed[0], port: port)

        XCTAssertEqual(model.entries.map(\.id), ["w1"])
        XCTAssertEqual(model.failure, String(localized: "The sub-agent is still working, so its copy stays."))
    }
}
