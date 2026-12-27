import XCTest
import MokunGUIKit
@testable import Mokun

final class TurnToolRowPolicyTests: XCTestCase {
    func testFailedWebFetchShowsReasonWithoutExpandWhenShort() {
        let step = TurnStepSnapshot(
            id: "s1",
            kind: .tool,
            phase: .failed,
            title: "Fetched page",
            summary: "Failed",
            subtitle: "pitchfork.com/…",
            icon: .web,
            reasoning: nil,
            toolCallId: "tc1",
            toolName: "web_fetch",
            argsPreview: nil,
            startedAt: 0,
            completedAt: 1
        )
        let message = toolMessage(
            id: "m1",
            order: 1,
            toolName: "web_fetch",
            text: "HTTP 403: Forbidden [Research notes: .mokun/research/notes.md]",
            isError: true,
            toolCallId: "tc1"
        )
        let policy = resolveTurnToolRowPolicy(step: step, message: message)
        XCTAssertFalse(policy.isExpandable)
        XCTAssertNotNil(policy.collapsedDetail)
        XCTAssertTrue(policy.collapsedDetail?.contains("403") == true)
        XCTAssertEqual(policy.expandKind, .none)
    }

    func testMcpSuccessWithoutParseableBodyIsNotExpandable() {
        let step = TurnStepSnapshot(
            id: "s2",
            kind: .tool,
            phase: .completed,
            title: "Wikipedia · Search",
            summary: "Done",
            subtitle: "Ethel Cain",
            icon: .mcp,
            reasoning: nil,
            toolCallId: "tc2",
            toolName: "mcp_wikipedia_search",
            argsPreview: nil,
            startedAt: 0,
            completedAt: 1
        )
        let message = toolMessage(
            id: "m2",
            order: 2,
            toolName: "mcp_wikipedia_search",
            text: "{\"success\":true}",
            toolCallId: "tc2"
        )
        let policy = resolveTurnToolRowPolicy(step: step, message: message)
        XCTAssertFalse(policy.isExpandable)
        XCTAssertEqual(policy.collapsedDetail, "Ethel Cain")
    }

    func testFinishedAskStepsStayAStatusLineWithoutDisclosure() throws {
        for tool in ["request_user_input", "request_run_goal"] {
            let json = """
            {"id":"a1","kind":"tool","phase":"completed","title":"Asked you","summary":"Asked you",\
            "subtitle":"Which palette should the poster use?","icon":"write","toolCallId":"tc-a",\
            "toolName":"\(tool)","startedAt":0,"completedAt":1}
            """
            let step = try JSONDecoder().decode(TurnStepSnapshot.self, from: Data(json.utf8))
            let message = toolMessage(
                id: "ma",
                order: 1,
                toolName: tool,
                text: "Palette: warm sand\nFormat: A2\nNote: keep the margins wide",
                toolCallId: "tc-a"
            )
            let policy = resolveTurnToolRowPolicy(step: step, message: message)
            XCTAssertFalse(policy.isExpandable, tool)
            XCTAssertEqual(policy.expandKind, .none, tool)
            XCTAssertNil(policy.collapsedDetail, tool)
        }
    }

    func testFailedAskStillShowsItsFailureReasonOnTheRow() throws {
        let json = """
        {"id":"a2","kind":"tool","phase":"failed","title":"Asked you","summary":"Failed",\
        "icon":"write","toolCallId":"tc-b","toolName":"request_user_input","startedAt":0,"completedAt":1}
        """
        let step = try JSONDecoder().decode(TurnStepSnapshot.self, from: Data(json.utf8))
        let message = toolMessage(
            id: "mb",
            order: 1,
            toolName: "request_user_input",
            text: "The question could not be shown because the composer was closed.",
            isError: true,
            toolCallId: "tc-b"
        )
        let policy = resolveTurnToolRowPolicy(step: step, message: message)
        XCTAssertEqual(
            policy.collapsedDetail,
            "The question could not be shown because the composer was closed."
        )
    }

    func testShortThoughtIsFullyCollapsedWithoutChevron() {
        let step = TurnStepSnapshot(
            id: "t1",
            kind: .thinking,
            phase: .completed,
            title: "Thought",
            summary: "Need one more source.",
            subtitle: nil,
            icon: .tool,
            reasoning: "Need one more source.",
            toolCallId: nil,
            toolName: nil,
            argsPreview: nil,
            startedAt: 0,
            completedAt: 1
        )
        let policy = resolveTurnToolRowPolicy(step: step, message: nil)
        XCTAssertFalse(policy.isExpandable)
        XCTAssertEqual(policy.collapsedDetail, "Need one more source.")
    }

    func testLongThoughtExpandsWithPreviewOnRow() {
        let reasoning = String(repeating: "Analyzing sources. ", count: 12)
        let step = TurnStepSnapshot(
            id: "t2",
            kind: .thinking,
            phase: .completed,
            title: "Thought",
            summary: reasoning,
            subtitle: nil,
            icon: .tool,
            reasoning: reasoning,
            toolCallId: nil,
            toolName: nil,
            argsPreview: nil,
            startedAt: 0,
            completedAt: 1
        )
        let policy = resolveTurnToolRowPolicy(step: step, message: nil)
        XCTAssertTrue(policy.isExpandable)
        if case .thinking(let full) = policy.expandKind {
            XCTAssertEqual(full, reasoning.trimmingCharacters(in: .whitespacesAndNewlines))
        } else {
            XCTFail("Expected thinking expand kind")
        }
        XCTAssertNotNil(policy.collapsedDetail)
        XCTAssertTrue((policy.collapsedDetail?.count ?? 0) < reasoning.count)
    }

