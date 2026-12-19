import AppKit
import SwiftUI
import XCTest
import MokunGUIKit

@testable import Mokun

final class TurnRailRowsTests: XCTestCase {
    func testHeaderClockTicksOnlyWhileAThoughtRuns() {
        let start = Date(timeIntervalSince1970: 1_000)
        let ticking = Array(TurnHeaderClock(ticking: true).entries(from: start, mode: .normal).prefix(3))
        XCTAssertEqual(ticking, [start, start + 1, start + 2])
        XCTAssertEqual(Array(TurnHeaderClock(ticking: false).entries(from: start, mode: .normal)), [start])
    }

    private func edit(_ id: String, call: String, adds: Int, diff: String, action: String) -> TurnStepSnapshot {
        var step = TurnStepSnapshot(
            id: id, kind: .tool, phase: .completed, title: "Edited notes.md", summary: "", subtitle: nil,
            icon: .write, reasoning: nil, toolCallId: call, toolName: "workspace_edit", argsPreview: nil,
            startedAt: 1
        )
        step.targetPath = "/work/notes.md"
        step.additions = adds
        step.diff = diff
        step.actions = [action]
        return step
    }

    private func thought(_ id: String, _ text: String) -> TurnStepSnapshot {
        TurnStepSnapshot(
            id: id, kind: .thinking, phase: .completed, title: "Thought", summary: text, subtitle: nil,
            icon: .tool, reasoning: text, toolCallId: nil, toolName: nil, argsPreview: nil,
            startedAt: 1, completedAt: 2, thinkingDurationMs: 1_000
        )
    }

    func testMergedRowTakesDetailFromTheLatestStepItStandsFor() throws {
        let rows = RailDisplay.project([
            edit("a", call: "c1", adds: 2, diff: "+first", action: "wrote first"),
            edit("b", call: "c2", adds: 3, diff: "+second", action: "wrote second"),
        ], live: false).rows
        XCTAssertEqual(rows.count, 1)
        let row = try XCTUnwrap(rows.first)
        XCTAssertEqual(row.id, "a")
        XCTAssertEqual(row.step.id, "a")
        XCTAssertEqual(row.step.toolCallId, "c2")
        XCTAssertEqual(row.step.additions, 5)
        XCTAssertEqual(row.step.diff, "+second")
        XCTAssertEqual(row.step.actions, ["wrote second"])
    }

    func testUnmergedRowKeepsItsOwnStepAndDetail() throws {
        let step = edit("a", call: "c1", adds: 2, diff: "+first", action: "wrote first")
        let row = try XCTUnwrap(RailDisplay.project([step], live: false).rows.first)
        XCTAssertEqual(row.step, step)
        XCTAssertNil(row.mergedDetail)
    }

    func testThoughtAttachesToTheNextToolAsText() throws {
        let rows = RailDisplay.project([
            thought("th1", "check the bed layout"),
            edit("a", call: "c1", adds: 1, diff: "+x", action: "wrote"),
        ], live: false).rows
        XCTAssertEqual(rows.count, 1)
        XCTAssertEqual(rows[0].thoughts, ["check the bed layout"])
    }

    func testTrailingThoughtsBecomeOneThoughtRow() throws {
        let rows = RailDisplay.project([
            edit("a", call: "c1", adds: 1, diff: "+x", action: "wrote"),
            thought("th1", "first idea"),
            thought("th2", "second idea"),
        ], live: false).rows
        XCTAssertEqual(rows.map(\.id), ["a", "th1"])
        XCTAssertEqual(rows[1].step.kind, .thinking)
        XCTAssertTrue(rows[1].thoughts.isEmpty)
    }

    func testLiveWindowFoldsEarlierRows() {
        let steps = (1...6).map { edit("e\($0)", call: "c\($0)", adds: 1, diff: "+x", action: "w") }
            .enumerated().map { index, step in
                // Distinct titles keep every step its own row.
                TurnStepSnapshot(
                    id: step.id, kind: .tool, phase: .completed, title: "Step \(index)", summary: "",
                    subtitle: nil, icon: .tool, reasoning: nil, toolCallId: step.toolCallId, toolName: nil,
                    argsPreview: nil, startedAt: 1
                )
            }
        let live = RailDisplay.project(steps, live: true)
        XCTAssertEqual(live.foldedSteps, 2)
        XCTAssertEqual(live.visibleRows(revealingAll: false).map(\.id), ["e3", "e4", "e5", "e6"])
        XCTAssertEqual(live.visibleRows(revealingAll: true).count, 6)
        XCTAssertEqual(RailDisplay.project(steps, live: false).foldedSteps, 0)
    }

