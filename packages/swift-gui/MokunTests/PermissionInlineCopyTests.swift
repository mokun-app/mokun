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
}