    func testShellRowsOpenOnTheRuntimeOutputFailureAndRunningCommand() {
        let success = TurnStepSnapshot(
            id: "shell-success", kind: .tool, phase: .completed, title: "Ran",
            summary: "exit 0", subtitle: nil, icon: .terminal, reasoning: nil,
            toolCallId: "shell-call-success", toolName: "shell_exec", argsPreview: nil,
            command: "pwd", startedAt: 1, completedAt: 2
        )
        let successPolicy = resolveTurnToolRowPolicy(
            step: success,
            message: detailMessage(
                #"{"output":{"preview":"/work/demo","truncated":false,"command":"pwd","exitCode":0}}"#,
                toolName: "shell_exec"
            )
        )
        XCTAssertTrue(successPolicy.isExpandable)
        guard case .detail(let body) = successPolicy.expandKind else {
            return XCTFail("Expected the runtime output to open")
        }
        XCTAssertEqual(body.output?.preview, "/work/demo")
        XCTAssertEqual(body.output?.command, "pwd")

        let failed = TurnStepSnapshot(
            id: "shell-failed", kind: .tool, phase: .failed, title: "Ran",
            summary: "exit 1", subtitle: nil, icon: .terminal, reasoning: nil,
            toolCallId: "shell-call-failed", toolName: "shell_exec", argsPreview: nil,
            command: "false", startedAt: 1, completedAt: 2
        )
        let failedPolicy = resolveTurnToolRowPolicy(
            step: failed,
            message: detailMessage(
                #"{"failure":"The command exited with code 1 after a long wait.","output":{"preview":"","truncated":false,"command":"false","exitCode":1}}"#,
                toolName: "shell_exec", text: "failed", isError: true
            )
        )
        XCTAssertTrue(failedPolicy.isExpandable)
        guard case .detail(let failure) = failedPolicy.expandKind else {
            return XCTFail("Expected the shell failure to open")
        }
        XCTAssertEqual(failure.output?.command, "false")
        XCTAssertEqual(failure.output?.exitCode, 1)

        let running = TurnStepSnapshot(
            id: "shell-running", kind: .tool, phase: .running, title: "Build",
            summary: "Build project", subtitle: "task-42", icon: .terminal, reasoning: nil,
            toolCallId: "shell-call-running", toolName: "shell_task", argsPreview: nil,
            command: "swift build", startedAt: 1, completedAt: nil
        )
        XCTAssertEqual(
            resolveTurnToolRowPolicy(step: running, message: nil).expandKind,
            .detail(StepDetail(output: StepDetailOutput(preview: "", truncated: false, command: "$ swift build")))
        )
    }

    func testChecksDecodeAndSurviveCompactDensity() throws {
        let wire = ##"{"checks":[{"label":"#cart-count","passed":false,"code":true,"note":"Element not found"},{"label":"Title is set","passed":true}]}"##
        let detail = try JSONDecoder().decode(StepDetail.self, from: Data(wire.utf8))
        XCTAssertEqual(detail.checks?.first, StepDetailCheck(label: "#cart-count", passed: false, code: true, note: "Element not found"))
        XCTAssertTrue(detail.hasBody)
        XCTAssertEqual(detail.factsAndFailure?.checks?.count, 2)
    }

    func testAFailedCheckThatSaysWhyIsTheHeadlineWhenTheRunHasNoFailureText() {
        let named = StepDetail(checks: [
            StepDetailCheck(label: "Menu opens", passed: true),
            StepDetailCheck(label: "Price toggle", passed: false, note: "returned false"),
        ])
        XCTAssertEqual(named.failureHeadline, "Price toggle: returned false")
        let code = StepDetail(checks: [StepDetailCheck(label: "#plan .tier", passed: false, code: true, note: "not found")])
        XCTAssertEqual(code.failureHeadline, "not found")
        XCTAssertNil(StepDetail(checks: [StepDetailCheck(label: "Price toggle", passed: false)]).failureHeadline)
        XCTAssertEqual(StepDetail(failure: "Code: E_SAMPLE\nAnchor: render(").failureHeadline, "Code: E_SAMPLE")
    }