    func testMergedRowKeepsEveryMemberForItsExpandBody() throws {
        let row = try XCTUnwrap(RailDisplay.project([
            edit("a", call: "c1", adds: 2, diff: "+first", action: "wrote first"),
            edit("b", call: "c2", adds: 3, diff: "+second", action: "wrote second"),
        ], live: false).rows.first)
        XCTAssertEqual(row.members.map(\.toolCallId), ["c1", "c2"])
        XCTAssertEqual(row.members.map(\.diff), ["+first", "+second"])
    }

    func testThoughtBeforeARunningToolRidesOnItsPulseNotOnARow() {
        let running = TurnStepSnapshot(
            id: "b", kind: .tool, phase: .running, title: "Ran a command", summary: "", subtitle: nil,
            icon: .terminal, reasoning: nil, toolCallId: "c2", toolName: "shell_run", argsPreview: nil,
            startedAt: 3
        )
        let projection = RailDisplay.project([
            edit("a", call: "c1", adds: 1, diff: "+x", action: "wrote"),
            thought("th1", "run the tests"),
            running,
        ], live: true)
        XCTAssertEqual(projection.rows.map(\.id), ["a"])
        XCTAssertEqual(projection.pulses.map(\.id), ["b"])
        XCTAssertEqual(projection.pulses.first?.thoughts, ["run the tests"])
    }
}

final class LiveThoughtViewportTests: XCTestCase {
    func testWindowIsBoundedHoweverLongTheThoughtGets() {
        let paragraph = String(repeating: "Check the claim against the source. ", count: 12) + "\n\n"
        let thought = String(repeating: paragraph, count: 60)
        let window = LiveThoughtViewport.window(of: thought)
        XCTAssertNotNil(window)
        XCTAssertLessThanOrEqual(window?.count ?? .max, LiveThoughtViewport.windowCharacters)
        XCTAssertTrue(thought.hasSuffix(window.map { String($0.suffix(40)) } ?? "?"))
    }

    func testShortThoughtIsKeptWholeAndBlankIsDropped() {
        XCTAssertEqual(LiveThoughtViewport.window(of: "Plan the answer."), "Plan the answer.")
        XCTAssertNil(LiveThoughtViewport.window(of: " \n "))
        XCTAssertNil(LiveThoughtViewport.window(of: nil))
    }

    func testTheWindowHoldsTwelveLinesAndFadesTheFirst() {
        XCTAssertEqual(LiveThoughtViewport.visibleLines, 12)
        XCTAssertEqual(LiveThoughtViewport.fadeFraction, 1 / 12, accuracy: 0.0001)
        XCTAssertGreaterThanOrEqual(LiveThoughtViewport.windowCharacters, Int(LiveThoughtViewport.visibleLines) * 130 * 3)
    }

    @MainActor
    func testFoldRemembersTheUsersClickPerBeat() {
        let id = "beat-fold-test"
        XCTAssertNil(TurnBeatThoughtFold.choice(for: id))
        TurnBeatThoughtFold.remember(true, for: id)
        XCTAssertEqual(TurnBeatThoughtFold.choice(for: id), true)
        TurnBeatThoughtFold.remember(false, for: id)
        XCTAssertEqual(TurnBeatThoughtFold.choice(for: id), false)
    }

    func testThoughtModeFollowsStreamingDensityAndTheUsersClick() {
        func mode(_ choice: Bool?, _ density: ChatToolDensity, windowed: Bool = false) -> TurnThoughtMode {
            .resolve(choice: choice, density: density, windowed: windowed)
        }
        XCTAssertEqual(mode(nil, .standard, windowed: true), .window)
        XCTAssertEqual(mode(nil, .standard), .tail)
        XCTAssertEqual(mode(nil, .detailed), .full)
        XCTAssertEqual(mode(nil, .compact, windowed: true), .hidden)
        // A click always wins: whole when opened, the automatic mode when sent back.
        XCTAssertEqual(mode(true, .compact), .full)
        XCTAssertEqual(mode(true, .standard, windowed: true), .full)
        XCTAssertEqual(mode(false, .detailed, windowed: true), .window)
        XCTAssertEqual(mode(false, .detailed), .tail)
        XCTAssertEqual(mode(false, .compact), .hidden)
        XCTAssertTrue(TurnThoughtMode.tail.clickedChoice)
        XCTAssertFalse(TurnThoughtMode.full.clickedChoice)
    }

