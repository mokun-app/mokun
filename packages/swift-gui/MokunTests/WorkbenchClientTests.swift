import ImageIO
import XCTest
@testable import Mokun

/// Pure helpers of the workbench client features: git strip, outline (TOC +
/// timeline placement), browser pane input mapping, and wire decoding.
final class WorkbenchClientTests: XCTestCase {

    // MARK: Git strip

    private func strip(
        hasRemote: Bool = true,
        gh: Bool = true,
        changedFiles: Int = 3,
        ahead: Int? = 1,
        pr: GitPullRequestStatus? = nil
    ) -> GitStripSnapshot {
        GitStripSnapshot(
            root: "/repo", repoName: "mokun", branch: "main", additions: 1200, deletions: 4,
            changedFiles: changedFiles, hasRemote: hasRemote, ahead: ahead, ghAvailable: gh, pullRequest: pr
        )
    }

    private func pr(state: String = "open", checks: String = "passing", conflicted: Bool? = nil) -> GitPullRequestStatus {
        GitPullRequestStatus(
            number: 12, url: "https://github.com/o/r/pull/12", title: "Fix", state: state, branch: "main",
            checks: GitPullRequestChecks(state: checks, total: 2, passed: 1, failed: 1, pending: 0,
                                         failing: [GitFailingCheck(name: "lint")]),
            conflicted: conflicted
        )
    }

    func testAConflictStandsInFrontOfPassedChecks() {
        XCTAssertEqual(GitStripCheckGlyph(pr(conflicted: true)), .conflicted)
        XCTAssertEqual(GitStripCheckGlyph(pr(checks: "failing", conflicted: true)), .failing)
        XCTAssertEqual(GitStripCheckGlyph(pr(state: "merged", conflicted: true)), .passing)
        XCTAssertEqual(GitStripCheckGlyph(pr()), .passing)
    }

    func testPrimaryActionWithoutPullRequest() {
        XCTAssertEqual(GitStripPolicy.primary(for: strip()).command, .run(.createPR))
        XCTAssertEqual(GitStripPolicy.primary(for: strip(hasRemote: false)).command, .run(.commit))
        XCTAssertEqual(GitStripPolicy.primary(for: strip(gh: false)).command, .run(.commit))
    }

    func testPrimaryActionWithPullRequest() {
        let url = URL(string: "https://github.com/o/r/pull/12")!
        XCTAssertEqual(GitStripPolicy.primary(for: strip(pr: pr(checks: "failing"))).command, .run(.fixCI))
        XCTAssertEqual(GitStripPolicy.primary(for: strip(pr: pr(state: "draft", checks: "failing"))).command, .run(.fixCI))
        XCTAssertEqual(GitStripPolicy.primary(for: strip(pr: pr(checks: "pending"))).command, .viewPullRequest(url))
        XCTAssertEqual(GitStripPolicy.primary(for: strip(pr: pr(state: "merged", checks: "failing"))).command, .run(.commit))
    }

    func testARebaseIsNamedAndNothingIsCommittedInTheMiddleOfIt() {
        var rebasing = strip(pr: pr())
        rebasing.unfinished = GitUnfinishedOperation(kind: "rebase", branch: "group-tickets", conflicts: 2)
        XCTAssertEqual(GitStripPolicy.primary(for: rebasing).command, .run(.commit))
        XCTAssertFalse(GitStripPolicy.primary(for: rebasing).isEnabled)
        XCTAssertFalse(GitStripPolicy.menuItems(for: rebasing).contains { item in
            if case .run = item.command { return item.isEnabled }
            return false
        })
        XCTAssertEqual(GitStripPolicy.unfinishedLabel(rebasing.unfinished!)?.contains("2"), true)

        var merging = strip(hasRemote: false)
        merging.unfinished = GitUnfinishedOperation(kind: "merge", conflicts: 0)
        XCTAssertTrue(GitStripPolicy.primary(for: merging).isEnabled)
        XCTAssertNil(GitStripPolicy.unfinishedLabel(GitUnfinishedOperation(kind: "other", conflicts: 1)))
    }

    func testCareIsOfferedForAnOpenPullRequestAndWhileItIsOn() {
        XCTAssertFalse(GitStripPolicy.offersCare(strip()))
        XCTAssertTrue(GitStripPolicy.offersCare(strip(pr: pr(state: "draft"))))
        XCTAssertFalse(GitStripPolicy.offersCare(strip(pr: pr(state: "merged"))))
        var watched = strip(pr: pr(state: "merged"))
        watched.care = care()
        XCTAssertTrue(GitStripPolicy.offersCare(watched))
        var elsewhere = strip(pr: pr())
        elsewhere.careElsewhere = true
        XCTAssertFalse(GitStripPolicy.offersCare(elsewhere))
    }

    private func care(stuck: [String] = [], unreachable: Bool? = nil) -> PullRequestCare {
        PullRequestCare(
            number: 12, fixChecks: true, answerComments: false, pushWithoutAsking: false,
            stuckChecks: stuck, unreachable: unreachable
        )
    }

    func testAStuckCheckOutranksAnUnreachableGitHub() {
        XCTAssertNil(GitStripPolicy.careProblem(care()))
        XCTAssertEqual(GitStripPolicy.careProblem(care(stuck: ["lint"], unreachable: true))?.contains("lint"), true)
        XCTAssertEqual(GitStripPolicy.careProblem(care(unreachable: true)), String(localized: "GitHub cannot be reached right now."))
    }

    func testMenuHidesCreateItemsWithPullRequestAndLocksThemWithoutGh() {
        let withPR = GitStripPolicy.menuItems(for: strip(pr: pr(checks: "failing"))).map(\.command.title)
        XCTAssertEqual(withPR, ["Commit", "Commit and push", "Fix CI", "View PR"])

        let noGh = GitStripPolicy.menuItems(for: strip(gh: false))
        XCTAssertEqual(noGh.map(\.command.title), ["Commit", "Commit and push", "Create PR", "Create draft PR"])
        XCTAssertFalse(noGh[2].isEnabled)
        XCTAssertNotNil(noGh[2].disabledReason)
        XCTAssertTrue(noGh[1].isEnabled)
    }

    func testNothingToCommitLocksCommitAndPush() {
        let clean = strip(gh: false, changedFiles: 0, ahead: 0)
        XCTAssertFalse(GitStripPolicy.primary(for: clean).isEnabled)
        XCTAssertEqual(GitStripPolicy.menuItems(for: clean).prefix(2).map(\.isEnabled), [false, false])
        // Commits the remote does not have yet are still worth a push.
        XCTAssertTrue(GitStripPolicy.menuItems(for: strip(gh: false, changedFiles: 0, ahead: 2))[1].isEnabled)
    }

