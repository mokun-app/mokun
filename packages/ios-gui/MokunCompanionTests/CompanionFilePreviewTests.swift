import XCTest
@testable import MokunCompanion

/// How the phone previews a chat's file: which view a path gets, where a link or a changed file's path
/// resolves, and that a markdown image becomes its own block.
@MainActor
final class CompanionFilePreviewTests: XCTestCase {
    func testPreviewKindFollowsTheSharedRendererTable() {
        let expected: [String: ArtifactPreviewKind] = [
            "artifacts/dashboard.html": .web,
            "artifacts/logo.svg": .web,
            "artifacts/notes.md": .markdown,
            "library/README.markdown": .markdown,
            "artifacts/analysis.py": .text,
            "artifacts/config.yaml": .text,
            "artifacts/server.log": .text,
            "artifacts/data.json": .text,
            "artifacts/report.pdf": .quickLook,
            "skill_output/deck.PPTX": .quickLook,
            "artifacts/budget.xlsx": .quickLook,
            "artifacts/chart.png": .quickLook,
            "uploads/photo.heic": .quickLook,
            "artifacts/clip.mov": .quickLook,
            "uploads/Meeting.M4A": .quickLook,
            "artifacts/archive.zip": .quickLook
        ]
        for (path, kind) in expected {
            XCTAssertEqual(ArtifactPreviewKind.forPath(path), kind, path)
        }
    }

    func testOnlyPagesStreamTheRouteAndOnlyMarkdownAndTextReadCharacters() {
        XCTAssertFalse(ArtifactPreviewKind.web.readsLocalCopy)
        XCTAssertTrue(ArtifactPreviewKind.quickLook.readsLocalCopy)
        XCTAssertTrue(ArtifactPreviewKind.markdown.readsText)
        XCTAssertTrue(ArtifactPreviewKind.text.readsText)
        XCTAssertFalse(ArtifactPreviewKind.quickLook.readsText)
    }

    func testFileLinksBecomeFsRefsWithoutTheirLineAnchor() {
        let url = URL(string: "file:///Users/ada/work/src/app.ts#L12")!
        XCTAssertEqual(ChatFileLink.ref(for: url, base: ""), "@fs/Users/ada/work/src/app.ts")
    }

    func testRelativeLinksResolveAgainstTheirBase() {
        XCTAssertEqual(ChatFileLink.ref(for: URL(string: "charts/q3.png")!, base: "artifacts"), "artifacts/charts/q3.png")
        XCTAssertEqual(ChatFileLink.ref(for: URL(string: "../notes.md")!, base: "artifacts/reports"), "artifacts/notes.md")
        XCTAssertEqual(ChatFileLink.ref(for: URL(string: "./a%20b.md")!, base: ""), "a b.md")
        XCTAssertEqual(
            ChatFileLink.ref(for: URL(string: "src/main.swift")!, base: "@fs/Users/ada/work"),
            "@fs/Users/ada/work/src/main.swift")
    }

    func testLinksThatClimbOutOrAreNotFilesStayWithTheSystem() {
        XCTAssertNil(ChatFileLink.ref(for: URL(string: "../../x.md")!, base: "artifacts"))
        XCTAssertNil(ChatFileLink.ref(for: URL(string: "../../../x")!, base: "@fs/Users"))
        XCTAssertNil(ChatFileLink.ref(for: URL(string: "https://example.com/a.md")!, base: ""))
        XCTAssertNil(ChatFileLink.ref(for: URL(string: "mailto:ada@example.com")!, base: ""))
        XCTAssertNil(ChatFileLink.ref(for: URL(string: "#section")!, base: "artifacts"))
    }

    func testOnlyFsRefsNameAMacPath() {
        XCTAssertTrue(ChatFileLink.namesMacPath("@fs/Users/ada/work/notes.md"))
        XCTAssertFalse(ChatFileLink.namesMacPath("docs/tracker/notes.md"))
        XCTAssertFalse(ChatFileLink.namesMacPath("artifacts/report.md"))
        XCTAssertFalse(ChatFileLink.namesMacPath("@fsnotes/plan.md"))
    }

    func testMarkdownAddressesResolveWhetherEncodedOrNot() {
        XCTAssertEqual(ChatFileLink.ref(forAddress: "charts/Q3 chart.png", base: "artifacts"), "artifacts/charts/Q3 chart.png")
        XCTAssertEqual(ChatFileLink.ref(forAddress: "file:///tmp/plot.png", base: ""), "@fs/tmp/plot.png")
        XCTAssertEqual(ChatFileLink.ref(forAddress: "/tmp/plot.png", base: "artifacts"), "@fs/tmp/plot.png")
        XCTAssertNil(ChatFileLink.ref(forAddress: "https://example.com/p.png", base: ""))
    }

    func testAChatsPathsResolveInItsFolderAndACodeChatsInItsRepo() {
        XCTAssertEqual(ChatFileLink.chatBase(isCode: false, workspaceRoot: "/Users/ada/work"), "")
        XCTAssertEqual(ChatFileLink.chatBase(isCode: true, workspaceRoot: "/Users/ada/work"), "@fs/Users/ada/work")
        XCTAssertEqual(ChatFileLink.chatBase(isCode: true, workspaceRoot: nil), "")
    }

    func testAChangedFilesPathRoundTripsThroughTheLinkRoute() throws {
        let relative = try XCTUnwrap(ChatFileLink.link(forPath: "src/my view.swift"))
        XCTAssertEqual(ChatFileLink.ref(for: relative, base: "@fs/Users/ada/work"), "@fs/Users/ada/work/src/my view.swift")
        let absolute = try XCTUnwrap(ChatFileLink.link(forPath: "/Users/ada/work/README.md"))
        XCTAssertEqual(ChatFileLink.ref(for: absolute, base: ""), "@fs/Users/ada/work/README.md")
    }

    func testAMarkdownFilesLinksResolveInItsFolder() {
        XCTAssertEqual(ChatFileLink.folder(of: "artifacts/report.md"), "artifacts")
        XCTAssertEqual(ChatFileLink.folder(of: "notes.md"), "")
        XCTAssertEqual(ChatFileLink.folder(of: "@fs/Users/ada/work/docs/a.md"), "@fs/Users/ada/work/docs")
    }

    func testAnImageSplitsItsParagraphIntoBlocks() {
        XCTAssertEqual(
            MarkdownParser.parse("Results:\n![Revenue](charts/rev.png)\nas shown."),
            [.prose("Results:"), .image(alt: "Revenue", url: "charts/rev.png"), .prose("as shown.")])
    }
}
