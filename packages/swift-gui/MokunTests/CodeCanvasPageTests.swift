import MokunGUIKit
import XCTest
@testable import Mokun

/// A code session's HTML page in the Canvas: how a mockup is named for the live
/// draft, which links open the Canvas in code mode, and that the column shows
/// in code mode. Tauri pins the same rules in its own tests.
@MainActor
final class CodeCanvasPageTests: XCTestCase {
    private let page = "/Users/dev/app/.mokun/mockups/home/index.html"

    private func artifact(_ path: String, ref: String? = nil) -> InspectorArtifact {
        InspectorArtifact(id: path, path: path, source: "Canvas pin", origin: .generated, ref: ref)
    }

    private func draftStep(_ ref: String, revision: Int = 1) -> TurnStepSnapshot {
        TurnStepSnapshot(
            id: "t1", kind: .tool, phase: .running, title: "Writing", summary: "", subtitle: nil, icon: .write,
            reasoning: nil, toolCallId: "t1", toolName: "workspace_create", argsPreview: nil,
            startedAt: 1, designDraft: DesignDraftStep(ref: ref, revision: revision)
        )
    }

    // MARK: Mockup ref

    func testAMockupIsNamedByItsPathFromTheMockupsFolderOn() {
        XCTAssertEqual(CodeCanvasPage.mockupRef(path: page), ".mokun/mockups/home/index.html")
        XCTAssertEqual(
            CodeCanvasPage.mockupRef(path: "/Users/dev/app-wt/.mokun/mockups/a/b/c.htm"),
            ".mokun/mockups/a/b/c.htm",
            "a bound worktree names the same ref"
        )
        XCTAssertEqual(
            CodeCanvasPage.mockupRef(path: "/Users/dev/other/.mokun/mockups/x/.mokun/mockups/y/z.html"),
            ".mokun/mockups/y/z.html",
            "the last mockups folder is the workspace's own"
        )
        XCTAssertEqual(
            CodeCanvasPage.mockupRef(path: "/Users/dev/app/.mokun/mockups/home/../menu/index.html"),
            ".mokun/mockups/menu/index.html"
        )
    }

    func testOnlyAnHTMLPageStrictlyInsideTheMockupsFolderIsAMockup() {
        for path in [
            "/Users/dev/app/src/index.html",
            "/Users/dev/app/.mokun/mockups",
            "/Users/dev/app/.mokun/mockups/",
            "/Users/dev/app/.mokun/mockups/home/notes.md",
            "/Users/dev/app/.mokun/mockups/.git/index.html",
            "/Users/dev/app/.mokun/mockups/home/.draft.html",
            "/Users/dev/app/.mokun/Mockups/home/index.html",
            "/Users/dev/app/mokun/mockups/home/index.html"
        ] {
            XCTAssertNil(CodeCanvasPage.mockupRef(path: path), path)
            XCTAssertFalse(CodeCanvasPage.isMockup(path: path), path)
        }
    }

    // MARK: Live draft

    func testAChatPageKeepsItsRefAndAMockupFallsBackToItsWorkspacePath() {
        XCTAssertEqual(CodeCanvasPage.draftRef(of: artifact("/c/artifacts/a/a.html", ref: "artifacts/a/a.html")), "artifacts/a/a.html")
        XCTAssertEqual(CodeCanvasPage.draftRef(of: artifact(page)), ".mokun/mockups/home/index.html")
        XCTAssertNil(CodeCanvasPage.draftRef(of: artifact("/Users/dev/app/public/index.html")), "no draft is ever served for a source file")
    }

    func testThePinnedMockupShowsTheDraftOfItsOwnWorkspaceRelativePath() throws {
        let ref = try XCTUnwrap(CodeCanvasPage.draftRef(of: artifact(page)))
        let own = draftStep(".mokun/mockups/home/index.html", revision: 4)
        XCTAssertEqual(DesignDraftPreview.shown(in: [own], page: ("code-1", ref)), own.designDraft)
        let otherPage = draftStep(".mokun/mockups/menu/index.html")
        XCTAssertNil(DesignDraftPreview.shown(in: [otherPage], page: ("code-1", ref)), "the Canvas never follows another page")
    }

    // MARK: Links in answers

    func testCodeModeOpensAMockupLinkInTheCanvasAndEverythingElseInTheEditor() {
        let root = "/Users/dev/app"
        XCTAssertEqual(
            LocalFileLinkRoute.decide(file: URL(fileURLWithPath: page), lines: nil, surfaceMode: .code, workspaceRoot: root),
            .canvas(path: page)
        )
        XCTAssertEqual(
            LocalFileLinkRoute.decide(file: URL(fileURLWithPath: "\(root)/public/index.html"), lines: 3...3, surfaceMode: .code, workspaceRoot: root),
            .editor(workspaceRoot: root, relativePath: "public/index.html", lines: 3...3),
            "a source page stays editable text"
        )
        XCTAssertEqual(
            LocalFileLinkRoute.decide(file: URL(fileURLWithPath: "/Users/dev/other/.mokun/mockups/a/a.html"), lines: nil, surfaceMode: .code, workspaceRoot: root),
            .system,
            "a page outside the workspace keeps the default handling"
        )
    }

    // MARK: Column

    func testTheCanvasColumnOfACodeSessionShowsWhileItIsOpen() {
        let store = ChatCanvasStore()
        XCTAssertFalse(store.isOpen(for: "code-1"))
        store.open(path: page, sessionId: "code-1")
        XCTAssertTrue(store.isOpen(for: "code-1"))
        XCTAssertEqual(
            ShellCompanion.resolve(designPreviewOpen: false, browserOpen: false, canvasVisible: store.isOpen(for: "code-1"), editorVisible: true),
            .canvas,
            "the page opened last takes the slot over the editor"
        )
        store.close(sessionId: "code-1")
        XCTAssertEqual(
            ShellCompanion.resolve(designPreviewOpen: false, browserOpen: false, canvasVisible: store.isOpen(for: "code-1"), editorVisible: true),
            .editor
        )
    }

    func testOpeningAFileInTheEditorCountsEvenWhenItIsAlreadyOpen() {
        let editor = WorkspaceEditorStore()
        XCTAssertEqual(editor.openRevision, 0)
        editor.openFile(workspaceRoot: "/Users/dev/app", relativePath: "src/a.ts")
        editor.openFile(workspaceRoot: "/Users/dev/app", relativePath: "src/a.ts")
        XCTAssertEqual(editor.openRevision, 2)
        editor.openFile(workspaceRoot: "/Users/dev/app", relativePath: "../escape.ts")
        XCTAssertEqual(editor.openRevision, 2, "a refused path opens nothing")
    }
}