    func testTheTailAndTheWindowHoldTheirLines() {
        XCTAssertEqual(TurnThoughtMode.windowLines, 8)
        XCTAssertEqual(TurnThoughtMode.tailLines, 2)
        XCTAssertEqual(LiveThoughtViewport.fadeFraction(lines: TurnThoughtMode.tailLines), 0.5, accuracy: 0.0001)
        XCTAssertLessThan(
            LiveThoughtViewport.maxHeight(fontSize: 13, lines: TurnThoughtMode.tailLines),
            LiveThoughtViewport.maxHeight(fontSize: 13, lines: TurnThoughtMode.windowLines)
        )
    }

    func testHeightCapScalesWithTheChatFontAndStaysFinite() {
        let small = LiveThoughtViewport.maxHeight(fontSize: 13)
        let large = LiveThoughtViewport.maxHeight(fontSize: 18)
        XCTAssertGreaterThan(large, small)
        XCTAssertLessThan(large, 400)
    }
}

final class TurnRailRowFactsTests: XCTestCase {
    private func shell(_ id: String, program: String?, outcome: String? = nil) -> TurnStepSnapshot {
        var step = TurnStepSnapshot(
            id: id, kind: .tool, phase: .completed, title: "Ran a command", summary: "", subtitle: nil,
            icon: .terminal, reasoning: nil, toolCallId: id, toolName: "shell_exec", argsPreview: nil,
            startedAt: 1, completedAt: 2
        )
        step.program = program
        step.outcome = outcome
        return step
    }

    func testOutcomeAndProgramDecodeFromTheWire() throws {
        let wire = """
        {"id":"s1","kind":"tool","phase":"completed","title":"Ran","summary":"","icon":"terminal",
         "outcome":"5 of 6 passed","program":"pytest"}
        """
        let step = try JSONDecoder().decode(TurnStepSnapshot.self, from: Data(wire.utf8))
        XCTAssertEqual(step.outcome, "5 of 6 passed")
        XCTAssertEqual(step.program, "pytest")
        XCTAssertEqual(step.withReasoning("x").program, "pytest")
        XCTAssertEqual(step.applyingRailStep(step.asRailStep).outcome, "5 of 6 passed")
    }

    func testHydrationKeepsWhatTheLightWireCarried() {
        let light = shell("a", program: "npm", outcome: "12 passed")
        var heavy = shell("a", program: nil)
        heavy.command = "npm test"
        let merged = mergeHydratedTurnSteps(light: [light], heavy: [heavy])
        XCTAssertEqual(merged.first?.program, "npm")
        XCTAssertEqual(merged.first?.outcome, "12 passed")
    }

    func testRowFactsRouteTheSnapshotThroughTheSharedRule() {
        let same = [shell("a", program: "npm"), shell("b", program: "npm")]
        let merged = TurnRailRowFacts.resolve(step: same[1], members: same, title: "Ran a command", detail: nil, running: false)
        XCTAssertEqual(merged.programs, ["npm"])
        let mixed = ["npm", "git", "npm", "ls", "ioreg"].enumerated().map { shell("m\($0.offset)", program: $0.element) }
        let chips = TurnRailRowFacts.resolve(step: mixed[0], members: mixed, title: "Ran a command", detail: nil, running: false)
        XCTAssertEqual(chips.programs, ["npm", "git", "ls"])
        XCTAssertEqual(chips.morePrograms, 1)
        XCTAssertNil(chips.outcome)
        let none = TurnRailRowFacts.resolve(step: shell("n", program: nil), members: [], title: "Ran", detail: nil, running: false)
        XCTAssertTrue(none.programs.isEmpty)
    }