    func testAWorktreeIsMergedFromTheMenuAndFromTheButtonOnceAllIsCommitted() {
        let merge = GitStripMerge(base: "main", hasWork: true, isRunning: false)
        let command = GitStripCommand.mergeWorktree(base: "main")
        XCTAssertEqual(GitStripPolicy.menuItems(for: strip(gh: false), merge: merge).last?.command, command)
        XCTAssertEqual(GitStripPolicy.primary(for: strip(gh: false), merge: merge).command, .run(.commit))
        XCTAssertEqual(GitStripPolicy.primary(for: strip(gh: false, changedFiles: 0), merge: merge).command, command)

        for locked in [
            GitStripMerge(base: "main", hasWork: true, isRunning: true),
            GitStripMerge(base: "main", hasWork: false, isRunning: false)
        ] {
            XCTAssertEqual(GitStripPolicy.menuItems(for: strip(gh: false), merge: locked).last?.isEnabled, false)
            XCTAssertEqual(GitStripPolicy.primary(for: strip(gh: false, changedFiles: 0), merge: locked).command, .run(.commit))
        }
    }

    // MARK: Outline TOC

    func testStripKeepsEveryDashWhenItFits() {
        let strip = ConversationOutlinePolicy.strip(count: 5, maxHeight: 400)
        XCTAssertEqual(strip.dashEntryIndexes, [0, 1, 2, 3, 4])
        XCTAssertEqual(strip.gap, ConversationOutlinePolicy.preferredGap)
        XCTAssertEqual(strip.stride, 1)
    }

    func testStripCompressesGapThenStrides() {
        // 20 dashes in 100 pt: gap shrinks below 7 but stays ≥ 3.
        let tight = ConversationOutlinePolicy.strip(count: 20, maxHeight: 100)
        XCTAssertEqual(tight.dashEntryIndexes.count, 20)
        XCTAssertLessThan(tight.gap, ConversationOutlinePolicy.preferredGap)
        XCTAssertGreaterThanOrEqual(tight.gap, ConversationOutlinePolicy.minimumGap)

        // 100 dashes in 100 pt: every n-th entry, within the height.
        let strided = ConversationOutlinePolicy.strip(count: 100, maxHeight: 100)
        XCTAssertGreaterThan(strided.stride, 1)
        let height = CGFloat(strided.dashEntryIndexes.count) * ConversationOutlinePolicy.dashHeight
            + CGFloat(strided.dashEntryIndexes.count - 1) * strided.gap
        XCTAssertLessThanOrEqual(height, 100)
        XCTAssertEqual(strided.dashEntryIndexes.first, 0)
        XCTAssertEqual(ConversationOutlinePolicy.dashEntryIndex(for: strided.stride + 1, in: strided), strided.stride)
    }

    func testCurrentEntryIsLastAnchorAboveTheProbe() {
        let heights: [CGFloat] = [100, 100, 100, 100, 100]
        XCTAssertEqual(ConversationOutlinePolicy.rowIndex(atDocumentY: 250, heights: heights), 2)
        XCTAssertEqual(ConversationOutlinePolicy.rowIndex(atDocumentY: 9999, heights: heights), 4)
        XCTAssertNil(ConversationOutlinePolicy.rowIndex(atDocumentY: 0, heights: []))

        let anchors: [Int?] = [nil, 1, 3]
        XCTAssertEqual(ConversationOutlinePolicy.currentEntryIndex(anchorRows: anchors, probedRow: 0), 0)
        XCTAssertEqual(ConversationOutlinePolicy.currentEntryIndex(anchorRows: anchors, probedRow: 2), 1)
        XCTAssertEqual(ConversationOutlinePolicy.currentEntryIndex(anchorRows: anchors, probedRow: 4), 2)
        XCTAssertNil(ConversationOutlinePolicy.currentEntryIndex(anchorRows: [2, 4], probedRow: 1))
    }

    func testClickedEntryKeepsFocusUntilTheReaderScrollsAway() {
        let clickedAt = Date(timeIntervalSince1970: 1_000)
        let selection = ConversationOutlinePolicy.Selection(index: 4, at: clickedAt)
        // The jump's own scroll passes other entries: the click stays focused.
        XCTAssertEqual(
            ConversationOutlinePolicy.selection(selection, afterScrollTo: 3, now: clickedAt.addingTimeInterval(0.2)),
            selection
        )
        // The probe reached the clicked entry: nothing left to pin.
        XCTAssertNil(ConversationOutlinePolicy.selection(selection, afterScrollTo: 4, now: clickedAt.addingTimeInterval(0.2)))
        // A later scroll is the reader's: the scroll position leads again.
        XCTAssertNil(ConversationOutlinePolicy.selection(selection, afterScrollTo: 2, now: clickedAt.addingTimeInterval(3)))
        XCTAssertNil(ConversationOutlinePolicy.selection(nil, afterScrollTo: 2, now: clickedAt))
    }

    func testRowCrossesProbeFromScrollViewportInRowCoordinates() {
        let ratio = ConversationOutlinePolicy.readingProbeRatio
        // Viewport 1000 pt tall → probe 300 pt below its top.
        // Row starts 200 pt below the viewport top (viewport minY = -200): probe at 100 in the row.
        XCTAssertTrue(ConversationOutlinePolicy.rowCrossesProbe(
            viewport: CGRect(x: 0, y: -200, width: 600, height: 1000), rowHeight: 400, probeRatio: ratio))
        // Row starts below the probe line.
        XCTAssertFalse(ConversationOutlinePolicy.rowCrossesProbe(
            viewport: CGRect(x: 0, y: -350, width: 600, height: 1000), rowHeight: 400, probeRatio: ratio))
        // Row ends at the probe line (scrolled up by 100: probe at 400 = its bottom).
        XCTAssertFalse(ConversationOutlinePolicy.rowCrossesProbe(
            viewport: CGRect(x: 0, y: 100, width: 600, height: 1000), rowHeight: 400, probeRatio: ratio))
        // A tall row the viewport sits inside.
        XCTAssertTrue(ConversationOutlinePolicy.rowCrossesProbe(
            viewport: CGRect(x: 0, y: 2000, width: 600, height: 1000), rowHeight: 5000, probeRatio: ratio))
        // Near the end the line slides down (900 pt): a row starting below the
        // reading line (350 … 1050) now crosses it.
        XCTAssertFalse(ConversationOutlinePolicy.rowCrossesProbe(
            viewport: CGRect(x: 0, y: -350, width: 600, height: 1000), rowHeight: 700, probeRatio: ratio))
        XCTAssertTrue(ConversationOutlinePolicy.rowCrossesProbe(
            viewport: CGRect(x: 0, y: -350, width: 600, height: 1000), rowHeight: 700,
            probeRatio: ConversationOutlinePolicy.endProbeRatio))
        // Outside a scroll view, or not laid out yet.
        XCTAssertFalse(ConversationOutlinePolicy.rowCrossesProbe(viewport: nil, rowHeight: 400, probeRatio: ratio))
        XCTAssertFalse(ConversationOutlinePolicy.rowCrossesProbe(
            viewport: CGRect(x: 0, y: -200, width: 600, height: 1000), rowHeight: 0, probeRatio: ratio))
    }