    func testRunningRowOpensWhatItsToolPrintedSoFar() {
        var building = TurnStepSnapshot(
            id: "shell-live", kind: .tool, phase: .running, title: "Build",
            summary: "Build project", subtitle: nil, icon: .terminal, reasoning: nil,
            toolCallId: "shell-call-live", toolName: "shell_exec", argsPreview: nil,
            command: "swift build", startedAt: 1, completedAt: nil
        )
        building.liveOutput = "Compiling Parser\nCompiling Renderer"
        guard case .detail(let body) = resolveTurnToolRowPolicy(step: building, message: nil).expandKind else {
            return XCTFail("a running command opens its output")
        }
        XCTAssertEqual(body.output?.preview, "Compiling Parser\nCompiling Renderer")
        XCTAssertEqual(body.output?.command, "$ swift build")

        var fetching = TurnStepSnapshot(
            id: "tool-live", kind: .tool, phase: .running, title: "Transcribing",
            summary: "", subtitle: nil, icon: .document, reasoning: nil,
            toolCallId: "tool-call-live", toolName: "transcribe_audio", argsPreview: nil,
            startedAt: 1, completedAt: nil
        )
        XCTAssertEqual(resolveTurnToolRowPolicy(step: fetching, message: nil).expandKind, .none)
        fetching.liveOutput = "segment 3 of 9"
        guard case .detail(let printed) = resolveTurnToolRowPolicy(step: fetching, message: nil).expandKind else {
            return XCTFail("any running tool opens what it printed")
        }
        XCTAssertNil(printed.output?.command)
    }

    func testFailedRowSaysTheRuntimeFailureNotAStockSentence() throws {
        let step = try JSONDecoder().decode(TurnStepSnapshot.self, from: Data("""
        {"id":"s","kind":"tool","phase":"failed","title":"Clicked","summary":"","icon":"browser","toolName":"browser"}
        """.utf8))
        let message = try JSONDecoder().decode(StoreMessage.self, from: Data("""
        {"id":"m","order":1,"role":"tool","text":"x","createdAt":1,"toolName":"browser","isError":true,
         "presentation":{"kind":"tool","phase":"failed","title":"Clicked","summary":"","icon":"browser",
         "detail":{"failure":"The button was covered by a dialog.\\nWaited 10 s."}}}
        """.utf8))
        let policy = resolveTurnToolRowPolicy(step: step, message: message)
        XCTAssertEqual(policy.collapsedDetail, "The button was covered by a dialog.")
        guard case .detail = policy.expandKind else { return XCTFail("Expected the second line to open") }
    }

