import MokunGUIKit
import XCTest
@testable import MokunCompanion

/// The runtime's typed expand body of a tool row: decoding, which rows open, the hydrated reply.
@MainActor
final class CompanionStepDetailTests: XCTestCase {
    private func step(phase: String = "completed", tool: String, summary: String = "", subtitle: String? = nil,
                      command: String? = nil) throws -> TurnStepSnapshot {
        var fields: [String: Any] = [
            "id": "s-\(tool)", "kind": "tool", "phase": phase, "title": "Ran", "summary": summary,
            "icon": "terminal", "toolCallId": "call-\(tool)", "toolName": tool
        ]
        if let subtitle { fields["subtitle"] = subtitle }
        if let command { fields["command"] = command }
        return try JSONDecoder().decode(TurnStepSnapshot.self, from: JSONSerialization.data(withJSONObject: fields))
    }

    private func message(tool: String, text: String = "", isError: Bool = false, detail: String) throws -> ChatMessage {
        let json = """
        {"id":"m1","role":"tool","text":\(String(reflecting: text)),"toolName":"\(tool)","toolCallId":"call-\(tool)",
         "isError":\(isError),"presentation":{"kind":"tool","phase":"completed","title":"Ran","summary":"","icon":"tool","detail":\(detail)}}
        """
        return try JSONDecoder().decode(ChatMessage.self, from: Data(json.utf8))
    }

    func testDetailDecodesTheWireAndIgnoresPhraseFields() throws {
        let m = try message(tool: "shell_exec", detail: """
        {"facts":[{"label":"Status","value":"200","labelPhrase":{"key":"fact.status"}}],
         "output":{"preview":"ok","truncated":true,"command":"echo ok","exitCode":2},"images":["a.png"]}
        """)
        let detail = try XCTUnwrap(m.presentation?.detail)
        XCTAssertEqual(detail.facts, [StepDetailFact(label: "Status", value: "200")])
        XCTAssertEqual(detail.output?.exitCode, 2)
        XCTAssertEqual(detail.images, ["a.png"])
    }

    func testChecksDecodeAndOpenARowWithoutOtherBody() throws {
        let verify = try step(tool: "workspace_browser_verify")
        let m = try message(tool: "workspace_browser_verify", detail: """
        {"checks":[{"label":"#cart-count","passed":false,"code":true,"note":"Element not found"},
                   {"label":"Title is set","passed":true}]}
        """)
        let detail = try XCTUnwrap(m.presentation?.detail)
        XCTAssertEqual(detail.checks?.count, 2)
        XCTAssertEqual(detail.checks?.first, StepDetailCheck(label: "#cart-count", passed: false, code: true, note: "Element not found"))
        XCTAssertTrue(detail.hasBody)
        guard case .detail = resolveTurnToolExpandKind(step: verify, message: m, collapsed: nil) else {
            return XCTFail("checks alone must open the row")
        }
    }

    func testReadTextAloneNeverOpensTheRowButItsOutputDoes() throws {
        let read = try step(tool: "workspace_read")
        let textOnly = try message(
            tool: "workspace_read", text: "→ Read notes.txt (2 lines)\n1: alpha\n2: beta", detail: "{}"
        )
        XCTAssertEqual(resolveTurnToolExpandKind(step: read, message: textOnly, collapsed: nil), .none)
        let withOutput = try message(
            tool: "workspace_read", detail: #"{"output":{"preview":"1: alpha\n2: beta","truncated":false}}"#
        )
        guard case .detail(let detail) = resolveTurnToolExpandKind(step: read, message: withOutput, collapsed: nil)
        else { return XCTFail("the output opens") }
        XCTAssertNil(detail.rawControlLabel)
    }

    func testSearchHitsAreTheListBehindItsRawControl() throws {
        let search = try step(tool: "web_search")
        let m = try message(tool: "web_search", detail: """
        {"list":{"records":[{"title":"Compost","fields":[{"label":"URL","value":"https://garden.example/c"}]}],"rawLabel":"Show raw output"},
         "output":{"preview":"[]","truncated":false}}
        """)
        guard case .detail(let detail) = resolveTurnToolExpandKind(step: search, message: m, collapsed: nil)
        else { return XCTFail("the list opens") }
        XCTAssertEqual(detail.list?.records.first?.fields?.first?.label, "URL")
        XCTAssertEqual(detail.rawControlLabel, "Show raw output")
    }