    func testProbeLineSlidesToTheEndOverTheLastViewport() {
        let reading = ConversationOutlinePolicy.readingProbeRatio
        let end = ConversationOutlinePolicy.endProbeRatio
        XCTAssertEqual(ConversationOutlinePolicy.probeRatio(distanceFromBottom: 5000, visibleHeight: 800), reading)
        XCTAssertEqual(ConversationOutlinePolicy.probeRatio(distanceFromBottom: 800, visibleHeight: 800), reading)
        XCTAssertEqual(
            ConversationOutlinePolicy.probeRatio(distanceFromBottom: 400, visibleHeight: 800),
            (reading + end) / 2,
            accuracy: 0.0001
        )
        XCTAssertEqual(ConversationOutlinePolicy.probeRatio(distanceFromBottom: 0, visibleHeight: 800), end, accuracy: 0.0001)
        XCTAssertEqual(ConversationOutlinePolicy.probeRatio(distanceFromBottom: -20, visibleHeight: 800), end, accuracy: 0.0001)
        XCTAssertEqual(ConversationOutlinePolicy.probeRatio(distanceFromBottom: 0, visibleHeight: 0), reading)
    }

    func testLensGrowsTheFocusedDashAndFallsOffSmoothly() {
        typealias P = ConversationOutlinePolicy
        XCTAssertEqual(P.dashWidth(slot: 4, focus: 4, isChapter: false), P.peakDashWidth, accuracy: 0.001)
        XCTAssertEqual(P.dashWidth(slot: 4, focus: nil, isChapter: false), P.restDashWidth)
        XCTAssertEqual(P.dashWidth(slot: 4, focus: nil, isChapter: true), P.chapterDashWidth)
        // Monotone falloff on both sides, symmetric.
        let widths = (0...8).map { P.dashWidth(slot: $0, focus: 4, isChapter: false) }
        for distance in 1...4 {
            XCTAssertLessThan(widths[4 + distance], widths[4 + distance - 1])
            XCTAssertEqual(widths[4 + distance], widths[4 - distance], accuracy: 0.001)
        }
        XCTAssertLessThan(widths[0] - P.restDashWidth, 1, "four slots away the lens has almost let go")
        // A pointer between two dashes grows both equally.
        XCTAssertEqual(
            P.dashWidth(slot: 2, focus: 2.5, isChapter: false), P.dashWidth(slot: 3, focus: 2.5, isChapter: false),
            accuracy: 0.001
        )
    }

    func testAtRestOnlyTheCurrentDashIsDarkerAndTheLensTakesOverWhenUp() {
        typealias P = ConversationOutlinePolicy
        XCTAssertEqual(P.dashTone(slot: 3, focus: nil, currentSlot: 3), 1)
        XCTAssertEqual(P.dashTone(slot: 2, focus: nil, currentSlot: 3), 0)
        XCTAssertEqual(P.dashTone(slot: 2, focus: nil, currentSlot: nil), 0)
        XCTAssertEqual(P.dashTone(slot: 2, focus: 3, currentSlot: 3), P.lensEmphasis(slot: 2, focus: 3))
        XCTAssertGreaterThan(P.dashTone(slot: 2, focus: 3, currentSlot: 3), 0, "the lens shades the neighbours too")
    }

    func testPointerMapsToAFractionalSlotClampedToTheStrip() {
        let strip = ConversationOutlinePolicy.strip(count: 5, maxHeight: 400)
        let pitch = ConversationOutlinePolicy.dashHeight + strip.gap
        let half = ConversationOutlinePolicy.dashHeight / 2
        XCTAssertEqual(ConversationOutlinePolicy.focus(atY: half, in: strip) ?? -1, 0, accuracy: 0.001)
        XCTAssertEqual(ConversationOutlinePolicy.focus(atY: half + 2.5 * pitch, in: strip) ?? -1, 2.5, accuracy: 0.001)
        XCTAssertEqual(ConversationOutlinePolicy.focus(atY: -40, in: strip), 0)
        XCTAssertEqual(ConversationOutlinePolicy.focus(atY: 4000, in: strip), 4)
        XCTAssertNil(ConversationOutlinePolicy.focus(atY: 10, in: ConversationOutlinePolicy.strip(count: 0, maxHeight: 400)))
    }

    func testIndicatorOffsetStepsByDashPitch() {
        let strip = ConversationOutlinePolicy.strip(count: 5, maxHeight: 400)
        let pitch = ConversationOutlinePolicy.dashHeight + strip.gap
        XCTAssertEqual(ConversationOutlinePolicy.dashOffset(slot: 0, in: strip), 0)
        XCTAssertEqual(ConversationOutlinePolicy.dashOffset(slot: 3, in: strip), 3 * pitch)
        XCTAssertEqual(ConversationOutlinePolicy.dashOffset(slot: -1, in: strip), 0)
    }

    func testOutlineIsActiveFromTheMinimumEntryCount() {
        let minimum = ConversationOutlinePolicy.minimumEntryCount
        XCTAssertFalse(ConversationOutlinePolicy.isActive(entryCount: 0))
        XCTAssertFalse(ConversationOutlinePolicy.isActive(entryCount: minimum - 1))
        XCTAssertTrue(ConversationOutlinePolicy.isActive(entryCount: minimum))
        XCTAssertTrue(ConversationOutlinePolicy.isActive(entryCount: minimum + 1))
        XCTAssertEqual(minimum, 3)
    }

    @MainActor
    func testScrollSpyKeepsTheLastCrossingRowUntilItUnmounts() {
        let spy = ChatOutlineScrollSpy()
        spy.report(rowId: "a", crossesProbe: true)
        XCTAssertEqual(spy.probedRowId, "a")
        // Leaving the line (the gap between rows) keeps the last row.
        spy.report(rowId: "a", crossesProbe: false)
        XCTAssertEqual(spy.probedRowId, "a")
        // The next row takes over, whatever order the two reports arrive in.
        spy.report(rowId: "b", crossesProbe: true)
        spy.report(rowId: "a", crossesProbe: false)
        XCTAssertEqual(spy.probedRowId, "b")
        // Another row unmounting changes nothing; the probed row unmounting falls back.
        spy.rowDisappeared("a")
        XCTAssertEqual(spy.probedRowId, "b")
        spy.rowDisappeared("b")
        XCTAssertNil(spy.probedRowId)
    }

    // MARK: Timeline placement

