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

    private func call(
        _ id: String, title: String, subtitle: String?, running: Bool, waits: Bool = false
    ) -> TurnStepSnapshot {
        TurnStepSnapshot(
            id: id, kind: .tool, phase: waits ? .pending : running ? .running : .completed, title: title, summary: "",
            subtitle: subtitle, icon: .read, reasoning: nil, toolCallId: id, toolName: "workspace_read",
            argsPreview: nil, startedAt: 1_000, completedAt: running ? nil : 2_000
        )
    }

    private func thinking(_ id: String, running: Bool, startedMs: Double = 1_000) -> TurnStepSnapshot {
        TurnStepSnapshot(
            id: id, kind: .thinking, phase: running ? .running : .completed, title: "Thinking", summary: "",
            subtitle: nil, icon: .tool, reasoning: "x", toolCallId: nil, toolName: nil, argsPreview: nil,
            startedAt: startedMs, completedAt: running ? nil : startedMs + 4_000, thinkingDurationMs: running ? nil : 4_000
        )
    }

    func testShutLiveHeaderNamesTheRunningCallElseThinking() {
        let now = Date(timeIntervalSince1970: 13)
        let running = call("c1", title: "Reading", subtitle: "notes.md", running: true)
        XCTAssertEqual(TurnHeaderLine.live(steps: [thinking("t1", running: false), running], now: now), "Reading notes.md")
        let waiting = call("c2", title: "Deleting", subtitle: "old.md", running: false, waits: true)
        XCTAssertEqual(TurnHeaderLine.live(steps: [running, waiting], now: now), "Reading notes.md")
        XCTAssertEqual(TurnHeaderLine.live(steps: [waiting], now: now), "Deleting old.md")
        XCTAssertEqual(TurnHeaderLine.live(steps: [thinking("t1", running: true)], now: now), formatThinkingDuration(12_000))
        // The gap between a thought and its call still says thinking, with the time so far.
        XCTAssertEqual(
            TurnHeaderLine.live(steps: [thinking("t1", running: false), call("c0", title: "Read", subtitle: nil, running: false)], now: now),
            formatThinkingDuration(4_000)
        )
        XCTAssertEqual(TurnHeaderLine.live(steps: [thinking("t1", running: true, startedMs: 12_900)], now: now), String(localized: "Thinking…"))
    }

    func testSettledGroupWithoutRuntimeWordsNamesItsCallOrItsThinking() {
        let one = call("c1", title: "Read", subtitle: "notes.md", running: false)
        XCTAssertEqual(TurnHeaderLine.settled(steps: [thinking("t1", running: false), one])?.text, "Read notes.md")
        XCTAssertEqual(TurnHeaderLine.settled(steps: [thinking("t1", running: false)])?.text, formatThoughtDuration(4_000))
        XCTAssertEqual(TurnHeaderLine.settled(steps: [thinking("t1", running: false)])?.isThinking, true)
        XCTAssertNil(TurnHeaderLine.settled(steps: [one, call("c2", title: "Read", subtitle: "b.md", running: false)]))
    }

    func testOnlyAHeadlineOrActivityChipCountsAsRuntimeWords() {
        func group(headline: String? = nil, chips: [TurnGroup.Chip] = []) -> TurnGroup {
            TurnGroup(id: "g", stepIds: ["a"], collapses: false, headlineText: headline, chips: chips)
        }
        XCTAssertFalse(group(chips: [.init(key: "collapse.worked", text: "Worked 2s")]).namesItsWork)
        XCTAssertFalse(group(headline: "  ").namesItsWork)
        XCTAssertTrue(group(headline: "Check the seed inventory").namesItsWork)
        XCTAssertTrue(group(chips: [.init(key: "explore.searches", text: "1 search")]).namesItsWork)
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

    func testMergedChipTakesDetailFromTheLatestStepItStandsFor() throws {
        let chips = RailBeatsDisplay.project([
            edit("a", call: "c1", adds: 2, diff: "+first", action: "wrote first"),
            edit("b", call: "c2", adds: 3, diff: "+second", action: "wrote second"),
        ], live: false).beats.flatMap(\.chips)
        let chip = try XCTUnwrap(chips.first)
        XCTAssertEqual(chips.count, 1)
        XCTAssertEqual(chip.id, "a")
        XCTAssertEqual(chip.step.toolCallId, "c2")
        XCTAssertEqual(chip.step.additions, 5)
        XCTAssertEqual(chip.step.diff, "+second")
        XCTAssertEqual(chip.step.actions, ["wrote second"])
        XCTAssertEqual(chip.members.map(\.diff), ["+first", "+second"])
    }

    func testUnmergedChipKeepsItsOwnStep() throws {
        let step = edit("a", call: "c1", adds: 2, diff: "+first", action: "wrote first")
        let chip = try XCTUnwrap(RailBeatsDisplay.project([step], live: false).beats.first?.chips.first)
        XCTAssertEqual(chip.step, step)
    }

    func testThoughtOpensTheBeatOfTheToolsAfterIt() throws {
        let beats = RailBeatsDisplay.project([
            thought("th1", "check the bed layout"),
            edit("a", call: "c1", adds: 1, diff: "+x", action: "wrote"),
        ], live: false).beats
        XCTAssertEqual(beats.count, 1)
        XCTAssertTrue(beats[0].thought.contains("check the bed layout"))
        XCTAssertEqual(beats[0].chips.map(\.id), ["a"])
    }

    func testLiveWindowFoldsEarlierBeats() {
        let steps = (1...6).flatMap { index in
            [thought("th\(index)", "idea \(index)"), edit("e\(index)", call: "c\(index)", adds: 1, diff: "+x", action: "w")]
        }
        let live = RailBeatsDisplay.project(steps, live: true)
        XCTAssertEqual(live.foldedSteps, 2)
        XCTAssertEqual(live.visibleBeats(revealingAll: false).count, 4)
        XCTAssertEqual(live.visibleBeats(revealingAll: true).count, 6)
        XCTAssertEqual(RailBeatsDisplay.project(steps, live: false).foldedSteps, 0)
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
    }

    private let tailFont = NSFont.systemFont(ofSize: 13)

    private func lineCount(_ text: String, width: CGFloat) -> Int {
        let storage = NSTextStorage(string: text, attributes: [.font: tailFont])
        let layout = NSLayoutManager()
        let container = NSTextContainer(size: CGSize(width: width, height: .greatestFiniteMagnitude))
        container.lineFragmentPadding = 0
        layout.addTextContainer(container)
        storage.addLayoutManager(layout)
        layout.ensureLayout(for: container)
        var lines = 0
        var glyph = 0
        while glyph < layout.numberOfGlyphs {
            var range = NSRange()
            layout.lineFragmentRect(forGlyphAt: glyph, effectiveRange: &range)
            lines += 1
            glyph = max(NSMaxRange(range), glyph + 1)
        }
        return lines
    }

    func testTailIsTheLastTwoWholeLinesBehindAnEllipsis() {
        // One long sentence: no sentence start fits, so the tail starts mid-sentence.
        let thought = (1...30).map { "bed \($0) against the catalog" }.joined(separator: ", ") + " and done"
        let tail = ThoughtTail.text(thought, width: 320, font: tailFont, lines: 2)
        XCTAssertTrue(tail.hasPrefix("\u{2026}"))
        XCTAssertTrue(tail.hasSuffix("bed 30 against the catalog and done"))
        XCTAssertEqual(lineCount(tail, width: 320), 2)
        // Starts on a word: the text after the ellipsis is a run of the thought's own words.
        XCTAssertTrue(thought.contains(String(tail.dropFirst())))
        XCTAssertTrue(thought.contains(" " + String(tail.dropFirst())))
    }

    func testTailStartsAtASentenceWhenTheRestFits() {
        let thought = "The catalog lists nine varieties of tomato for the raised beds this year. "
            + "Compare the counts with the packets on hand. Flag the gaps."
        let tail = ThoughtTail.text(thought, width: 320, font: tailFont, lines: 2)
        XCTAssertEqual(tail, "Compare the counts with the packets on hand. Flag the gaps.")
        XCTAssertLessThanOrEqual(lineCount(tail, width: 320), 2)
        // A last sentence too long for the lines falls back to its end behind an ellipsis.
        let long = "Short one. " + (1...12).map { "word\($0)" }.joined(separator: " ") + " ends here."
        let cut = ThoughtTail.text(long, width: 160, font: tailFont, lines: 2)
        XCTAssertTrue(cut.hasPrefix("\u{2026}"))
        XCTAssertTrue(cut.hasSuffix("ends here."))
    }

    func testTailFoldsParagraphsSoNoShownLineIsEmpty() {
        let thought = "Now three short tips for the raised bed:\n\n1. Keep the leaves dry under a roof of foil.\n\n## Next\n**Water** at the roots."
        let tail = ThoughtTail.text(thought, width: 2_000, font: tailFont, lines: 2)
        XCTAssertEqual(tail, "Now three short tips for the raised bed: 1. Keep the leaves dry under a roof of foil. Next Water at the roots.")
        XCTAssertFalse(tail.contains("\n"))
    }

    func testShortThoughtTailIsTheWholeThought() {
        XCTAssertEqual(ThoughtTail.text("Read the seed list.", width: 320, font: tailFont, lines: 2), "Read the seed list.")
        // Before the first layout there is no width: the folded text, which the line limit cuts.
        XCTAssertEqual(ThoughtTail.text("A\n\nB", width: 0, font: tailFont, lines: 2), "A B")
    }

    func testHairlineBreaksAroundEveryMarkAndDropsStubs() {
        let gap = RailHairline.gap
        let pieces = RailHairline.segments(marks: [(y: 60, radius: 3), (y: 12, radius: 3)], height: 120)
        // Above the first dot only 12 - 3 - gap = 4 pt are left: too short to draw.
        XCTAssertEqual(pieces, [(12 + 3 + gap)...(60 - 3 - gap), (60 + 3 + gap)...120])
        XCTAssertEqual(RailHairline.segments(marks: [], height: 40), [0...40])
        XCTAssertEqual(RailHairline.segments(marks: [(y: 20, radius: 3)], height: 30), [0...(20 - 3 - gap)])
    }

    func testDotSitsOnTheMiddleOfTheFirstLine() {
        // Half the capitals above the baseline SwiftUI and TextKit draw on: the rounded ascender.
        for size in 11...22 {
            let font = NSFont.systemFont(ofSize: MokunType.proseMatchedSansSize(Double(size)))
            XCTAssertEqual(RailMarkMetrics.capMiddle(font), font.ascender.rounded() - font.capHeight / 2, accuracy: 0.001)
        }
        // A whole thought is markdown, set one size under the thought text.
        XCTAssertEqual(MokunType.markdownUiPoints(19), MokunType.proseMatchedSansSize(18))
        // A call: the middle of its row, where its glyph is centred.
        XCTAssertEqual(TurnBeatCall.firstLineMiddle(fontSize: 14), TurnActivityMetrics.rowMinHeight / 2, accuracy: 0.001)
    }

    func testDotSnapsToThePixelGrid() {
        XCTAssertEqual(RailMarkMetrics.pixelAligned(6.7, scale: 1), 6)
        XCTAssertEqual(RailMarkMetrics.pixelAligned(6.7, scale: 2), 6.5)
        XCTAssertEqual(RailMarkMetrics.pixelAligned(6.7, scale: 0), 6.7)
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

    /// A step with every field set: the rail rebuild must hand all of them on.
    private func fullStep() -> TurnStepSnapshot {
        TurnStepSnapshot(
            id: "s1", kind: .tool, phase: .running, title: "Writing plan.md", summary: "Write", subtitle: "docs",
            icon: .write, reasoning: "why", toolCallId: "c1", toolName: "write_file", argsPreview: "{}",
            targetPath: "docs/plan.md", mcpServer: "Garden", subAgentId: "a1", resolvedPath: "/work/docs/plan.md",
            resolvedAccess: "write", command: "ls", startedAt: 1, completedAt: 2, thinkingDurationMs: 3,
            additions: 4, deletions: 5, diff: "+a", actions: ["opened"], activity: "Writing", liveOutput: "line",
            shellTaskId: "shell_1", mcpApp: McpAppBinding(serverId: "s", toolName: "t", resourceUri: "ui://a"),
            designDraft: DesignDraftStep(ref: "artifacts/a/a.html", revision: 1),
            phrases: StepPhraseKeys(titleKey: "step.write"), browser: BrowserStepFacts(url: "http://localhost/"),
            outcome: "done", program: "ls", messageId: "m1", countsInDiff: true,
            detail: StepDetail(list: StepDetailList(records: [StepDetailRecord(title: "Page", url: "https://example.com")], rawLabel: "")),
            tone: .warning
        )
    }

    func testACopyOfAStepKeepsEveryField() {
        let step = fullStep()
        let unset = Mirror(reflecting: step).children.filter { Mirror(reflecting: $0.value).displayStyle == .optional
            && Mirror(reflecting: $0.value).children.isEmpty }
        XCTAssertEqual(unset.compactMap(\.label), [], "the fixture must set every field")
        XCTAssertEqual(step.applyingRailStep(step.asRailStep), step)
        XCTAssertEqual(step.withReasoning("why"), step)
        var rail = step.asRailStep
        rail.title = "Wrote plan.md"
        var expected = step
        expected.title = "Wrote plan.md"
        XCTAssertEqual(step.applyingRailStep(rail), expected)
    }

    func testACalledOffCommandSaysWhoStoppedIt() {
        var step = shell("s1", program: "npm", outcome: "stopped by you")
        step.phase = .cancelled
        let facts = TurnRailRowFacts.resolve(step: step, members: [step], title: "Stopped a command", detail: nil, running: false)
        XCTAssertEqual(facts.outcome, "stopped by you")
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
        let railed = ComposerPlanSummary(todos: plan, railTodoId: "t1")
        XCTAssertTrue(railed.railShowsCurrent)
        XCTAssertEqual(railed.next, "Step 2")
        let unrailed = ComposerPlanSummary(todos: plan, railTodoId: nil)
        XCTAssertFalse(unrailed.railShowsCurrent)
        XCTAssertEqual(unrailed.current, "Step 1")
        let other = ComposerPlanSummary(todos: plan, railTodoId: "t0")
        XCTAssertFalse(other.railShowsCurrent)
    }

    func testNothingFollowsTheLastItem() {
        let last = ComposerPlanSummary(
            todos: todos(["completed", "in_progress"]), railTodoId: "t1"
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

    /// One form for every group: the live turn before a tool, one call running, and settled one-call,
    /// thought-only and many-call groups.
    func testRenderGroupForms() async throws {
        guard let path = ProcessInfo.processInfo.environment["MOKUN_VISUAL_SNAPSHOT_DIR"], !path.isEmpty else {
            throw XCTSkip("Set TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR to render the rail")
        }
        let dir = URL(fileURLWithPath: path, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let now = Date().timeIntervalSince1970 * 1000
        func thought(_ id: String, running: Bool) -> TurnStepSnapshot {
            TurnStepSnapshot(
                id: id, kind: .thinking, phase: running ? .running : .completed, title: "Thinking", summary: "",
                subtitle: nil, icon: .tool, reasoning: "The catalog lists nine varieties; compare the counts first.",
                toolCallId: nil, toolName: nil, argsPreview: nil, startedAt: now - 12_000,
                completedAt: running ? nil : now - 8_000, thinkingDurationMs: running ? nil : 4_000
            )
        }
        let read = tool("r1", "Read", icon: .read, name: "workspace_read", subtitle: "inventory.csv", path: "/work/inventory.csv")
        let fetching = tool("r2", "Fetching page", icon: .web, name: "web_fetch", subtitle: "example.org/seeds", running: true)
        func plain(_ id: String, _ list: [TurnStepSnapshot], live: Bool) -> TurnCollapsedExploreGroup {
            TurnCollapsedExploreGroup(
                groupId: id, steps: list, group: TurnGroup(id: id, stepIds: list.map(\.id), collapses: list.count > 1),
                isLiveTrailingGroup: live
            )
        }
        for scheme in [ColorScheme.light, .dark] {
            try await render(plain("f1", [thought("t1", running: true)], live: true), name: "form-live-thinking", dir: dir, scheme: scheme, height: 90)
            try await render(plain("f2", [thought("t2", running: false), fetching], live: true), name: "form-live-one-call", dir: dir, scheme: scheme, height: 90)
            try await render(plain("f3", [thought("t3", running: false), read], live: false), name: "form-settled-one-call", dir: dir, scheme: scheme, height: 90)
            try await render(plain("f4", [thought("t4", running: false)], live: false), name: "form-settled-thought-only", dir: dir, scheme: scheme, height: 90)
            try await render(plain("f5", Array(steps(live: false).prefix(4)), live: false), name: "form-settled-many", dir: dir, scheme: scheme, height: 90)
        }
    }

    /// An opened settled group whose thoughts wrap past the tail: the last one ends on a paragraph and a list
    /// item, one beat has calls but no thought before them.
    func testRenderOpenedLongThoughts() async throws {
        guard let path = ProcessInfo.processInfo.environment["MOKUN_VISUAL_SNAPSHOT_DIR"], !path.isEmpty else {
            throw XCTSkip("Set TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR to render the rail")
        }
        let dir = URL(fileURLWithPath: path, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        func thought(_ id: String, _ text: String) -> TurnStepSnapshot {
            TurnStepSnapshot(
                id: id, kind: .thinking, phase: .completed, title: "Thinking", summary: "", subtitle: nil, icon: .tool,
                reasoning: text, toolCallId: nil, toolName: nil, argsPreview: nil, startedAt: 1_000, completedAt: 3_000,
                thinkingDurationMs: 2_000
            )
        }
        let list = [
            tool("o0", "Read", icon: .read, name: "workspace_read", subtitle: "beds.csv", path: "/work/beds.csv"),
            thought("o1", "The gardener asks for tips against blight in a raised bed, read one page closely and give three short tips. One search is enough. The earlier search returned a seed catalog page about blight in wet summers, which may be worth a look."),
            tool("o2", "Searched web", icon: .search, name: "web_search", subtitle: "blight raised bed tips", outcome: "10 results"),
            thought("o3", "Read one page in detail."),
            tool("o4", "Fetched page", icon: .web, name: "web_fetch", subtitle: "example.org/blight"),
            thought("o5", "Now three short tips. The page did not mention raised beds; the tips carry over anyway:\n\n1. Keep the leaves dry under a roof of foil, the single most useful step on the page.")
        ]
        var edit = tool("o6", "Edited", icon: .write, name: "workspace_edit", subtitle: "planner/beds.py", path: "/work/planner/beds.py")
        edit.additions = 11
        edit.deletions = 2
        edit.countsInDiff = true
        let failed = TurnStepSnapshot(
            id: "o7", kind: .tool, phase: .failed, title: "The command failed", summary: "",
            subtitle: "Runs the planner tests", icon: .terminal, reasoning: nil, toolCallId: "o7", toolName: "shell_exec",
            argsPreview: nil, targetPath: nil, startedAt: 1_000, completedAt: 5_000
        )
        let coded = list + [thought("o8", "Apply the edit and run the tests."), edit, failed]
        let group = TurnCollapsedExploreGroup(
            groupId: "lt", steps: coded, group: TurnGroup(id: "lt", stepIds: coded.map(\.id), collapses: true),
            isLiveTrailingGroup: false
        )
        TurnGroupExpansion.remember(true, for: "lt", groupIsLive: false)
        for scheme in [ColorScheme.light, .dark] {
            try await render(group, name: "opened-long-thoughts", dir: dir, scheme: scheme, height: 420)
        }
        for density in [ChatToolDensity.compact, .detailed] {
            try await render(
                group.environment(\.chatToolDensity, density), name: "opened-\(density)", dir: dir, scheme: .light, height: 520
            )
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

/// Renders beats and finds the dot and its line in the bitmap: the dot stands level with the middle of the
/// words beside it (capital top to baseline), whatever leads the beat. A call row's glyph is left out: its
/// ink reaches above the capitals, and the dot follows the words.
@MainActor
final class TurnBeatDotPlacementTests: XCTestCase {
    private func thought(_ text: String) -> TurnStepSnapshot {
        TurnStepSnapshot(
            id: "t", kind: .thinking, phase: .completed, title: "Thinking", summary: "", subtitle: nil, icon: .tool,
            reasoning: text, toolCallId: nil, toolName: nil, argsPreview: nil, startedAt: 1_000, completedAt: 3_000,
            thinkingDurationMs: 2_000
        )
    }

    private let read = TurnStepSnapshot(
        id: "r", kind: .tool, phase: .completed, title: "Read", summary: "", subtitle: "beds.csv", icon: .read,
        reasoning: nil, toolCallId: "r", toolName: "workspace_read", argsPreview: nil, targetPath: "/work/beds.csv",
        startedAt: 1_000, completedAt: 2_000
    )

    /// Rows with ink in `columns`, and how much.
    private func ink(_ rep: NSBitmapImageRep, columns: ClosedRange<Int>, above threshold: CGFloat) -> [Int: Int] {
        var rows: [Int: Int] = [:]
        for y in 0..<rep.pixelsHigh {
            for x in columns where x < rep.pixelsWide {
                guard let color = rep.colorAt(x: x, y: y)?.usingColorSpace(.deviceRGB) else { continue }
                let luminance = 0.3 * color.redComponent + 0.59 * color.greenComponent + 0.11 * color.blueComponent
                if 1 - luminance > threshold { rows[y, default: 0] += 1 }
            }
        }
        return rows
    }

    /// The first blank column after the first inked one from `start`: where a row's words begin behind its glyph.
    private func columnAfterGlyph(_ rep: NSBitmapImageRep, from start: Int) throws -> Int {
        func inked(_ x: Int) -> Bool {
            (0..<rep.pixelsHigh).contains { y in
                guard let color = rep.colorAt(x: x, y: y)?.usingColorSpace(.deviceRGB) else { return false }
                return 0.3 * color.redComponent + 0.59 * color.greenComponent + 0.11 * color.blueComponent < 0.8
            }
        }
        let glyph = try XCTUnwrap((start..<rep.pixelsWide).first(where: inked), "no glyph")
        return try XCTUnwrap((glyph..<rep.pixelsWide).first { !inked($0) }, "no gap after the glyph")
    }

    /// The offset of the dot's middle from the middle of the words beside it, in points.
    private func offset(of steps: [TurnStepSnapshot], fontSize: Double, windowed: Bool = false) throws -> CGFloat {
        try measure(steps, fontSize: fontSize, windowed: windowed).offset
    }

    /// The dot's offset from its line, and the top of that line below the beat's top, in points.
    private func measure(
        _ steps: [TurnStepSnapshot], fontSize: Double, windowed: Bool
    ) throws -> (offset: CGFloat, lineTop: CGFloat) {
        let beat = try XCTUnwrap(RailBeatsDisplay.project(steps, live: false).beats.first)
        let beatView = TurnBeatView(beat: beat, windowed: windowed)
        let leadsWithGlyph = beat.thought.isEmpty
        let view = beatView
            .padding(.leading, TurnActivityMetrics.railIndent)
            .frame(width: 480, alignment: .topLeading).padding(.top, 20).padding(.leading, 10)
            .frame(width: 500, height: 120, alignment: .topLeading).background(Color.white)
            .environment(\.chatFontSize, fontSize)
            .environment(\.colorScheme, .light)
        let host = NSHostingView(rootView: view)
        host.frame = NSRect(x: 0, y: 0, width: 500, height: 120)
        let window = NSWindow(contentRect: host.frame, styleMask: [.borderless], backing: .buffered, defer: false)
        window.appearance = NSAppearance(named: .aqua)
        window.contentView = host
        host.layoutSubtreeIfNeeded()
        let rep = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
        host.cacheDisplay(in: host.bounds, to: rep)
        window.orderOut(nil)
        let scale = CGFloat(rep.pixelsWide) / host.bounds.width
        let dotX = Int(((10 + TurnActivityMetrics.hairlineInset) * scale).rounded())
        let dotRows = ink(rep, columns: (dotX - Int(3 * scale))...(dotX + Int(3 * scale)), above: 0.2).keys.sorted()
        let first = try XCTUnwrap(dotRows.first, "no dot on the hairline")
        let dot = dotRows.prefix { $0 - first < Int(8 * scale) }
        let dotMiddle = CGFloat(dot.first! + dot.last! + 1) / 2
        // The line beside the dot: its contiguous rows of ink, the baseline being the last dense row.
        let start = Int((10 + TurnActivityMetrics.railIndent) * scale)
        let wordsStart = leadsWithGlyph ? try columnAfterGlyph(rep, from: start) : start
        let text = ink(rep, columns: wordsStart...(rep.pixelsWide - 1), above: 0.2)
        var top = Int(dotMiddle)
        guard text[top] != nil || text[top - 1] != nil || text[top + 1] != nil else {
            XCTFail("no text beside the dot"); return (.infinity, .infinity)
        }
        if text[top] == nil { top += text[top - 1] != nil ? -1 : 1 }
        var bottom = top
        while text[top - 1] != nil { top -= 1 }
        while text[bottom + 1] != nil { bottom += 1 }
        let peak = (top...bottom).compactMap { text[$0] }.max() ?? 1
        let baseline = (top...bottom).last { (text[$0] ?? 0) * 4 >= peak } ?? bottom
        let lineMiddle = CGFloat(top + baseline + 1) / 2
        // The beat starts 20 pt down (the padding above).
        return ((dotMiddle - lineMiddle) / scale, CGFloat(top) / scale - 20)
    }

    func testDotsStandLevelWithTheirLine() throws {
        for size in [13.0, 16, 19] {
            XCTAssertLessThanOrEqual(abs(try offset(of: [thought("Hold the line here."), read], fontSize: size)), 1, "thought at \(size)")
            XCTAssertLessThanOrEqual(abs(try offset(of: [read], fontSize: size)), 1, "call row at \(size)")
        }
    }

    /// A thought in its window (streaming, or the newest of a live turn) marks its first line like every
    /// other beat, however many lines it shows.
    func testWindowedThoughtDotStandsBesideItsFirstLine() throws {
        let long = "Measure the beds first, then the paths between them, then write down which corner gets the "
            + "most sun in the afternoon, because the tomatoes go there and the lettuce wants the shade."
        for size in [13.0, 16, 19] {
            let placed = try measure([thought(long), read], fontSize: size, windowed: true)
            XCTAssertLessThanOrEqual(abs(placed.offset), 1, "offset at \(size)")
            XCTAssertLessThan(placed.lineTop, size, "the dot's line is the first one at \(size)")
        }
    }
}