    func testAWebRowOpensFromItsDetailAlone() throws {
        let research = try step(tool: "deep_research")
        let findings = try message(tool: "deep_research", detail: #"{"findings":["Compost needs air."]}"#)
        guard case .detail(let detail) = resolveTurnToolExpandKind(step: research, message: findings, collapsed: nil)
        else { return XCTFail("the findings open") }
        XCTAssertEqual(detail.findings, ["Compost needs air."])
        let bare = try message(tool: "web_search", text: "raw text only", detail: "{}")
        XCTAssertEqual(resolveTurnToolExpandKind(step: try step(tool: "web_search"), message: bare, collapsed: nil), .none)
    }

    func testFailureHeadlineIsTheFirstLineOfTheDetailFailure() throws {
        let m = try message(tool: "workspace_edit", isError: true, detail: #"{"failure":"Code: E_SAMPLE\nAnchor: render("}"#)
        XCTAssertEqual(m.presentation?.detail?.failureHeadline, "Code: E_SAMPLE")
        let bare = try step(phase: "failed", tool: "web_fetch", summary: "")
        XCTAssertEqual(turnToolFailureFallback(raw: "{\"a\":1}", step: bare), String(localized: "Something went wrong."))
        XCTAssertEqual(turnToolFailureFallback(raw: "Timed out\nmore", step: bare), "Timed out")
    }

    func testAFailedCheckThatSaysWhyIsTheHeadlineWhenTheRunHasNoFailureText() throws {
        let named = try message(tool: "workspace_browser_verify", isError: true, detail: #"""
        {"checks":[{"label":"Menu opens","passed":true},{"label":"Price toggle","passed":false,"note":"returned false"}]}
        """#)
        XCTAssertEqual(named.presentation?.detail?.failureHeadline, "Price toggle: returned false")
        let code = try message(tool: "workspace_browser_verify", isError: true, detail: #"""
        {"checks":[{"label":"#plan .tier","code":true,"passed":false,"note":"not found"}]}
        """#)
        XCTAssertEqual(code.presentation?.detail?.failureHeadline, "not found")
        let silent = try message(tool: "workspace_browser_verify", isError: true, detail: #"""
        {"checks":[{"label":"Price toggle","passed":false}]}
        """#)
        XCTAssertNil(silent.presentation?.detail?.failureHeadline)
    }

    func testRowOpensOnlyWhenABodyExists() throws {
        let shell = try step(tool: "shell_exec")
        let withOutput = try message(tool: "shell_exec", detail: #"{"output":{"preview":"x","truncated":false}}"#)
        guard case .detail = resolveTurnToolExpandKind(step: shell, message: withOutput, collapsed: nil) else {
            return XCTFail("output must open")
        }
        let bare = try message(tool: "shell_exec", text: "raw text only", detail: "{}")
        XCTAssertEqual(resolveTurnToolExpandKind(step: shell, message: bare, collapsed: nil), .none)
        XCTAssertEqual(resolveTurnToolExpandKind(step: shell, message: nil, collapsed: nil), .none)
    }

    func testFailureOpensOnlyWhenItAddsToTheReason() throws {
        let failed = try step(phase: "failed", tool: "web_fetch")
        let same = try message(tool: "web_fetch", isError: true, detail: #"{"failure":"The page refused the request."}"#)
        XCTAssertEqual(
            resolveTurnToolExpandKind(step: failed, message: same, collapsed: "The page refused the request."), .none
        )
        let cut = try message(
            tool: "web_fetch", isError: true,
            detail: #"{"failure":"The page refused the request.","failureTruncated":true}"#
        )
        guard case .detail = resolveTurnToolExpandKind(step: failed, message: cut, collapsed: "The page refused the request.")
        else { return XCTFail("a cut failure hydrates, so it opens") }
    }

    func testCollapsedDetailIsTheRuntimeWordsAndNeverTheCommandLine() throws {
        XCTAssertEqual(turnToolFinishedCollapsedDetail(step: try step(tool: "browser_click", summary: "Save button")), "Save button")
        XCTAssertNil(turnToolFinishedCollapsedDetail(step: try step(tool: "browser_click")))
        XCTAssertNil(turnToolFinishedCollapsedDetail(step: try step(tool: "shell_exec", command: "npm test\n  --silent")))
    }

    func testDetailsReplyCarriesTheWholeOutputAndFailure() {
        let ok = Data(#"{"result":{"success":true,"message":{"output":"all lines","failure":"whole failure"}}}"#.utf8)
        let bodies = CompanionAPI.fullStepBodies(fromMessageDetailsReply: ok)
        XCTAssertEqual(bodies?.output, "all lines")
        XCTAssertEqual(bodies?.failure, "whole failure")
        XCTAssertNil(CompanionAPI.fullStepBodies(fromMessageDetailsReply: Data(#"{"result":{"success":false}}"#.utf8)))
    }

    func testFactValuesLinkOnlyHttpUrls() {
        let linked = StepDetailText.linked("Open https://example.com/docs now, not ftp://host/x")
        XCTAssertEqual(linked.runs.compactMap(\.link), [URL(string: "https://example.com/docs")])
    }

    private let sampleDiff = """
    --- a/notes.txt
    +++ b/notes.txt
    @@ -1,3 +1,3 @@
     alpha
    -beta
    +gamma
     delta
    """

    func testDiffRowsKeepTheirIdsAcrossIndependentParses() throws {
        let first = try XCTUnwrap(ToolDiffPreviewData.parse(toolName: "git_diff", text: sampleDiff))
        let second = try XCTUnwrap(ToolDiffPreviewData.parse(toolName: "workspace_edit", text: sampleDiff))
        XCTAssertEqual(first.hunks, second.hunks)
        let ids = first.hunks.flatMap(\.rows).map(\.id)
        XCTAssertEqual(Set(ids).count, ids.count)
    }

    func testRepeatedParseOfOneDiffIsServedFromTheCache() throws {
        let key = ToolDiffParseKey(toolName: "git_diff", text: sampleDiff + "\n", structuredDiff: nil)
        var made = 0
        for _ in 0..<3 {
            _ = ToolDiffParseCache.shared.value(for: key) { made += 1; return [] }
        }
        XCTAssertEqual(made, 1)
    }

    func testTechnicalDumpsAreRecognisedByShapeNotByIdentifier() {
        XCTAssertTrue(looksLikeTechnicalDump(#"{"ok":false}"#))
        XCTAssertTrue(looksLikeTechnicalDump(#"Failed with {"code": 7}"#))
        XCTAssertTrue(looksLikeTechnicalDump("[{\"a\":1}]"))
        XCTAssertTrue(looksLikeTechnicalDump("workspace_edit"))
        XCTAssertTrue(looksLikeTechnicalDump("tool_call_failed retry_after_ms"))
        XCTAssertTrue(looksLikeTechnicalDump("Error\n  at run (a.js:1:2)\n  at main (a.js:5:1)\n  at start (b.js:2:2)"))
        XCTAssertTrue(looksLikeTechnicalDump(String(repeating: "x", count: 400)))
        XCTAssertFalse(looksLikeTechnicalDump("Could not read report_builder_utils.py"))
        XCTAssertFalse(looksLikeTechnicalDump("Wrote report_builder_utils.py"))
        XCTAssertFalse(looksLikeTechnicalDump("[1/3] Building the project"))
        XCTAssertFalse(looksLikeTechnicalDump("Das Netzwerk war nicht erreichbar."))
    }

    func testStepTextFactsBoundWhatOneTextRenders() {
        let short = StepDetailText.facts("a\nb")
        XCTAssertEqual(short.shown, "a\nb")
        XCTAssertFalse(short.isCut)
        XCTAssertFalse(short.scrolls)
        let lines = (1...(StepDetailText.maxRenderedLines + 50)).map { "line \($0)" }.joined(separator: "\n")
        let cut = StepDetailText.facts(lines)
        XCTAssertTrue(cut.isCut)
        XCTAssertTrue(cut.scrolls)
        XCTAssertEqual(cut.shown.split(separator: "\n").count, StepDetailText.maxRenderedLines)
        XCTAssertEqual(cut.hiddenLines, 50)
        let wide = StepDetailText.facts(String(repeating: "é", count: StepDetailText.maxRenderedBytes))
        XCTAssertTrue(wide.isCut)
        XCTAssertFalse(wide.shown.contains("\u{FFFD}"))
    }

    func testToolMessageIndexKeepsTheLastMessageOfACall() throws {
        func tool(_ id: String, call: String) throws -> ChatMessage {
            try JSONDecoder().decode(ChatMessage.self, from: Data(
                #"{"id":"\#(id)","role":"tool","text":"","toolCallId":"\#(call)"}"#.utf8))
        }
        let index = ToolMessageIndex([try tool("m1", call: "c1"), try tool("m2", call: "c1"), try tool("m3", call: "c2")])
        XCTAssertEqual(index.message(for: try step(tool: "x"))?.id, nil)
        let c1 = try JSONDecoder().decode(TurnStepSnapshot.self, from: Data(
            #"{"id":"s","kind":"tool","phase":"completed","title":"t","summary":"","icon":"tool","toolCallId":"c1"}"#.utf8))
        XCTAssertEqual(index.message(for: c1)?.id, "m2")
    }
}
