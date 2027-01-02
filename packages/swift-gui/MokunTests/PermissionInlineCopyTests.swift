import MokunGUIKit
import SwiftUI
import XCTest
@testable import Mokun

/// The card's text comes from the runtime (`PermissionPresentation`); the app only reads it.
final class PermissionInlineCopyTests: XCTestCase {
    private func decode(_ json: String) throws -> PendingPermission {
        try JSONDecoder().decode(PendingPermission.self, from: Data(json.utf8))
    }

    func testTheCardReadsTheRuntimesTitleToolLabelAndPreview() throws {
        let permission = try decode("""
        {"toolCallId":"t1","toolName":"mcp_miro-mcp_context_explore","reason":"Miro mcp: Context explore",
         "presentation":{"title":"Approval needed","subtitle":"Miro · Context Explore",
         "preview":"Miro mcp: Context explore","alwaysLabel":"Always","alwaysOptions":[]}}
        """)
        XCTAssertEqual(PermissionInlineCopy.title(for: permission), "Approval needed")
        XCTAssertEqual(PermissionInlineCopy.subtitle(for: permission), "Miro · Context Explore")
        XCTAssertEqual(PermissionInlineCopy.commandPreview(for: permission), "Miro mcp: Context explore")
        XCTAssertEqual(PermissionInlineCopy.headerIcon(for: permission), "puzzlepiece.extension.fill")
    }

    func testAnEmptyToolLineIsNoLine() throws {
        let permission = try decode("""
        {"toolCallId":"t2","toolName":"shell_exec","reason":"Needs approval",
         "presentation":{"title":"Run this command?","subtitle":"",
         "preview":"npm test","alwaysLabel":"Always","alwaysOptions":[]}}
        """)
        XCTAssertNil(PermissionInlineCopy.subtitle(for: permission))
    }

    func testAGroupQuestionListsTheChangesAndOffersTheEditsMode() throws {
        let permission = try decode("""
        {"toolCallId":"m1","toolCallIds":["m1","m2"],"toolName":"workspace_move","reason":"move a.pdf to R/a.pdf\\nmove b.pdf to R/b.pdf",
         "presentation":{"title":"Apply 2 changes?","subtitle":"Approval mode: Ask before edits",
         "preview":"move a.pdf to R/a.pdf\\nmove b.pdf to R/b.pdf","alwaysLabel":"Allow edits in this chat",
         "alwaysOptions":[{"id":"mode","kind":"mode","label":"Allow edits in this chat",
         "help":"Switches this chat to Accept edits","value":"accept-edits"}]}}
        """)
        XCTAssertEqual(PermissionInlineCopy.title(for: permission), "Apply 2 changes?")
        XCTAssertEqual(PermissionInlineCopy.commandPreview(for: permission), "move a.pdf to R/a.pdf\nmove b.pdf to R/b.pdf")
        let option = try XCTUnwrap(permission.presentation?.alwaysOptions.first)
        XCTAssertEqual(option.kind, .mode)
        XCTAssertEqual(option.value, "accept-edits")
    }

    private func edit(diff: String?) throws -> PendingPermission {
        var presentation: [String: Any] = [
            "title": "Approval needed", "subtitle": "", "preview": "Edit notes/garden.md",
            "alwaysLabel": "Always", "alwaysOptions": [String]()
        ]
        presentation["diff"] = diff
        let json: [String: Any] = [
            "toolCallId": "e1", "toolName": "edit_file", "reason": "Edit notes/garden.md", "presentation": presentation
        ]
        return try JSONDecoder().decode(PendingPermission.self, from: JSONSerialization.data(withJSONObject: json))
    }

    func testAnEditsDiffDecodesAndTakesThePreviewsPlace() throws {
        let diff = "--- a/notes/garden.md\n+++ b/notes/garden.md\n@@ -1 +1 @@\n-tulips\n+crocuses\n"
            + "--- a/notes/seeds.txt\n+++ b/notes/seeds.txt\n@@ -1 +1,2 @@\n basil\n+chives\n"
        let permission = try edit(diff: diff)
        XCTAssertEqual(permission.presentation?.diff, diff)
        guard case .diff(let files) = PermissionInlineCopy.content(for: permission) else { return XCTFail("expected a diff") }
        XCTAssertEqual(files.map(\.path), ["notes/garden.md", "notes/seeds.txt"])
        XCTAssertEqual(PermissionDiffMemo().files(diff), files)
    }

    func testWithoutADiffTheCardKeepsItsPreview() throws {
        let permission = try edit(diff: nil)
        XCTAssertNil(permission.presentation?.diff)
        XCTAssertEqual(PermissionInlineCopy.content(for: permission), .preview)
        XCTAssertEqual(PermissionInlineCopy.commandPreview(for: permission), "Edit notes/garden.md")
    }

    func testTheOneColumnDiffCountsEveryRemovedAndAddedLine() throws {
        let diff = "--- a/a.txt\n+++ b/a.txt\n@@ -1,3 +1,3 @@\n-one\n-two\n-three\n+1\n+2\n+3\n"
        let preview = try XCTUnwrap(PermissionCardContent.parse(diff).first)
        XCTAssertEqual(ToolDiffRenderWindow.lineCount(of: preview, unified: false), 3)
        XCTAssertEqual(ToolDiffRenderWindow.lineCount(of: preview, unified: true), 6)
        XCTAssertEqual(ToolDiffRenderWindow.rowCounts(for: preview.hunks, limit: 40, unified: true), [6])
    }