    func testOutcomeShowsOnlyOnFinishedSingleRowsThatDoNotRepeatTheDetail() {
        let step = shell("a", program: "pytest", outcome: "5 of 6 passed")
        func facts(_ step: TurnStepSnapshot, detail: String? = nil, running: Bool = false) -> RailRowFacts {
            TurnRailRowFacts.resolve(step: step, members: [], title: "Ran a command", detail: detail, running: running)
        }
        XCTAssertEqual(facts(step).outcome, "5 of 6 passed")
        XCTAssertNil(facts(step, running: true).outcome)
        XCTAssertNil(facts(step, detail: "5 of 6 PASSED").outcome)
        let failed = TurnStepSnapshot(
            id: "f", kind: .tool, phase: .failed, title: "Ran", summary: "", subtitle: nil, icon: .terminal,
            reasoning: nil, toolCallId: nil, toolName: "shell_exec", argsPreview: nil, startedAt: 1,
            outcome: "exit 1"
        )
        XCTAssertNil(facts(failed).outcome)
        let two = [step, shell("b", program: "pytest", outcome: "exit 1")]
        XCTAssertNil(TurnRailRowFacts.resolve(step: step, members: two, title: "Ran", detail: nil, running: false).outcome)
    }

    func testPathsAndHostsReadInMonospace() {
        var read = shell("r", program: nil)
        XCTAssertFalse(TurnRailRowFacts.detailIsMonospace("a quick note", step: read, members: []))
        XCTAssertTrue(TurnRailRowFacts.detailIsMonospace("example.org/docs", step: read, members: []))
        XCTAssertTrue(TurnRailRowFacts.detailIsMonospace("https://example.org/a b", step: read, members: []) == false)
        XCTAssertTrue(TurnRailRowFacts.detailIsMonospace("https://example.org/a", step: read, members: []))
        read.targetPath = "/work/notes.md"
        XCTAssertTrue(TurnRailRowFacts.detailIsMonospace("notes.md", step: read, members: []))
    }

    func testLiveWindowTextIsPlain() {
        let streamed = "## Plan\n**Check** the `seed` list\n1. read it"
        XCTAssertEqual(LiveThoughtViewport.plainText(streamed), "Plan\nCheck the seed list\n1. read it")
        XCTAssertEqual(LiveThoughtViewport.visibleLines, 12)
    }

    func testRunningShellRowNamesNoCommand() {
        var running = shell("r", program: "npm")
        running = TurnStepSnapshot(
            id: "r", kind: .tool, phase: .running, title: "Running", summary: "", subtitle: nil,
            icon: .terminal, reasoning: nil, toolCallId: "r", toolName: "shell_exec",
            argsPreview: #"{"command":"npm run build"}"#, startedAt: 1, program: "npm"
        )
        XCTAssertNil(resolveTurnToolRowPolicy(step: running, message: nil).collapsedDetail)
    }
}

final class ComposerPlanNextTests: XCTestCase {
    private func todos(_ statuses: [String]) -> [TodoItem] {
        statuses.enumerated().map { TodoItem(id: "t\($0.offset)", content: "Step \($0.offset)", status: $0.element) }
    }

    func testRailThatShowsTheItemInPlayMakesTheLineNameWhatFollows() {
        let plan = todos(["completed", "in_progress", "pending", "pending"])
        let railed = ComposerPlanSummary(todos: plan, isGenerating: true, railTodoId: "t1")
        XCTAssertTrue(railed.railShowsCurrent)
        XCTAssertEqual(railed.next, "Step 2")
        let unrailed = ComposerPlanSummary(todos: plan, isGenerating: true, railTodoId: nil)
        XCTAssertFalse(unrailed.railShowsCurrent)
        XCTAssertEqual(unrailed.current, "Step 1")
        let other = ComposerPlanSummary(todos: plan, isGenerating: true, railTodoId: "t0")
        XCTAssertFalse(other.railShowsCurrent)
    }

    func testNothingFollowsTheLastItem() {
        let last = ComposerPlanSummary(
            todos: todos(["completed", "in_progress"]), isGenerating: true, railTodoId: "t1"
        )
        XCTAssertTrue(last.railShowsCurrent)
        XCTAssertNil(last.next)
    }
}

/// Opt-in render of an open live group and a folded settled one with invented steps
/// (`TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR=<dir>`; skipped otherwise).
@MainActor
final class TurnRailVisualSnapshotTests: XCTestCase {
    private func tool(
        _ id: String, _ title: String, icon: PresentationIcon, name: String, subtitle: String? = nil,
        path: String? = nil, program: String? = nil, outcome: String? = nil, running: Bool = false
    ) -> TurnStepSnapshot {
        var step = TurnStepSnapshot(
            id: id, kind: .tool, phase: running ? .running : .completed, title: title, summary: "",
            subtitle: subtitle, icon: icon, reasoning: nil, toolCallId: id, toolName: name, argsPreview: nil,
            targetPath: path, startedAt: 1_000, completedAt: running ? nil : 5_000
        )
        step.program = program
        step.outcome = outcome
        return step
    }