    private func message(_ id: String, _ role: String, order: Int, presentation: String? = nil) throws -> StoreMessage {
        var json = #"{"id":"\#(id)","role":"\#(role)","text":"t \#(id)","createdAt":1,"order":\#(order)"#
        if role == "tool" { json += #","toolName":"x","toolCallId":"call_\#(id)""# }
        if let presentation { json += #","presentation":\#(presentation)"# }
        json += "}"
        return try JSONDecoder().decode(StoreMessage.self, from: Data(json.utf8))
    }

    private func toolPresentation(_ extra: String) -> String {
        #"{"kind":"tool","phase":"completed","title":"Chapter","summary":"","icon":"read",\#(extra)}"#
    }

    func testChapterGoesAboveItsTurnAndSideTaskToItsEnd() throws {
        let messages = [
            try message("u1", "user", order: 1),
            try message("t1", "tool", order: 2),
            try message("ch", "tool", order: 3, presentation: toolPresentation(#""chapter":{"title":"Setup"}"#)),
            try message("st", "tool", order: 4, presentation: toolPresentation(
                #""sideTask":{"title":"Docs","summary":"s","prompt":"p","status":"offered"}"#)),
            try message("a1", "assistant", order: 5),
            try message("u2", "user", order: 6)
        ]
        let items = ChatTimelineBuilder(mode: .code).build(messages: messages)
        let ids = items.map(\.id)
        let chapter = try XCTUnwrap(ids.firstIndex(of: "ol_ch"))
        let side = try XCTUnwrap(ids.firstIndex(of: "ol_st"))
        let user1 = try XCTUnwrap(ids.firstIndex(of: "u_u1"))
        let answer = try XCTUnwrap(ids.firstIndex(of: "a_a1"))
        let user2 = try XCTUnwrap(ids.firstIndex(of: "u_u2"))
        XCTAssertEqual(chapter, user1 + 1, "divider sits right above the turn")
        XCTAssertEqual(side, answer + 1, "card closes the turn")
        XCTAssertLessThan(side, user2)
        // Outline rows never join a tool group.
        for item in items {
            if case .workActivity(let work) = item {
                XCTAssertFalse(work.block.messageIds.contains("ch"))
                XCTAssertFalse(work.block.messageIds.contains("st"))
            }
        }
        // The side task stays inside the turn chrome; the chapter is its own row.
        let visual = groupConversationTurns(items)
        XCTAssertTrue(visual.contains { $0.id == "ol_ch" })
        XCTAssertTrue(visual.contains { item in
            if case .conversationTurn(let turn) = item { return turn.messageIds.contains("st") }
            return false
        })
    }

    func testAnswerCardsExcludeChaptersAndFollowUpsAndJumpToTheAnswer() throws {
        let messages = [
            try message("u1", "user", order: 1),
            try message("a1", "assistant", order: 2),
            try message("st", "tool", order: 3, presentation: toolPresentation(
                #""sideTask":{"title":"Docs","summary":"s","prompt":"p","status":"offered"}"#)),
            try message("em", "tool", order: 4, presentation: toolPresentation(
                #""emailDraft":{"to":[],"cc":[],"bcc":[],"subject":"S","body":"B","mailtoUrl":"mailto:"}"#)),
            try message("fu", "tool", order: 5, presentation: toolPresentation(
                #""followUps":{"suggestions":["Weiter"]}"#)),
            try message("u2", "user", order: 6),
            try message("st2", "tool", order: 7, presentation: toolPresentation(
                #""sideTask":{"title":"Other","summary":"s","prompt":"p","status":"offered"}"#))
        ]
        let items = ChatTimelineBuilder(mode: .code).build(messages: messages)
        let turn = items.filter { ChatOutlinePlacement.belongsToTurn($0) }
        XCTAssertEqual(ChatOutlinePlacement.answerCards(in: turn).map(\.id), ["st", "em", "st2"])

        func target(_ messageId: String) throws -> String {
            let index = try XCTUnwrap(items.firstIndex { $0.messageIds.contains(messageId) })
            return try XCTUnwrap(ChatOutlinePlacement.jumpTargetId(forBlockAt: index, in: items))
        }
        XCTAssertNil(ChatOutlinePlacement.jumpTargetId(forBlockAt: items.count, in: items))
        XCTAssertNil(ChatOutlinePlacement.jumpTargetId(forBlockAt: -1, in: items))
        XCTAssertEqual(try target("st"), "a_a1")
        XCTAssertEqual(try target("em"), "a_a1")
        XCTAssertEqual(try target("fu"), "ol_fu", "follow-ups stay their own row")
        XCTAssertEqual(try target("st2"), "ol_st2", "a card without an answer in its turn stays its own row")
    }

    func testJumpTargetsOfBlocksWithoutARowOfTheirOwnAreTheTurnRow() throws {
        let messages = [
            try message("u1", "user", order: 1),
            try message("m2", "tool", order: 2),
            try message("m3", "assistant", order: 3),
            try message("m4", "tool", order: 4),
            try message("m5", "assistant", order: 5),
            try message("u6", "user", order: 6),
            try message("m7", "assistant", order: 7)
        ]
        let items = ChatTimelineBuilder(mode: .code).build(messages: messages)
        func target(_ messageId: String) throws -> String {
            let index = try XCTUnwrap(items.firstIndex { $0.messageIds.contains(messageId) })
            return try XCTUnwrap(ChatOutlinePlacement.jumpTargetId(forBlockAt: index, in: items))
        }
        let rows = Set(groupConversationTurns(items).map(\.id))
        XCTAssertEqual(try target("m2"), "turn_m2", "a tool block is drawn on the steps rail")
        XCTAssertEqual(try target("m4"), "turn_m2")
        XCTAssertEqual(try target("m3"), "turn_m2", "a between-tool sentence has no bubble of its own")
        XCTAssertEqual(try target("m5"), "a_m5", "the answer keeps its own row")
        XCTAssertEqual(try target("u1"), "u_u1")
        XCTAssertEqual(try target("m7"), "a_m7", "a lone answer is its own row")
        for id in ["u1", "m2", "m3", "m4", "m5", "u6", "m7"] {
            let target = try target(id)
            let drawn = rows.contains(target) || items.contains { $0.id == target }
            XCTAssertTrue(drawn, "\(id) -> \(target)")
        }
    }

    // MARK: Browser input

    func testClickMapsThroughAspectFitRect() {
        // 1000×500 frame in a 500×600 pane → drawn 500×250 at the top.
        let rect = BrowserPaneGeometry.imageRect(container: CGSize(width: 500, height: 600),
                                                 imageSize: CGSize(width: 1000, height: 500))
        XCTAssertEqual(rect, CGRect(x: 0, y: 0, width: 500, height: 250))
        let point = BrowserPaneGeometry.viewportPoint(local: CGPoint(x: 250, y: 100), imageRect: rect,
                                                      viewport: CGSize(width: 1000, height: 500))
        XCTAssertEqual(point, CGPoint(x: 500, y: 200))
        XCTAssertNil(BrowserPaneGeometry.viewportPoint(local: CGPoint(x: 250, y: 400), imageRect: rect,
                                                       viewport: CGSize(width: 1000, height: 500)))

        // Pillarboxed: 400×400 frame in an 800×400 pane is centered.
        let centered = BrowserPaneGeometry.imageRect(container: CGSize(width: 800, height: 400),
                                                     imageSize: CGSize(width: 400, height: 400))
        XCTAssertEqual(centered.minX, 200)
        XCTAssertEqual(BrowserPaneGeometry.viewportPoint(local: CGPoint(x: 300, y: 50), imageRect: centered,
                                                         viewport: CGSize(width: 400, height: 400)),
                       CGPoint(x: 100, y: 50))
    }

    func testWheelUsesWebSignAndScaleIsCapped() {
        let delta = BrowserPaneGeometry.wheelDelta(scrollingDeltaX: 0, scrollingDeltaY: -12, precise: true)
        XCTAssertEqual(delta.height, 12, "scrolling down is a positive deltaY")
        XCTAssertEqual(BrowserPaneGeometry.wheelDelta(scrollingDeltaX: 0, scrollingDeltaY: -1, precise: false).height, 40)
        XCTAssertEqual(BrowserPaneGeometry.deviceScaleFactor(backingScale: 3), 2)
        XCTAssertEqual(BrowserPaneGeometry.deviceScaleFactor(backingScale: 1), 1)
    }

    func testKeysMapToPlaywrightNames() {
        typealias M = BrowserPaneKeyMapping
        XCTAssertEqual(M.input(keyCode: 36, characters: "\r", charactersIgnoringModifiers: "\r", modifiers: []), .key("Enter"))
        XCTAssertEqual(M.input(keyCode: 123, characters: nil, charactersIgnoringModifiers: nil, modifiers: []), .key("ArrowLeft"))
        XCTAssertEqual(M.input(keyCode: 48, characters: "\t", charactersIgnoringModifiers: "\t", modifiers: [.shift]), .key("Shift+Tab"))
        XCTAssertEqual(M.input(keyCode: 0, characters: "a", charactersIgnoringModifiers: "a", modifiers: [.command]), .key("Meta+a"))
        XCTAssertEqual(M.input(keyCode: 0, characters: "A", charactersIgnoringModifiers: "A", modifiers: [.shift]), .text("A"))
        XCTAssertNil(M.input(keyCode: 122, characters: "\u{F704}", charactersIgnoringModifiers: "\u{F704}", modifiers: []))
        XCTAssertEqual(BrowserPaneUserInput.click(x: 1, y: 2, button: "left", clickCount: 2).payload["kind"] as? String, "click")
    }

    func testClipboardShortcutsAreCommandKeysAndNeverReachThePageAsKeys() {
        typealias C = BrowserPaneClipboard
        XCTAssertEqual(C.command(charactersIgnoringModifiers: "v", modifiers: [.command]), .paste)
        XCTAssertEqual(C.command(charactersIgnoringModifiers: "V", modifiers: [.command, .shift]), .paste)
        XCTAssertEqual(C.command(charactersIgnoringModifiers: "c", modifiers: [.command]), .copy)
        XCTAssertEqual(C.command(charactersIgnoringModifiers: "x", modifiers: [.command]), .cut)
        XCTAssertNil(C.command(charactersIgnoringModifiers: "c", modifiers: [.command, .shift]))
        XCTAssertNil(C.command(charactersIgnoringModifiers: "v", modifiers: [.command, .option]))
        XCTAssertNil(C.command(charactersIgnoringModifiers: "v", modifiers: [.control]))
        XCTAssertNil(C.command(charactersIgnoringModifiers: "a", modifiers: [.command]))
        XCTAssertEqual(C.pasteInput(text: "Grace Hopper"), .paste("Grace Hopper"))
        XCTAssertNil(C.pasteInput(text: ""))
        XCTAssertNil(C.pasteInput(text: nil))
    }

    func testClipboardInputsGoOutAsTheirOwnEventKinds() {
        XCTAssertEqual(BrowserPaneUserInput.paste("a b").payload["kind"] as? String, "paste")
        XCTAssertEqual(BrowserPaneUserInput.paste("a b").payload["text"] as? String, "a b")
        XCTAssertEqual(BrowserPaneUserInput.copy.payload["kind"] as? String, "copy")
        XCTAssertEqual(BrowserPaneUserInput.cut.payload["kind"] as? String, "cut")
        XCTAssertTrue(BrowserPaneUserInput.cut.answersWithSelection)
        XCTAssertFalse(BrowserPaneUserInput.paste("x").answersWithSelection)
        let answer = WorkbenchActionResult.parse(["success": true, "text": "selected"])
        XCTAssertEqual(answer.text, "selected")
    }

    // MARK: Browser live view

    func testInputQueueNeverMergesAPasteIntoTypedText() {
        var queue = BrowserPaneInputQueue()
        queue.enqueue(.text("a"))
        queue.enqueue(.paste("long"))
        queue.enqueue(.text("b"))
        queue.enqueue(.copy)
        XCTAssertEqual(queue.pending, [.text("a"), .paste("long"), .text("b"), .copy])
    }

    @MainActor
    func testCopyPutsThePagesSelectionOnTheClipboardAfterTheQueuedInput() async throws {
        let client = PickRecordingClient()
        client.copyAnswer = "selected on the page"
        let store = BrowserPaneStore()
        var written: [String] = []
        store.writeClipboard = { written.append($0) }
        store.client = client
        store.open(sessionId: "s1")
        store.setVisible(true, sessionId: "s1")
        store.send(.text("a"))
        store.send(.copy)
        await waitUntil("a written frame") { !written.isEmpty }
        XCTAssertEqual(client.inputs, [.text("a"), .copy])
        XCTAssertEqual(written, ["selected on the page"])
        store.cancelPendingWork()
    }

    func testInputQueueCollapsesBurstsButKeepsOrder() {
        var queue = BrowserPaneInputQueue()
        queue.enqueue(.move(x: 1, y: 1))
        queue.enqueue(.move(x: 2, y: 2))
        queue.enqueue(.wheel(x: 2, y: 2, deltaX: 0, deltaY: 10))
        queue.enqueue(.wheel(x: 3, y: 4, deltaX: 1, deltaY: 15))
        queue.enqueue(.click(x: 3, y: 4, button: "left", clickCount: 1))
        queue.enqueue(.wheel(x: 3, y: 4, deltaX: 0, deltaY: 5))
        queue.enqueue(.text("a"))
        queue.enqueue(.text("b"))
        XCTAssertEqual(queue.pending, [
            .move(x: 2, y: 2),
            .wheel(x: 3, y: 4, deltaX: 1, deltaY: 25),
            .click(x: 3, y: 4, button: "left", clickCount: 1),
            .wheel(x: 3, y: 4, deltaX: 0, deltaY: 5),
            .text("ab")
        ])
        XCTAssertEqual(queue.next(), .move(x: 2, y: 2))
        XCTAssertEqual(queue.pending.count, 4)
    }

    func testFrameLoopPacesOnlyOnFailureOrInBackground() {
        XCTAssertNil(BrowserPaneStore.pause(afterRead: true, appActive: true))
        XCTAssertEqual(BrowserPaneStore.pause(afterRead: true, appActive: false), BrowserPaneStore.backgroundPause)
        XCTAssertEqual(BrowserPaneStore.pause(afterRead: false, appActive: true), BrowserPaneStore.failurePause)
        // Failures in a row back off, capped.
        XCTAssertEqual(
            BrowserPaneStore.pause(afterRead: false, appActive: true, failures: 2), BrowserPaneStore.failurePause * 2)
        XCTAssertEqual(
            BrowserPaneStore.pause(afterRead: false, appActive: true, failures: 40), BrowserPaneStore.maxFailurePause)
    }

    @MainActor
    func testFrameLoopSkipsUndecodableFramesAndResendsTheSizeAfterARestart() async throws {
        let client = ScriptedFrameClient(seqs: [5, 6, 1])
        let store = BrowserPaneStore()
        store.client = client
        store.resize(to: CGSize(width: 640, height: 480), backingScale: 2)
        store.setVisible(true, sessionId: "s1")
        await waitUntil("two resizes and four questions") { client.resizes >= 2 && client.asked.count >= 4 }
        store.setVisible(false, sessionId: nil)
        // Frames that do not decode still move the cursor on: no re-ask of the same frame.
        XCTAssertEqual(Array(client.asked.prefix(4)), [0, 5, 6, 1])
        // seq 1 after 6: the runtime's browser restarted and gets the size again.
        XCTAssertEqual(client.resizes, 2)
    }

    private func frameBody(head: [String: Any], image: Data) throws -> Data {
        let json = try JSONSerialization.data(withJSONObject: head)
        var body = Data([UInt8(json.count >> 24 & 0xff), UInt8(json.count >> 16 & 0xff),
                         UInt8(json.count >> 8 & 0xff), UInt8(json.count & 0xff)])
        body.append(json)
        body.append(image)
        return body
    }

    func testFrameReadDecodesTheBinaryWire() throws {
        let context = try XCTUnwrap(CGContext(
            data: nil, width: 16, height: 8, bitsPerComponent: 8, bytesPerRow: 0,
            space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue))
        let source = try XCTUnwrap(context.makeImage())
        for type in ["public.jpeg", "public.png"] {
            let encoded = NSMutableData()
            let destination = try XCTUnwrap(CGImageDestinationCreateWithData(encoded, type as CFString, 1, nil))
            CGImageDestinationAddImage(destination, source, nil)
            XCTAssertTrue(CGImageDestinationFinalize(destination))
            let body = try frameBody(head: [
                "frame": ["seq": 3, "mime": "image/jpeg", "width": 8, "height": 4,
                          "url": "https://example.com", "title": "Grüße"],
                "state": NSNull()
            ], image: encoded as Data)
            // A slice with a non-zero start index, as URLSession may hand out.
            let read = try XCTUnwrap(BrowserPaneFrameRead.decode(body: (Data([0]) + body).dropFirst()))
            XCTAssertEqual(read.frame?.seq, 3)
            XCTAssertEqual(read.frame?.width, 8, "frame size is CSS px")
            XCTAssertEqual(read.image?.width, 16, "the image keeps its device pixels")
            XCTAssertEqual(read.frame?.title, "Grüße")
        }

        let empty = try XCTUnwrap(BrowserPaneFrameRead.decode(body: frameBody(head: ["frame": NSNull(), "state": NSNull()], image: Data())))
        XCTAssertNil(empty.frame)
        XCTAssertNil(empty.image)
        XCTAssertNil(BrowserPaneFrameRead.decode(body: Data([0, 0, 0, 9, 1])))
    }

    func testBrowserTabsDecodeAndNameThemselves() throws {
        let json = #"{"url":"https://a.example/x","title":"A","loading":false,"canGoBack":false,"canGoForward":false,"viewport":{"width":900,"height":700},"tabs":[{"id":"tab-1","title":"A","url":"https://a.example/x","active":true},{"id":"tab-2","title":"","url":"https://b.example/","active":false},{"id":"tab-3","title":"","url":"about:blank","active":false}]}"#
        let state = try JSONDecoder().decode(BrowserPaneState.self, from: Data(json.utf8))
        XCTAssertEqual(state.tabs?.map(\.displayTitle), ["A", "b.example", "New tab"])
        XCTAssertEqual(state.tabs?.first(where: \.active)?.id, "tab-1")

        // A runtime without tabs still decodes.
        let legacy = #"{"url":"u","title":"t","loading":false,"canGoBack":false,"canGoForward":false,"viewport":{"width":1,"height":1}}"#
        XCTAssertNil(try JSONDecoder().decode(BrowserPaneState.self, from: Data(legacy.utf8)).tabs)
    }

    func testBrowserEmulationDecodesAndSummarizesItself() throws {
        let json = #"{"url":"https://a.example/","title":"A","loading":false,"canGoBack":false,"canGoForward":false,"viewport":{"width":375,"height":812},"emulation":{"device":"mobile","width":375,"height":812,"colorScheme":"dark"}}"#
        let state = try JSONDecoder().decode(BrowserPaneState.self, from: Data(json.utf8))
        XCTAssertEqual(state.viewport.width, 375)
        XCTAssertEqual(state.emulation?.summary, "Phone · 375×812 · Dark")
        XCTAssertEqual(state.emulation?.symbolName, "iphone")

        let custom = BrowserPaneEmulation(device: "custom", width: 500, height: 420)
        XCTAssertEqual(custom.summary, "500×420")
        let schemeOnly = BrowserPaneEmulation(colorScheme: "light")
        XCTAssertEqual(schemeOnly.summary, "Light")
        XCTAssertEqual(schemeOnly.symbolName, "circle.lefthalf.filled")

        // A page that follows the pane carries no emulation.
        let plain = #"{"url":"u","title":"t","loading":false,"canGoBack":false,"canGoForward":false,"viewport":{"width":1,"height":1}}"#
        XCTAssertNil(try JSONDecoder().decode(BrowserPaneState.self, from: Data(plain.utf8)).emulation)
    }

    func testEmulatedPhoneLetterboxesInAWiderPaneAndClicksLand() {
        // The frame is 375×812 CSS px (the emulated viewport), the page area 900×700.
        let frame = CGSize(width: 375, height: 812)
        let rect = BrowserPaneGeometry.imageRect(container: CGSize(width: 900, height: 700), imageSize: frame)
        XCTAssertEqual(rect.height, 700, accuracy: 0.001)
        XCTAssertEqual(rect.minY, 0)
        XCTAssertEqual(rect.minX, (900 - rect.width) / 2, accuracy: 0.001)
        let middle = BrowserPaneGeometry.viewportPoint(local: CGPoint(x: 460, y: 350), imageRect: rect, viewport: frame)
        XCTAssertEqual(middle, CGPoint(x: 199, y: 406))
        XCTAssertNil(BrowserPaneGeometry.viewportPoint(local: CGPoint(x: rect.minX - 5, y: 100), imageRect: rect, viewport: frame))
        XCTAssertNil(BrowserPaneGeometry.viewportPoint(local: CGPoint(x: rect.maxX + 5, y: 100), imageRect: rect, viewport: frame))
    }

    @MainActor
    func testBrowserFullScreenOnlyWhileOpenAndClearedOnClose() {
        let store = BrowserPaneStore()
        store.setExpanded(true, sessionId: "s1")
        XCTAssertFalse(store.isExpanded(for: "s1"), "a closed pane cannot fill the detail")
        store.open(sessionId: "s1")
        store.toggleExpanded(sessionId: "s1")
        XCTAssertTrue(store.isExpanded(for: "s1"))
        XCTAssertFalse(store.isExpanded(for: "s2"), "full screen is per chat")
        store.close(sessionId: "s1")
        store.open(sessionId: "s1")
        XCTAssertFalse(store.isExpanded(for: "s1"), "closing drops full screen")
    }

    @MainActor
    func testElementPickRoutesTheClickAndWaitsForItsChatsComposer() async throws {
        let client = PickRecordingClient()
        let inbox = ComposerReferenceInbox()
        let store = BrowserPaneStore()
        store.client = client
        store.references = inbox
        store.open(sessionId: "s1")
        store.setVisible(true, sessionId: "s1")
        store.setPicking(true, sessionId: "s1")
        XCTAssertTrue(store.isPicking)
        store.send(.click(x: 12, y: 34, button: "left", clickCount: 1))
        await waitUntil("inbox.revision != 0") { inbox.revision != 0 }
        XCTAssertEqual(client.picks.first?.x, 12)
        XCTAssertEqual(client.picks.first?.y, 34)
        XCTAssertTrue(client.inputs.isEmpty, "a picking click never reaches the page")
        XCTAssertFalse(store.isPicking)
        XCTAssertTrue(inbox.take(for: "s2").isEmpty, "picks belong to their chat")
        XCTAssertEqual(inbox.take(for: "s1").map(\.id), ["att-1"], "the pick waits in the composer inbox")
        XCTAssertTrue(inbox.take(for: "s1").isEmpty, "handed over once")
        store.cancelPendingWork()
    }

    @MainActor
    func testTheComposerInboxHoldsEveryReferencePerChatUntilItsComposerTakesThem() {
        let inbox = ComposerReferenceInbox()
        let pick = StoreAttachment(id: "att-1", label: "button · Sign in.md", originalPath: "/tmp/a.md")
        let design = StoreAttachment(id: "att-2", label: "button · Start free trial.md", originalPath: "/tmp/b.md")
        inbox.deliverReference(pick, sessionId: "s1")
        inbox.deliverReference(design, sessionId: "s1")
        inbox.deliverReference(design, sessionId: "")
        XCTAssertEqual(inbox.revision, 2, "a reference without a chat has no composer")
        XCTAssertTrue(inbox.take(for: nil).isEmpty)
        XCTAssertEqual(inbox.take(for: "s1").map(\.id), ["att-1", "att-2"], "browser picks and Ask in chat share one inbox, in order")
        XCTAssertTrue(inbox.take(for: "s1").isEmpty)
    }

    @MainActor
    func testAskingForThePaneMakesWayForItEvenWhenItIsOpenAlready() {
        let store = BrowserPaneStore()
        var asked: [String] = []
        store.onOpen = { asked.append($0) }
        store.open(sessionId: "s1")
        store.open(sessionId: "s1")
        store.open(sessionId: nil)
        XCTAssertEqual(asked, ["s1", "s1"])
    }

    @MainActor
    func testAgentRevealOpensThePaneOnceAndNeverReopensAnOldOne() {
        let store = BrowserPaneStore()
        store.observeReveal(nil, sessionId: "s1", agentRunning: true)
        XCTAssertFalse(store.isOpen(for: "s1"))
        store.observeReveal(1, sessionId: "s1", agentRunning: true)
        XCTAssertTrue(store.isOpen(for: "s1"), "the agent opened a page: show it")
        store.close(sessionId: "s1")
        store.observeReveal(1, sessionId: "s1", agentRunning: true)
        XCTAssertFalse(store.isOpen(for: "s1"), "the same reveal never reopens a closed pane")

        // Another chat, seen only by switching to it: its old reveal is recorded, not shown.
        store.observeReveal(4, sessionId: "s2")
        XCTAssertFalse(store.isOpen(for: "s2"))
        // Back to s1 after the agent revealed again while the user was away.
        store.observeReveal(2, sessionId: "s1")
        XCTAssertTrue(store.isOpen(for: "s1"))
    }

    @MainActor
    func testFirstRevealOfAChatWithoutPaneOpensItWhileTheTurnRuns() {
        let store = BrowserPaneStore()
        // The pane does not exist yet (no number), then the agent's first page launches it as 1.
        store.observeReveal(nil, sessionId: "s1")
        store.observeReveal(1, sessionId: "s1", agentRunning: true)
        XCTAssertTrue(store.isOpen(for: "s1"), "a chat never observed before still opens on its first reveal")

        // A chat switched to while idle, whose pane already counted: recorded only.
        store.observeReveal(1, sessionId: "s2", agentRunning: false)
        XCTAssertFalse(store.isOpen(for: "s2"))
    }

    func testLiveViewRidesItsOwnLane() {
        XCTAssertTrue(IpcActionLane.isLiveView("browserPaneInput"))
        XCTAssertFalse(IpcActionLane.isLiveView("browserPaneNavigate"))
        XCTAssertTrue(IpcActionLane.liveViewMethods.isDisjoint(with: IpcActionLane.controlMethods))
    }

    // MARK: Wire decoding

    func testAgentStateDecodesWorkbenchScalars() throws {
        let base = try PreviewFixtures.decodeAgentState()
        var json = try XCTUnwrap(JSONSerialization.jsonObject(with: JSONEncoder().encode(base)) as? [String: Any])
        json["gitStrip"] = [
            "root": "/r", "repoName": "mokun", "branch": NSNull(), "additions": 3, "deletions": 1,
            "changedFiles": 1, "hasRemote": true, "ahead": NSNull(), "ghAvailable": true,
            "pullRequest": ["number": 7, "url": "https://x/7", "title": "T", "state": "draft", "branch": "b",
                            "checks": ["state": "pending", "total": 1, "passed": 0, "failed": 0, "pending": 1, "failing": []]],
            "care": ["number": 7, "fixChecks": true, "answerComments": false, "pushWithoutAsking": true, "stuckChecks": ["lint"]]
        ]
        json["browserPane"] = [
            "url": "https://example.com", "title": "Example", "loading": false, "canGoBack": true,
            "canGoForward": false, "viewport": ["width": 1280, "height": 800],
            "lastAction": ["actor": "agent", "label": "Clicked “Sign in”", "at": 1_700_000_000_000]
        ]
        json["conversationOutline"] = ["entries": [
            ["anchorMessageId": "m1", "title": "Start", "kind": "request"],
            ["anchorMessageId": "m2", "title": "Build", "summary": "s", "kind": "chapter"]
        ]]
        let state = try JSONDecoder().decode(AgentState.self, from: JSONSerialization.data(withJSONObject: json))
        XCTAssertNil(state.gitStrip?.branch)
        XCTAssertEqual(state.gitStrip?.pullRequest?.checks.state, "pending")
        XCTAssertEqual(state.gitStrip?.care?.options, .init(fixChecks: true, answerComments: false, pushWithoutAsking: true))
        XCTAssertEqual(state.gitStrip?.care?.stuckChecks, ["lint"])
        XCTAssertEqual(state.browserPane?.viewport.width, 1280)
        XCTAssertEqual(state.browserPane?.lastAction?.actor, "agent")
        XCTAssertEqual(state.conversationOutline?.entries.map(\.isChapter), [false, true])

        // A malformed newer shape never drops the snapshot.
        json["gitStrip"] = ["repoName": 5]
        let tolerant = try JSONDecoder().decode(AgentState.self, from: JSONSerialization.data(withJSONObject: json))
        XCTAssertNil(tolerant.gitStrip)
    }

    @MainActor
    func testPatchAppliesAndClearsWorkbenchScalars() throws {
        let base = try PreviewFixtures.decodeAgentState()
        let patched = AgentStatePatchPlane.apply(
            ["conversationOutline": ["entries": [["anchorMessageId": "a", "title": "A", "kind": "chapter"]]]],
            to: base
        )
        XCTAssertEqual(patched.conversationOutline?.entries.first?.title, "A")
        XCTAssertNil(AgentStatePatchPlane.apply(["conversationOutline": NSNull()], to: patched).conversationOutline)
    }

    func testPresentationDecodesChapterAndSideTask() throws {
        let side = try message("st", "tool", order: 1, presentation: toolPresentation(
            #""sideTask":{"title":"Docs","summary":"s","prompt":"p","status":"started","sessionId":"s2"}"#))
        XCTAssertEqual(side.presentation?.sideTask?.sessionId, "s2")
        XCTAssertTrue(side.isOutlineRow)
        let chapter = try message("ch", "tool", order: 2, presentation: toolPresentation(#""chapter":{"title":"Setup","summary":"why"}"#))
        XCTAssertEqual(chapter.presentation?.chapter?.summary, "why")
        XCTAssertNotNil(OutlineRowPresentation(message: chapter)?.isChapter)
    }
}

/// Records the picker calls; everything else answers inertly.
@MainActor
private final class PickRecordingClient: BrowserPaneClient {
    var picks: [(x: Double, y: Double)] = []
    var inputs: [BrowserPaneUserInput] = []
    /// What the runtime answers a copy / cut with.
    var copyAnswer: String?

    func browserPaneNavigate(url: String?, action: String?, tabId: String?, sessionId: String?) async -> WorkbenchActionResult {
        WorkbenchActionResult(success: true, reason: nil)
    }
    func browserPaneInput(_ input: BrowserPaneUserInput, sessionId: String?) async -> WorkbenchActionResult {
        inputs.append(input)
        return WorkbenchActionResult(success: true, reason: nil, text: input.answersWithSelection ? copyAnswer : nil)
    }
    func browserPaneResize(width: Int, height: Int, deviceScaleFactor: Double, sessionId: String?) async -> Bool { true }
    func browserPaneSetPicking(_ picking: Bool, sessionId: String?) async -> WorkbenchActionResult {
        WorkbenchActionResult(success: true, reason: nil)
    }
    func browserPanePickElement(x: Double, y: Double, sessionId: String?) async -> AttachActionOutcome {
        picks.append((x, y))
        return .attached(StoreAttachment(id: "att-1", label: "button · Sign in.md", originalPath: "/tmp/a.md"))
    }
    func readBrowserPaneFrame(afterSeq: Int?, waitMs: Int, sessionId: String?) async -> BrowserPaneFrameRead? {
        try? await Task.sleep(for: .milliseconds(200))
        return nil
    }
}


/// Answers frame polls from a script (images that do not decode) and counts resizes.
@MainActor
private final class ScriptedFrameClient: BrowserPaneClient {
    var seqs: [Int]
    var asked: [Int] = []
    var resizes = 0

    init(seqs: [Int]) { self.seqs = seqs }

    func browserPaneNavigate(url: String?, action: String?, tabId: String?, sessionId: String?) async -> WorkbenchActionResult {
        WorkbenchActionResult(success: true, reason: nil)
    }
    func browserPaneInput(_ input: BrowserPaneUserInput, sessionId: String?) async -> WorkbenchActionResult {
        WorkbenchActionResult(success: true, reason: nil)
    }
    func browserPaneResize(width: Int, height: Int, deviceScaleFactor: Double, sessionId: String?) async -> Bool {
        resizes += 1
        return true
    }
    func browserPaneSetPicking(_ picking: Bool, sessionId: String?) async -> WorkbenchActionResult {
        WorkbenchActionResult(success: true, reason: nil)
    }
    func browserPanePickElement(x: Double, y: Double, sessionId: String?) async -> AttachActionOutcome {
        .rejected(code: nil, reason: "unused")
    }
    func readBrowserPaneFrame(afterSeq: Int?, waitMs: Int, sessionId: String?) async -> BrowserPaneFrameRead? {
        asked.append(afterSeq ?? 0)
        // Slower than the resize debounce, so the first size is out before the restart.
        try? await Task.sleep(for: .milliseconds(200))
        let state = BrowserPaneState(
            url: "https://a.example/", title: "A", loading: false, canGoBack: false, canGoForward: false,
            viewport: BrowserPaneViewport(width: 640, height: 480))
        guard !seqs.isEmpty else { return BrowserPaneFrameRead(frame: nil, image: nil, state: state) }
        let seq = seqs.removeFirst()
        let frame = BrowserPaneFrame(seq: seq, mime: "image/jpeg", width: 640, height: 480, url: "https://a.example/", title: "A")
        return BrowserPaneFrameRead(frame: frame, image: nil, state: state)
    }
}

/// Browser workflow menu wire decoding (`browserPaneWorkflows`).
final class BrowserWorkflowTests: XCTestCase {
    func testParseListKeepsValidSummaries() {
        let raw: [String: Any] = [
            "success": true,
            "workflows": [
                ["name": "Login", "stepCount": 3, "updatedAt": 42],
                ["name": "", "stepCount": 1, "updatedAt": 1],
                ["stepCount": 2]
            ]
        ]
        XCTAssertEqual(
            BrowserWorkflowSummary.parseList(raw),
            [BrowserWorkflowSummary(name: "Login", stepCount: 3, updatedAt: 42)]
        )
    }

    func testParseListHandlesMissingOrMalformedData() {
        XCTAssertEqual(BrowserWorkflowSummary.parseList(nil), [])
        XCTAssertEqual(BrowserWorkflowSummary.parseList(["workflows": "nope"]), [])
        XCTAssertEqual(
            BrowserWorkflowSummary.parseList(["workflows": [["name": "Flow"]]]),
            [BrowserWorkflowSummary(name: "Flow", stepCount: 0, updatedAt: 0)]
        )
    }
}