    func testADryRunQuestionIsASimulationWithoutAnyAlways() throws {
        let permission = try decode("""
        {"toolCallId":"t9","toolName":"mcp_tracker_close_issue","reason":"Close an issue","dryRun":{"hint":"reads"},
         "presentation":{"title":"Simulation: run Close an issue for real?","subtitle":"It is a tool of a connected app.",
         "alwaysLabel":"Always","alwaysOptions":[]}}
        """)
        XCTAssertEqual(permission.dryRun?.hint, .reads)
        XCTAssertEqual(PermissionInlineCopy.title(for: permission), "Simulation: run Close an issue for real?")
        XCTAssertTrue(permission.presentation?.alwaysOptions.isEmpty == true)
        XCTAssertNil(permission.presentation?.preview)
        XCTAssertEqual(AgentToolHint.reads.caption, "The server says it only reads.")
        XCTAssertEqual(AgentToolHint.destructive.caption, "The server says it deletes or overwrites.")
    }

    func testAPathPromptShowsTheFolderGlyphAndTheBrowserTheGlobe() throws {
        let path = try decode("""
        {"toolCallId":"t2","toolName":"workspace_write","reason":"write","rememberPathPrefix":"/data/out"}
        """)
        XCTAssertEqual(PermissionInlineCopy.headerIcon(for: path), "folder.badge.questionmark")
        let browser = try decode(#"{"toolCallId":"t3","toolName":"browser","reason":"Click"}"#)
        XCTAssertEqual(PermissionInlineCopy.headerIcon(for: browser), "globe")
        XCTAssertEqual(PermissionInlineCopy.title(for: browser), "browser", "a runtime without the block shows the tool name")
    }

    func testTheRuntimeDecidesWhetherACallMayBeAllowed() throws {
        let card = { (flags: String) in
            try self.decode("""
            {"toolCallId":"t4","toolName":"workspace_write","reason":"write","presentation":
             {"title":"Write","subtitle":"","alwaysLabel":"Always","alwaysOptions":[]\(flags)}}
            """)
        }
        let refused = try card(#","canAllow":false,"refused":true,"flagged":true"#)
        XCTAssertTrue(PermissionInlineCopy.isRefused(refused))
        XCTAssertFalse(PermissionInlineCopy.canAllow(refused))
        XCTAssertTrue(PermissionInlineCopy.canAllow(try card("")))

        let older = try decode(#"{"toolCallId":"t5","toolName":"workspace_write","reason":"write","safetyLevel":"secret_write"}"#)
        XCTAssertFalse(PermissionInlineCopy.canAllow(older), "an older runtime sends only the safety level")
    }

    func testTheAgentPurposeIsTrimmedAndHiddenWhenEmpty() {
        var permission = PendingPermission(
            toolCallId: "t9", toolName: "browser", reason: "Click", command: nil, commandSegments: nil,
            suggestedPrefixes: nil, safetyWarning: nil, safetyLevel: nil, rememberPathPrefix: nil
        )
        XCTAssertNil(PermissionInlineCopy.agentPurpose(for: permission))
        permission.purpose = "  submit the order to test checkout "
        XCTAssertEqual(PermissionInlineCopy.agentPurpose(for: permission), "submit the order to test checkout")
    }

    /// The dock cuts whatever is taller than its share, and the answers stand last.
    @MainActor
    func testALongAskLeavesRoomForItsAnswers() async throws {
        let lines = (1...90).map { "echo step \($0)" }.joined(separator: "\n")
        let diff = "--- a/list.txt\n+++ b/list.txt\n@@ -1,90 +1,90 @@\n"
            + (1...90).map { "-old \($0)\n+new \($0)\n" }.joined()
        let fields = (1...40).map { ["label": "Field \($0)", "value": "Value \($0)", "depth": 0, "block": false] as [String: Any] }
        let asks: [(String, [String: Any])] = [
            ("command", ["preview": lines]),
            ("form", ["preview": "Books the berth", "sentence": "Adds an entry to the list.", "fields": fields]),
            ("change", ["preview": "list.txt", "diff": diff]),
        ]
        let windowHeight: CGFloat = 900
        for (name, ask) in asks {
            let frame: [String: Any] = ["title": "Run this?", "subtitle": "", "alwaysLabel": "Always", "alwaysOptions": [[String: Any]]()]
            let presentation = ask.merging(frame) { own, _ in own }
            let json: [String: Any] = ["toolCallId": name, "toolName": "demo", "reason": "", "presentation": presentation]
            let permission = try JSONDecoder().decode(
                PendingPermission.self, from: JSONSerialization.data(withJSONObject: json))
            let card = PermissionInlineBar(
                permission: permission, onAllow: {}, onAllowAlways: { _ in }, onAllowAlwaysPath: { _ in },
                onAllowAlwaysRule: { _ in }, onAllowAlwaysMode: { _ in }, onDeny: {})
                .frame(width: 760)
                .fixedSize(horizontal: false, vertical: true)
                .environment(\.composerWindowHeight, windowHeight)
                .environment(MokunAppState())
                .environment(MokunAPIService.shared)
            let host = NSHostingView(rootView: AnyView(card))
            host.frame = NSRect(x: 0, y: 0, width: 760, height: windowHeight)
            let window = NSWindow(contentRect: host.frame, styleMask: [.borderless], backing: .buffered, defer: false)
            window.contentView = host
            try await Task.sleep(for: .milliseconds(500))
            let cap = ComposerLayoutBudget.dockMaxHeight(windowHeight: windowHeight)
            XCTAssertLessThanOrEqual(host.fittingSize.height, cap, name)
            XCTAssertGreaterThan(host.fittingSize.height, cap * 0.8, "\(name) uses the room it has")
            window.orderOut(nil)
        }
    }
}