    func testStepDecodesTheCatalogKeyBehindALocalizedTitle() throws {
        let json = #"""
        {"id":"s1","kind":"tool","phase":"completed","title":"Tâche shell","summary":"ok","icon":"terminal",
         "toolName":"shell_task",
         "phrases":{"title":{"key":"shell_task"},"summary":[{"key":"summary.running","args":{"n":2}}]}}
        """#
        let step = try JSONDecoder().decode(TurnStepSnapshot.self, from: Data(json.utf8))
        XCTAssertEqual(step.titleKey, "shell_task")
        let plain = try JSONDecoder().decode(
            TurnStepSnapshot.self,
            from: Data(#"{"id":"s2","kind":"tool","phase":"completed","title":"x","summary":"","icon":"tool"}"#.utf8)
        )
        XCTAssertNil(plain.titleKey)
    }

    func testRowLabelIsTheRuntimeTitleInAnyLanguage() {
        func step(_ title: String, phase: PresentationPhase = .completed) -> TurnStepSnapshot {
            TurnStepSnapshot(
                id: "s", kind: .tool, phase: phase, title: title, summary: "", subtitle: nil,
                icon: .tool, reasoning: nil, toolCallId: nil, toolName: "invented_tool",
                argsPreview: nil, startedAt: 1, completedAt: nil
            )
        }
        XCTAssertEqual(step("Tâche shell").displayTitle, "Tâche shell")
        XCTAssertEqual(step("  実行中  ", phase: .running).displayTitle, "実行中")
        XCTAssertEqual(step("", phase: .running).displayTitle, String(localized: "Working"))
        XCTAssertEqual(step("", phase: .failed).displayTitle, String(localized: "Action"))
    }

    func testFinishedRowShowsOnlyWhatTheRuntimeSaid() {
        func step(summary: String, subtitle: String? = nil, command: String? = nil, tool: String) -> TurnStepSnapshot {
            TurnStepSnapshot(
                id: "s-\(tool)", kind: .tool, phase: .completed, title: "Clicked", summary: summary,
                subtitle: subtitle, icon: .browser, reasoning: nil, toolCallId: nil, toolName: tool,
                argsPreview: nil, command: command, startedAt: 1, completedAt: 2
            )
        }
        let click = resolveTurnToolRowPolicy(step: step(summary: "Save button", tool: "browser_click"), message: nil)
        XCTAssertEqual(click.collapsedDetail, "Save button")
        // An empty summary shows nothing: no title, no tool name.
        let bare = resolveTurnToolRowPolicy(step: step(summary: "", tool: "browser_click"), message: nil)
        XCTAssertNil(bare.collapsedDetail)
        // A shell row without words shows nothing: its program is the chip, its command the opened body.
        let shell = resolveTurnToolRowPolicy(
            step: step(summary: "", command: "npm test\n  --silent", tool: "shell_exec"), message: nil
        )
        XCTAssertNil(shell.collapsedDetail)
        let running = TurnStepSnapshot(
            id: "s-run", kind: .tool, phase: .running, title: "Running", summary: "", subtitle: nil,
            icon: .terminal, reasoning: nil, toolCallId: nil, toolName: "shell_exec",
            argsPreview: #"{"command":"npm test --silent"}"#, startedAt: 1
        )
        XCTAssertNil(resolveTurnToolRowPolicy(step: running, message: nil).collapsedDetail)
    }

    func testRunningShellStepsRemainSeparateAndPreserveCommandSyntaxAndActions() {
        let first = TurnStepSnapshot(
            id: "shell-1", kind: .tool, phase: .running, title: "Build",
            summary: "Compile", subtitle: "task-1", icon: .terminal, reasoning: nil,
            toolCallId: "shell-call-1", toolName: "shell_task", argsPreview: nil,
            command: "swift build\n  --package-path Mokun", startedAt: 1, completedAt: nil,
            actions: ["compile"]
        )
        let second = TurnStepSnapshot(
            id: "shell-2", kind: .tool, phase: .running, title: "Test",
            summary: "Run tests", subtitle: "task-2", icon: .terminal, reasoning: nil,
            toolCallId: "shell-call-2", toolName: "shell_task", argsPreview: nil,
            command: "swift test", startedAt: 2, completedAt: nil,
            actions: ["test"]
        )

        let running = liveRunningSteps(in: [first, second])
        XCTAssertEqual(running.count, 2)
        let commands = running.map { step -> String? in
            guard case .detail(let body) = resolveTurnToolRowPolicy(step: step, message: nil).expandKind else { return nil }
            return body.output?.command
        }
        XCTAssertEqual(commands, ["$ swift build\n  --package-path Mokun", "$ swift test"])
    }

    func testParallelRunningStepsKeepOneRowEach() {
        func running(_ id: String, _ title: String, tool: String) -> TurnStepSnapshot {
            TurnStepSnapshot(
                id: id, kind: .tool, phase: .running, title: title, summary: "", subtitle: nil,
                icon: .tool, reasoning: nil, toolCallId: id, toolName: tool, argsPreview: nil,
                startedAt: 1, completedAt: nil
            )
        }
        let steps = [
            running("a", "Recherche web", tool: "web_search"),
            running("b", "Recherche web", tool: "web_search"),
            running("c", "Liste", tool: "workspace_ls")
        ]
        XCTAssertEqual(liveRunningSteps(in: steps).map(\.id), ["a", "b", "c"])
        XCTAssertTrue(collapsedHistorySteps(in: steps).isEmpty)
    }

    func testWebSearchCitationsMakeResearchRowExpandable() {
        let step = TurnStepSnapshot(
            id: "s3",
            kind: .tool,
            phase: .completed,
            title: "Searched web",
            summary: "Web search — 2 results",
            subtitle: "Ethel Cain Preacher's Daughter",
            icon: .search,
            reasoning: nil,
            toolCallId: "tc3",
            toolName: "web_search",
            argsPreview: nil,
            startedAt: 0,
            completedAt: 1
        )
        let message = toolMessage(
            id: "m3",
            order: 3,
            toolName: "web_search",
            text: "Web search — 2 results",
            toolCallId: "tc3"
        )
        let cited = StoreMessage(
            id: message.id,
            order: message.order,
            role: message.role,
            text: message.text,
            reasoning: message.reasoning,
            createdAt: message.createdAt,
            agentId: message.agentId,
            toolName: message.toolName,
            toolCallId: message.toolCallId,
            toolCalls: message.toolCalls,
            attachmentPaths: message.attachmentPaths,
            documentAttachments: message.documentAttachments,
            isError: message.isError,
            checkpointRunId: message.checkpointRunId,
            citations: [
                MessageCitation(
                    url: "https://pitchfork.com/reviews/albums/ethel-cain-preachers-daughter/",
                    title: "Preacher's Daughter",
                    publishedAt: nil,
                    snippet: "A gothic Americana epic."
                ),
                MessageCitation(
                    url: "https://en.wikipedia.org/wiki/Preacher%27s_Daughter",
                    title: "Preacher's Daughter — Wikipedia",
                    publishedAt: nil,
                    snippet: nil
                )
            ],
            inlineWidget: message.inlineWidget
        )
        let policy = resolveTurnToolRowPolicy(step: step, message: cited)
        XCTAssertTrue(policy.isExpandable)
        guard case .detail(let sources) = policy.expandKind else { return XCTFail("the cited sources open") }
        XCTAssertEqual(sources.list?.records.map(\.site), ["pitchfork.com", "en.wikipedia.org"])
        XCTAssertEqual(sources.list?.records.first?.snippet, "A gothic Americana epic.")
        XCTAssertEqual(policy.collapsedDetail, "Ethel Cain Preacher's Daughter")
    }

    func testWriteDiffRowUsesLightweightHunkMarkerForExpandability() {
        let diff = """
        --- a/Sources/App.swift
        +++ b/Sources/App.swift
        @@ -1 +1 @@
        -let value = 1
        +let value = 2
        """
        let step = TurnStepSnapshot(
            id: "write-diff", kind: .tool, phase: .completed, title: "Wrote file",
            summary: "Updated App.swift", subtitle: nil, icon: .write, reasoning: nil,
            toolCallId: "write-call", toolName: "workspace_write_file", argsPreview: nil,
            startedAt: 1, completedAt: 2
        )
        let policy = resolveTurnToolRowPolicy(
            step: step,
            message: toolMessage(
                id: "write-message", order: 1, toolName: "workspace_write_file", text: diff,
                toolCallId: "write-call"
            )
        )

        XCTAssertTrue(policy.isExpandable)
        XCTAssertEqual(policy.expandKind, .diff)

        let markerInSource = resolveTurnToolRowPolicy(
            step: step,
            message: toolMessage(
                id: "write-message-text", order: 2, toolName: "workspace_write_file",
                text: "A source comment can contain @@ without being a diff.",
                toolCallId: "write-call"
            )
        )
        if case .diff = markerInSource.expandKind {
            XCTFail("A bare @@ token in source text must not select the diff preview")
        }

        let statsWithoutHydrationSource = TurnStepSnapshot(
            id: "write-stats-only", kind: .tool, phase: .completed, title: "Wrote file",
            summary: "Updated App.swift", subtitle: nil, icon: .write, reasoning: nil,
            toolCallId: "missing-write-call", toolName: "workspace_write_file", argsPreview: nil,
            startedAt: 1, completedAt: 2, additions: 1, deletions: 1
        )
        let statsOnlyPolicy = resolveTurnToolRowPolicy(step: statsWithoutHydrationSource, message: nil)
        if case .diff = statsOnlyPolicy.expandKind {
            XCTFail("Diff stats without a diff or hydratable tool message must not open an empty preview")
        }
    }

    func testResearchFindingsAloneOpenARowAndSurviveCompactDensity() throws {
        let step = finishedToolStep(title: "Researched", summary: "", toolName: "deep_research")
        let message = detailMessage(#"{"findings":["A heap needs layers.","Cedar outlasts pine."]}"#, toolName: "deep_research")
        for density in [ChatToolDensity.standard, .compact] {
            let policy = resolveTurnToolRowPolicy(step: step, message: message, density: density)
            guard case .detail(let detail) = policy.expandKind else { return XCTFail("findings open") }
            XCTAssertEqual(detail.findings, ["A heap needs layers.", "Cedar outlasts pine."])
        }
    }

    func testARunningResearchRowListsTheSourcesItRead() throws {
        let step = try JSONDecoder().decode(TurnStepSnapshot.self, from: Data("""
        {"id":"s","kind":"tool","phase":"running","title":"Researching","summary":"","icon":"web","toolCallId":"c","toolName":"deep_research",
         "actions":["Compost basics — https://www.garden.example/compost","Compost basics — https://www.garden.example/compost","reading notes"]}
        """.utf8))
        let policy = resolveTurnToolRowPolicy(step: step, message: nil)
        guard case .detail(let detail) = policy.expandKind else { return XCTFail("live sources open") }
        XCTAssertEqual(detail.list?.records.map(\.title), ["Compost basics"])
        XCTAssertEqual(detail.list?.records.first?.url, "https://www.garden.example/compost")
        XCTAssertEqual(detail.list?.records.first?.site, "garden.example")
    }

    func testAFetchRowWithoutAListShowsThePageTextDirectly() {
        let step = finishedToolStep(title: "Fetched", summary: "", toolName: "web_fetch")
        let message = detailMessage(#"{"output":{"preview":"A heap needs layers.","truncated":false}}"#, toolName: "web_fetch")
        guard case .detail(let detail) = resolveTurnToolRowPolicy(step: step, message: message).expandKind else {
            return XCTFail("the text opens")
        }
        XCTAssertNil(detail.list)
        XCTAssertNil(detail.rawControlLabel)
        XCTAssertEqual(detail.output?.preview, "A heap needs layers.")
    }

    func testASettledFetchStepWithoutItsMessageStillNamesThePage() throws {
        let step = try JSONDecoder().decode(TurnStepSnapshot.self, from: Data("""
        {"id":"s","kind":"tool","phase":"completed","title":"Fetched","summary":"","icon":"web","toolCallId":"c","toolName":"web_fetch",
         "actions":["URL: https://www.garden.example/compost","URL: httpx://tracker.example/a"]}
        """.utf8))
        guard case .detail(let detail) = resolveTurnToolRowPolicy(step: step, message: nil).expandKind else {
            return XCTFail("the page opens")
        }
        XCTAssertEqual(detail.list?.records.map(\.url), ["https://www.garden.example/compost"])
        XCTAssertEqual(detail.list?.records.first?.title, "garden.example")
    }

    private func finishedToolStep(
        title: String, summary: String, subtitle: String? = nil, targetPath: String? = nil,
        icon: PresentationIcon = .tool, toolName: String
    ) -> TurnStepSnapshot {
        TurnStepSnapshot(
            id: "step-\(toolName)", kind: .tool, phase: .completed, title: title,
            summary: summary, subtitle: subtitle, icon: icon, reasoning: nil,
            toolCallId: "call-\(toolName)", toolName: toolName, argsPreview: nil,
            targetPath: targetPath, startedAt: 1, completedAt: 2
        )
    }

    func testHeaderOnlyReadResultIsNotExpandable() {
        let step = finishedToolStep(
            title: "Read", summary: "plan.txt", targetPath: "notes/plan.txt", icon: .read,
            toolName: "workspace_read"
        )
        let message = toolMessage(
            id: "read-header", order: 1, toolName: "workspace_read",
            text: "→ Read notes/plan.txt (12 lines, 1.2 KB)", toolCallId: "call-workspace_read"
        )
        let policy = resolveTurnToolRowPolicy(step: step, message: message)
        XCTAssertFalse(policy.isExpandable)
        XCTAssertEqual(policy.expandKind, .none)
    }

    func testReadResultTextAloneNeverOpensTheRow() {
        let step = finishedToolStep(
            title: "Read", summary: "plan.txt", targetPath: "notes/plan.txt", icon: .read,
            toolName: "workspace_read"
        )
        let message = toolMessage(
            id: "read-lines", order: 1, toolName: "workspace_read",
            text: "→ Read notes/plan.txt (lines 1-2, 40 B)\n1: alpha\n2: beta",
            toolCallId: "call-workspace_read"
        )
        XCTAssertEqual(resolveTurnToolRowPolicy(step: step, message: message).expandKind, .none)
    }

    func testPicturesOfAnyToolOpenAsADetailBody() {
        for tool in ["workspace_read", "browser_screenshot"] {
            let step = finishedToolStep(title: "Attached", summary: "poster.png", icon: .image, toolName: tool)
            let message = detailMessage(
                #"{"images":["refs/poster.png","/Users/demo/shots/cover.png"]}"#,
                toolName: tool, text: "Attached refs/poster.png for vision"
            )
            let policy = resolveTurnToolRowPolicy(step: step, message: message)
            XCTAssertTrue(policy.isExpandable, tool)
            guard case .detail(let body) = policy.expandKind else { return XCTFail(tool) }
            XCTAssertEqual(body.images, ["refs/poster.png", "/Users/demo/shots/cover.png"])
        }
    }

    func testRawTextAloneNeverOpensARow() {
        let step = finishedToolStep(
            title: "Counted words", summary: "Counted words", subtitle: "src/app", toolName: "count_words"
        )
        for body in ["Counted words…", "42 words in 3 files", "intro.md: 12\nbody.md: 25"] {
            let message = toolMessage(id: "raw", order: 1, toolName: "count_words", text: body, toolCallId: "c")
            let policy = resolveTurnToolRowPolicy(step: step, message: message)
            XCTAssertFalse(policy.isExpandable, body)
            XCTAssertEqual(policy.expandKind, .none, body)
        }
    }

    func testFactsOpenARowAndCompactDensityKeepsOnlyFactsAndFailure() {
        let step = finishedToolStep(title: "Fetched", summary: "", toolName: "web_fetch")
        let message = detailMessage(
            #"{"facts":[{"label":"Title","value":"Demo page"},{"label":"Link","value":"https://example.com/a"}],"output":{"preview":"body","truncated":true},"images":["a.png"]}"#,
            toolName: "web_fetch"
        )
        let standard = resolveTurnToolRowPolicy(step: step, message: message)
        guard case .detail(let full) = standard.expandKind else { return XCTFail("facts must open") }
        XCTAssertEqual(full.facts?.map(\.label), ["Title", "Link"])
        XCTAssertNotNil(full.output)

        let compact = resolveTurnToolRowPolicy(step: step, message: message, density: .compact)
        guard case .detail(let kept) = compact.expandKind else { return XCTFail("compact keeps facts") }
        XCTAssertNil(kept.output)
        XCTAssertNil(kept.images)
        XCTAssertEqual(kept.facts?.count, 2)

        let picturesOnly = detailMessage(#"{"images":["a.png"]}"#, toolName: "web_fetch")
        XCTAssertEqual(
            resolveTurnToolRowPolicy(step: step, message: picturesOnly, density: .compact).expandKind, .none
        )
    }

    func testFailureBodyOpensOnlyWhenItAddsToTheRowReason() {
        let step = TurnStepSnapshot(
            id: "f1", kind: .tool, phase: .failed, title: "Fetched page", summary: "", subtitle: nil,
            icon: .web, reasoning: nil, toolCallId: "tc", toolName: "web_fetch", argsPreview: nil,
            startedAt: 0, completedAt: 1
        )
        let opens = resolveTurnToolRowPolicy(
            step: step,
            message: detailMessage(
                #"{"failure":"The page refused the request.\nIt answered with a login wall for every path we tried.","failureTruncated":true}"#,
                toolName: "web_fetch", text: "", isError: true
            )
        )
        XCTAssertEqual(opens.collapsedDetail, "The page refused the request.")
        guard case .detail(let body) = opens.expandKind else { return XCTFail("long failure must open") }
        XCTAssertEqual(body.failureTruncated, true)

        let short = resolveTurnToolRowPolicy(
            step: step,
            message: detailMessage(#"{"failure":"The page refused the request."}"#, toolName: "web_fetch", text: "", isError: true)
        )
        XCTAssertEqual(short.expandKind, .none)
    }

    func testStepDetailDecodesTheWireAndIgnoresPhraseFields() throws {
        let json = #"""
        {"facts":[{"label":"Status","value":"200","labelPhrase":{"key":"fact.status"}}],
         "output":{"preview":"ok","truncated":false,"command":"echo ok","exitCode":0},
         "failure":"x","failureTruncated":false,"images":["a.png"]}
        """#
        let detail = try JSONDecoder().decode(StepDetail.self, from: Data(json.utf8))
        XCTAssertEqual(detail.facts, [StepDetailFact(label: "Status", value: "200")])
        XCTAssertEqual(detail.output, StepDetailOutput(preview: "ok", truncated: false, command: "echo ok", exitCode: 0))
        XCTAssertEqual(detail.images, ["a.png"])
        XCTAssertNil(try JSONDecoder().decode(StepDetail.self, from: Data("{}".utf8)).output)
    }

    func testDiffPreviewCacheKeyTracksIdentityAndDeferredPayloadChanges() {
        let original = TurnToolDiffPreviewCacheKey(
            stepID: "step-1",
            messageID: "message-1",
            toolName: "workspace_write_file",
            text: "short summary",
            structuredDiff: nil,
            isEligible: true
        )
        let unchanged = TurnToolDiffPreviewCacheKey(
            stepID: "step-1",
            messageID: "message-1",
            toolName: "workspace_write_file",
            text: "short summary",
            structuredDiff: nil,
            isEligible: true
        )
        let hydrated = TurnToolDiffPreviewCacheKey(
            stepID: "step-1",
            messageID: "message-1",
            toolName: "workspace_write_file",
            text: "full hydrated output",
            structuredDiff: "@@ -1 +1 @@\n-old\n+new",
            isEligible: true
        )
        let otherTool = TurnToolDiffPreviewCacheKey(
            stepID: "step-2",
            messageID: "message-2",
            toolName: "other_write_tool",
            text: "short summary",
            structuredDiff: nil,
            isEligible: true
        )
        let compactDensity = TurnToolDiffPreviewCacheKey(
            stepID: "step-1",
            messageID: "message-1",
            toolName: "workspace_write_file",
            text: "short summary",
            structuredDiff: nil,
            isEligible: false
        )

        XCTAssertEqual(original, unchanged)
        XCTAssertNotEqual(original, hydrated)
        XCTAssertNotEqual(original, otherTool)
        XCTAssertNotEqual(original, compactDensity)
    }

    private func detailMessage(
        _ detailJSON: String, toolName: String, text: String = "", isError: Bool? = nil
    ) -> StoreMessage {
        var message = toolMessage(
            id: "detail-\(toolName)", order: 1, toolName: toolName, text: text,
            isError: isError, toolCallId: "call-\(toolName)"
        )
        let head = #"{"kind":"tool","phase":"completed","title":"Ran","summary":"","icon":"tool","detail":"#
        let wire = head + detailJSON + "}"
        message.presentation = try? JSONDecoder().decode(MessagePresentation.self, from: Data(wire.utf8))
        return message
    }

    private func toolMessage(
        id: String,
        order: Int,
        toolName: String,
        text: String,
        isError: Bool? = nil,
        toolCallId: String? = nil
    ) -> StoreMessage {
        StoreMessage(
            id: id,
            order: order,
            role: .tool,
            text: text,
            reasoning: nil,
            createdAt: 1_700_000_000 + Double(order),
            agentId: nil,
            toolName: toolName,
            toolCallId: toolCallId,
            toolCalls: nil,
            attachmentPaths: nil,
            documentAttachments: nil,
            isError: isError,
            checkpointRunId: nil,
            citations: nil,
            inlineWidget: nil
        )
    }
}

/// Client half of `contracts/mcp-app-wire.json` (runtime
/// `mcp/mcp-app-wire-contract.test.ts`): the MCP App binding on a tool
/// message and its rail step decodes through the app's real decoders.
final class McpAppWireContractTests: XCTestCase {
    private func payload(_ key: String) throws -> Data {
        var root = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()  // MokunTests
            .deletingLastPathComponent()  // swift-gui
            .deletingLastPathComponent()  // packages
            .deletingLastPathComponent()  // repo root
        root.appendPathComponent("contracts/mcp-app-wire.json")
        let json = try XCTUnwrap(
            JSONSerialization.jsonObject(with: Data(contentsOf: root)) as? [String: Any]
        )
        return try JSONSerialization.data(withJSONObject: XCTUnwrap(json[key]))
    }

    func testToolMessageAndStepCarryTheBinding() throws {
        let expected = McpAppBinding(serverId: "weather", toolName: "show_weather", resourceUri: "ui://weather/view")
        let message = try JSONDecoder().decode(StoreMessage.self, from: payload("toolMessage"))
        XCTAssertEqual(message.presentation?.mcpApp, expected)
        let step = try JSONDecoder().decode(TurnStepSnapshot.self, from: payload("turnStep"))
        XCTAssertEqual(step.mcpApp, expected)
        XCTAssertEqual(step.toolCallId, "call-weather-1")
    }

    func testStepsWithoutAViewStillDecode() throws {
        let json = #"{"id":"s","kind":"tool","phase":"completed","title":"t","summary":"s","icon":"mcp"}"#
        let step = try JSONDecoder().decode(TurnStepSnapshot.self, from: Data(json.utf8))
        XCTAssertNil(step.mcpApp)
    }

    func testInlinePolicyClampsHeightAndOpensOnlyWebLinks() {
        XCTAssertEqual(McpAppInlinePolicy.clampedHeight(10), McpAppInlinePolicy.minHeight)
        XCTAssertEqual(McpAppInlinePolicy.clampedHeight(320), 320)
        XCTAssertEqual(McpAppInlinePolicy.clampedHeight(99_999), McpAppInlinePolicy.maxHeight)
        XCTAssertEqual(McpAppInlinePolicy.clampedHeight(.nan), McpAppInlinePolicy.initialHeight)
        XCTAssertNotNil(McpAppInlinePolicy.externalLink("https://example.com/a"))
        XCTAssertNil(McpAppInlinePolicy.externalLink("file:///etc/passwd"))
        XCTAssertNil(McpAppInlinePolicy.externalLink("javascript:alert(1)"))
    }
}

final class StepDetailBodyPolicyTests: XCTestCase {
    private func policy(toolName: String, detailJSON: String, text: String = "x") throws -> TurnToolRowPolicy {
        let step = try JSONDecoder().decode(TurnStepSnapshot.self, from: Data("""
        {"id":"s","kind":"tool","phase":"completed","title":"Done","summary":"Done","icon":"web","toolCallId":"c","toolName":"\(toolName)"}
        """.utf8))
        let message = try JSONDecoder().decode(StoreMessage.self, from: Data("""
        {"id":"m","order":1,"role":"tool","text":\(String(data: try JSONEncoder().encode(text), encoding: .utf8)!),"createdAt":1,"toolName":"\(toolName)","toolCallId":"c",
         "presentation":{"kind":"tool","phase":"completed","title":"Done","summary":"Done","icon":"web","detail":\(detailJSON)}}
        """.utf8))
        return resolveTurnToolRowPolicy(step: step, message: message)
    }

    func testSearchHitsOpenAsTheDetailListBehindItsRawControl() throws {
        let policy = try policy(toolName: "web_search", detailJSON: """
        {"list":{"records":[{"title":"Compost","fields":[{"label":"URL","value":"https://garden.example/c"}]}],"rawLabel":"Show raw output"},
         "output":{"preview":"[]","truncated":false}}
        """)
        guard case .detail(let detail) = policy.expandKind else { return XCTFail("the list opens") }
        XCTAssertEqual(detail.rawControlLabel, "Show raw output")
    }

    func testReadBodyIsTheOutputShownDirectly() throws {
        let policy = try policy(toolName: "workspace_read", detailJSON: """
        {"output":{"preview":"1: alpha\\n2: beta","truncated":false}}
        """, text: "→ Read notes.txt (2 lines)\n1: alpha\n2: beta")
        guard case .detail(let detail) = policy.expandKind else { return XCTFail("the output opens") }
        XCTAssertNil(detail.rawControlLabel)
        XCTAssertEqual(detail.output?.preview, "1: alpha\n2: beta")
    }

    func testOutputWithItsOwnLabelIsBehindTheControlWithoutAList() throws {
        let policy = try policy(toolName: "browser", detailJSON: """
        {"facts":[{"label":"Clicks","value":"4"}],"output":{"preview":"{}","truncated":false,"rawLabel":"Show raw output"}}
        """)
        guard case .detail(let detail) = policy.expandKind else { return XCTFail("the facts open") }
        XCTAssertEqual(detail.rawControlLabel, "Show raw output")
    }

    func testAFetchedPageDecodesItsExcerptAndTheListedAddressIsNoFactAgain() throws {
        let policy = try policy(toolName: "web_fetch", detailJSON: """
        {"facts":[{"label":"URL","value":"https://garden.example/compost"},{"label":"Pages","value":"1"}],
         "list":{"records":[{"title":"Compost basics","url":"https://garden.example/compost","site":"garden.example","snippet":"Layer green and brown."}],"rawLabel":"Show raw output"}}
        """)
        guard case .detail(let detail) = policy.expandKind else { return XCTFail("the page opens") }
        XCTAssertEqual(detail.list?.records.first?.snippet, "Layer green and brown.")
        XCTAssertEqual(detail.unlistedFacts.map(\.label), ["Pages"])
        XCTAssertEqual(String(try XCTUnwrap(detail.list?.records.first).titleText.characters), "Compost basics · garden.example")
    }

    func testAFailedPageKeepsItsReasonAndATitlelessOneDoesNotRepeatItsSite() throws {
        let record = try JSONDecoder().decode(StepDetailRecord.self, from: Data("""
        {"title":"https://garden.example/soil","url":"https://garden.example/soil","site":"garden.example","fields":[{"label":"Reason","value":"HTTP 503"}]}
        """.utf8))
        XCTAssertEqual(record.fields?.map(\.value), ["HTTP 503"])
        XCTAssertEqual(String(record.titleText.characters), "https://garden.example/soil")
        let collected = StepDetailRecord(
            title: "Raised beds", fields: [.init(label: "URL", value: "https://garden.example/beds")],
            url: "https://garden.example/beds", site: "garden.example"
        )
        XCTAssertEqual(String(collected.titleText.characters), "Raised beds", "the address below already names the site")
    }
}