    /// The runtime's own wording: a plain verb as the title, the target as the detail, a described
    /// shell step keeps its description, a zero exit has no outcome.
    private func steps(live: Bool, limit: Int = 6) -> [TurnStepSnapshot] {
        var list = [
            tool("a1", "Searched web", icon: .search, name: "web_search", subtitle: "seed catalog 2026", outcome: "8 results"),
            tool("a2", "Lists the seed folder", icon: .terminal, name: "shell_exec", program: "ls"),
            tool("a3", "Read", icon: .read, name: "workspace_read", subtitle: "inventory.csv", path: "/work/inventory.csv"),
            tool("a4", "Fetched", icon: .web, name: "web_fetch", subtitle: "example.org/seeds"),
            tool("a5", "Counts the rows", icon: .terminal, name: "shell_exec", program: "python3"),
            tool("a6", "Runs the planner tests", icon: .terminal, name: "shell_exec", program: "pytest", outcome: "5 of 6 passed")
        ]
        list = Array(list.prefix(limit))
        if live {
            list.append(TurnStepSnapshot(
                id: "th", kind: .thinking, phase: .running, title: "Thinking", summary: "", subtitle: nil, icon: .tool,
                reasoning: "## Plan\nThe catalog lists nine varieties.\n1. Compare the counts with the packets on hand\n2. **Flag** the gaps for tomorrow\nThen I will write the summary for the inventory sheet and check the totals once more against the folder.",
                toolCallId: nil, toolName: nil, argsPreview: nil,
                startedAt: Date().timeIntervalSince1970 * 1000 - 132_000
            ))
        }
        return list
    }

    private func group(live: Bool, limit: Int = 6) -> TurnGroup {
        TurnGroup(
            id: live ? "g_live" : "g_done", stepIds: steps(live: live, limit: limit).map(\.id), collapses: true,
            headlineText: "Check the seed inventory",
            chips: live
                ? [.init(key: "collapse.thinking", text: "Thinking…"), .init(key: "explore.searches", text: "1 search"), .init(key: "explore.commands", text: "3 commands")]
                : [.init(key: "collapse.worked", text: "Worked 3m 40s"), .init(key: "explore.searches", text: "1 search"), .init(key: "explore.commands", text: "3 commands")],
            todo: .init(id: "t1", content: "Check the seed inventory")
        )
    }

    private func render(_ view: some View, name: String, dir: URL, scheme: ColorScheme, height: CGFloat) async throws {
        let appearance = NSAppearance(named: scheme == .dark ? .darkAqua : .aqua)
        let host = NSHostingView(rootView: AnyView(
            view.fixedSize(horizontal: false, vertical: true).padding(20).frame(width: 720, height: height, alignment: .topLeading)
                .background(MokunTheme.windowBackground)
                .environment(\.colorScheme, scheme)
        ))
        host.appearance = appearance
        host.frame = NSRect(x: 0, y: 0, width: 720, height: height)
        let window = NSWindow(contentRect: host.frame, styleMask: [.borderless], backing: .buffered, defer: false)
        window.appearance = appearance
        window.contentView = host
        host.layoutSubtreeIfNeeded()
        try await Task.sleep(for: .milliseconds(600))
        host.layoutSubtreeIfNeeded()
        host.display()
        let rep = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
        host.cacheDisplay(in: host.bounds, to: rep)
        try XCTUnwrap(rep.representation(using: .png, properties: [:]))
            .write(to: dir.appendingPathComponent("mac-rail-\(name)-\(scheme == .dark ? "dark" : "light").png"))
        window.orderOut(nil)
    }

