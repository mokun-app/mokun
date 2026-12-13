import XCTest
@testable import Mokun

final class ContentViewSidebarPickersTests: XCTestCase {
    func testPinnedThenRecentPutsPinsFirstThenRecency() {
        let olderPinned = project(id: "a", name: "Pinned old", updatedAt: 1, pinned: true)
        let newer = project(id: "b", name: "Fresh", updatedAt: 3)
        let older = project(id: "c", name: "Stale", updatedAt: 2)
        let ordered = ChatProject.pinnedThenRecent([newer, olderPinned, older])
        XCTAssertEqual(ordered.map(\.id), ["a", "b", "c"])
    }

    func testInstructionFilePrefersAgentsMd() {
        let present = Set(["/tmp/p/AGENTS.md", "/tmp/p/CLAUDE.md"])
        XCTAssertEqual(
            WorkspaceInstructionFile.presentName(at: "/tmp/p") { present.contains($0) },
            "AGENTS.md"
        )
        XCTAssertEqual(
            WorkspaceInstructionFile.presentName(at: "/tmp/q") { _ in false },
            nil
        )
        XCTAssertEqual(
            WorkspaceInstructionFile.presentName(at: "/tmp/p") { $0.hasSuffix("CLAUDE.md") },
            "CLAUDE.md"
        )
    }

    private func project(
        id: String,
        name: String,
        updatedAt: TimeInterval,
        pinned: Bool? = nil
    ) -> ChatProject {
        ChatProject(
            id: id,
            name: name,
            summary: "",
            instructions: nil,
            pinned: pinned,
            rootPath: "/tmp/p",
            createdAt: 0,
            updatedAt: updatedAt,
            documents: [],
            readOnlyPaths: []
        )
    }
}