    func testRenderLiveOpenAndSettledFolded() async throws {
        guard let path = ProcessInfo.processInfo.environment["MOKUN_VISUAL_SNAPSHOT_DIR"], !path.isEmpty else {
            throw XCTSkip("Set TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR to render the rail")
        }
        let dir = URL(fileURLWithPath: path, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        TurnGroupExpansion.remember(true, for: "a1", groupIsLive: true)
        TurnGroupExpansion.remember(false, for: "c1", groupIsLive: true)
        for scheme in [ColorScheme.light, .dark] {
            let live = TurnCollapsedExploreGroup(groupId: "a1", steps: steps(live: true), group: group(live: true), isLiveTrailingGroup: true)
            try await render(live, name: "live-open", dir: dir, scheme: scheme, height: 430)
            // Three rows are all visible: no folded rows, so no chips line under the header.
            let few = TurnCollapsedExploreGroup(groupId: "d1", steps: steps(live: true, limit: 3), group: group(live: true, limit: 3), isLiveTrailingGroup: true)
            TurnGroupExpansion.remember(true, for: "d1", groupIsLive: true)
            try await render(few, name: "live-open-all-rows", dir: dir, scheme: scheme, height: 300)
            let shut = TurnCollapsedExploreGroup(groupId: "b1", steps: steps(live: false), group: group(live: false), isLiveTrailingGroup: false)
            try await render(shut, name: "settled-folded", dir: dir, scheme: scheme, height: 90)
            TurnGroupExpansion.remember(true, for: "b1", groupIsLive: false)
            try await render(shut, name: "settled-open", dir: dir, scheme: scheme, height: 360)
            TurnGroupExpansion.remember(false, for: "b1", groupIsLive: false)
            let liveShut = TurnCollapsedExploreGroup(groupId: "c1", steps: steps(live: true), group: group(live: true), isLiveTrailingGroup: true)
            try await render(liveShut, name: "live-folded", dir: dir, scheme: scheme, height: 90)
        }
    }

    /// Opened shell rows: a wrapped command with short output, a long script that failed, a one-liner.
    private func commandRows() throws -> some View {
        let rows: [(step: TurnStepSnapshot, output: StepDetailOutput)] = [
            (tool("s1", "Check whether the leaf model can be downloaded", icon: .terminal, name: "shell_exec", program: "curl"),
             .init(
                preview: "HTTP/2 403\ncontent-type: text/plain\n\n---\nhttps://registry.example.org/@garden/seed-tools/-/seed-tools-1.4.0.tgz",
                truncated: false,
                command: "curl -sIL --max-time 20 https://storage.example.org/garden-models/leaf_landmarker/float16/1/leaf_landmarker.task | head -12; echo '---'; npm view @garden/seed-tools dist.tarball 2>&1 | tail -2"
             )),
            (tool("s2", "Counts the packets per bed", icon: .terminal, name: "shell_exec", program: "python3"),
             .init(
                preview: (1...9).map { "bed \($0): 12 packets, 3 missing" }.joined(separator: "\n"), truncated: true,
                command: "python3 - <<'PY'\n" + (1...12).map { "print('bed', \($0), count(\($0)))" }.joined(separator: "\n") + "\nPY",
                exitCode: 2
             )),
            (tool("s3", "Lists the beds folder", icon: .terminal, name: "shell_exec", program: "ls"),
             .init(preview: "north\nsouth", truncated: false, command: "ls planner/beds"))
        ]
        let messages = try rows.map { row in
            let output = String(decoding: try JSONEncoder().encode(row.output), as: UTF8.self)
            return try JSONDecoder().decode(StoreMessage.self, from: Data("""
            {"id":"m-\(row.step.id)","order":1,"role":"tool","text":"","createdAt":1000,"toolName":"shell_exec","toolCallId":"\(row.step.id)",
             "presentation":{"kind":"tool","phase":"completed","title":"","summary":"","icon":"terminal","detail":{"output":\(output)}}}
            """.utf8))
        }
        let beats = RailBeatsDisplay.project(rows.map(\.step), live: false).beats
        return VStack(alignment: .leading, spacing: 10) {
            ForEach(beats) { TurnBeatView(beat: $0, windowed: false) }
        }
        .environment(\.chatToolMessageIndex, ChatToolMessageIndex.build(from: messages))
        .environment(\.railBodies, RailBodies(generation: 1, open: true))
    }

    func testRenderOpenedCommands() async throws {
        guard let path = ProcessInfo.processInfo.environment["MOKUN_VISUAL_SNAPSHOT_DIR"], !path.isEmpty else {
            throw XCTSkip("Set TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR to render the rail")
        }
        let dir = URL(fileURLWithPath: path, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        for scheme in [ColorScheme.light, .dark] {
            try await render(try commandRows(), name: "commands", dir: dir, scheme: scheme, height: 720)
        }
    }
}
