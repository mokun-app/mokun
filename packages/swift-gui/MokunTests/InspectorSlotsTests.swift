import XCTest
@testable import Mokun

@MainActor
final class InspectorSlotsTests: XCTestCase {
    private func slots(_ facts: InspectorSlotFacts) -> [InspectorSlot] { InspectorSlot.all(facts) }

    func testCodeKeepsFourFixedSlotsWhateverIsEmpty() {
        let order: [InspectorTab] = [.folder, .changes, .agents, .background]
        XCTAssertEqual(slots(InspectorSlotFacts(mode: .code)).map(\.tab), order)
        XCTAssertEqual(
            slots(InspectorSlotFacts(
                mode: .code, folderAvailable: true, isGitRepository: true,
                hasSubAgents: true, hasBackgroundTasks: true
            )).map(\.tab),
            order
        )
    }

    func testChatHasNoChangesSlotAndBackgroundOnlyWhileThereIsBackgroundWork() {
        XCTAssertEqual(slots(InspectorSlotFacts(mode: .chat)).map(\.tab), [.overview, .folder, .agents])
        let busy = slots(InspectorSlotFacts(
            mode: .chat, folderAvailable: true, isGitRepository: true,
            hasBackgroundTasks: true, runningBackgroundTasks: 2
        ))
        XCTAssertEqual(busy.map(\.tab), [.overview, .folder, .agents, .background])
        XCTAssertEqual(busy.last?.badge, 2)
        XCTAssertTrue(busy.last?.isEnabled == true)
    }

    func testOnlyOverviewIsEnabledWithoutContent() {
        let empty = slots(InspectorSlotFacts(mode: .chat))
        XCTAssertEqual(empty.filter(\.isEnabled).map(\.tab), [.overview])
        XCTAssertNil(empty[0].disabledReason)
    }

    func testEachDisabledSlotNamesItsReason() {
        let chat = slots(InspectorSlotFacts(mode: .chat))
        XCTAssertEqual(chat[1].disabledReason, "No folder attached")
        XCTAssertEqual(chat[2].disabledReason, "No sub-agents in this chat yet")
        let code = slots(InspectorSlotFacts(mode: .code))
        XCTAssertEqual(code[0].disabledReason, "No project")
        XCTAssertEqual(code[1].disabledReason, "Not a git repository")
        XCTAssertEqual(code[3].disabledReason, "No background tasks")
    }

    func testChangesNeedsTheFolderItDiffsAndARepository() {
        XCTAssertFalse(slots(InspectorSlotFacts(mode: .code, isGitRepository: true))[1].isEnabled)
        XCTAssertFalse(slots(InspectorSlotFacts(mode: .code, folderAvailable: true))[1].isEnabled)
        XCTAssertTrue(slots(InspectorSlotFacts(mode: .code, folderAvailable: true, isGitRepository: true))[1].isEnabled)
    }

    func testRunningCountsRideOnTheirSlotsOnlyWhileEnabled() {
        let busy = slots(InspectorSlotFacts(
            mode: .code, hasSubAgents: true, runningSubAgents: 2,
            hasBackgroundTasks: true, runningBackgroundTasks: 1
        ))
        XCTAssertEqual(busy[2].badge, 2)
        XCTAssertEqual(busy[3].badge, 1)
        XCTAssertEqual(busy[0].badge, 0)
        let stale = slots(InspectorSlotFacts(mode: .code, runningSubAgents: 3, runningBackgroundTasks: 3))
        XCTAssertEqual(stale.map(\.badge), [0, 0, 0, 0])
    }

    func testAnOlderRuntimeWithoutRepoFallsBackToTheLocalProbe() {
        XCTAssertTrue(InspectorSlotsModel.repositoryVerdict(runtime: nil, localProbe: true))
        XCTAssertFalse(InspectorSlotsModel.repositoryVerdict(runtime: nil, localProbe: false))
        XCTAssertFalse(InspectorSlotsModel.repositoryVerdict(runtime: false, localProbe: true), "the runtime's answer wins")
        XCTAssertTrue(InspectorSlotsModel.repositoryVerdict(runtime: true, localProbe: false))
    }

    func testChangesPollCarriesTheRepoVerdict() async throws {
        let api = MokunAPIService.shared
        let withRepo = Data(#"{"id":"1","result":{"success":true,"repo":false,"files":[]}}"#.utf8)
        guard case .changed(let files, _, let repo, _) = try await api.decodeWorkspaceGitChangesResult(withRepo) else {
            return XCTFail("expected a changed poll")
        }
        XCTAssertTrue(files.isEmpty)
        XCTAssertEqual(repo, false)
        let old = Data(#"{"id":"1","result":{"success":true,"revision":"r1","files":[]}}"#.utf8)
        guard case .changed(_, _, let missing, _) = try await api.decodeWorkspaceGitChangesResult(old) else {
            return XCTFail("expected a changed poll")
        }
        XCTAssertNil(missing, "no repo field: the client probes as before")
    }

    func testTheHeaderLeavesTheTitleRoomInTheNarrowestColumn() {
        let buttons = 5 * RightInspectorMetrics.slotButtonSize + 4 * RightInspectorMetrics.slotButtonGap
        let room = MainShellLayout.inspectorWidthRange.minimum - 20 - buttons - RightInspectorMetrics.headerInset * 2
        XCTAssertGreaterThanOrEqual(room, 60, "\"Sub-Agents\" truncates, but the title stays readable")
    }

    func testTheSubAgentsSlotIsARobotNotACup() {
        XCTAssertEqual(InspectorTab.agents.icon, MokunSymbol.robot)
        XCTAssertNotNil(MokunSymbol.phosphorScalar(MokunSymbol.robot))
    }

    // MARK: - Rail

    func testTheRailStandsInForAColumnWithoutRoom() {
        XCTAssertTrue(InspectorPresence.showsRail(supportsInspector: true, columnShown: false, mode: "auto", hasContent: true))
        XCTAssertFalse(InspectorPresence.showsRail(supportsInspector: true, columnShown: true, mode: "auto", hasContent: true))
        XCTAssertFalse(InspectorPresence.showsRail(supportsInspector: true, columnShown: false, mode: "hidden", hasContent: true), "the toggle hides it fully")
        XCTAssertFalse(InspectorPresence.showsRail(supportsInspector: false, columnShown: false, mode: "shown", hasContent: true))
        XCTAssertFalse(InspectorPresence.showsRail(supportsInspector: true, columnShown: false, mode: "auto", hasContent: false), "nothing to show yet")
        XCTAssertTrue(InspectorPresence.showsRail(supportsInspector: true, columnShown: false, mode: "shown", hasContent: false))
    }

    func testTheToggleOpensTheColumnWhenItFitsElseTheRailOrNothing() {
        typealias P = InspectorPresence
        XCTAssertEqual(P.toggleAction(columnShown: true, forcedColumnFits: true, railShown: false), .hide)
        XCTAssertEqual(P.toggleAction(columnShown: false, forcedColumnFits: true, railShown: true), .showColumn)
        XCTAssertEqual(P.toggleAction(columnShown: false, forcedColumnFits: false, railShown: true), .hide)
        XCTAssertEqual(P.toggleAction(columnShown: false, forcedColumnFits: false, railShown: false), .showRail)
    }

    func testOpeningByHandInChatRevealsOneChatAndLeavesTheModeOnAuto() {
        typealias P = InspectorPresence
        let chat = P.manualOpen(surface: .chat, sessionId: "s1")
        XCTAssertEqual(chat.mode, "auto")
        XCTAssertEqual(chat.revealedFor, "s1")
        XCTAssertEqual(P.effectiveMode(stored: chat.mode, revealedFor: chat.revealedFor, sessionId: "s1"), "shown")
        XCTAssertEqual(P.effectiveMode(stored: "auto", revealedFor: "s1", sessionId: "s2"), "auto", "another chat starts closed again")
        XCTAssertEqual(P.effectiveMode(stored: "hidden", revealedFor: "s1", sessionId: "s1"), "hidden", "closing wins")
        XCTAssertEqual(P.effectiveMode(stored: "auto", revealedFor: nil, sessionId: nil), "auto")
        XCTAssertEqual(P.manualOpen(surface: .chat, sessionId: nil).revealedFor, "")
        XCTAssertEqual(P.effectiveMode(stored: "auto", revealedFor: "", sessionId: nil), "shown")
    }

    func testOpeningByHandInCodeKeepsTheForcedMode() {
        let code = InspectorPresence.manualOpen(surface: .code, sessionId: "s1")
        XCTAssertEqual(code.mode, "shown")
        XCTAssertNil(code.revealedFor)
    }

    func testAnEmptyAutoInspectorStaysClosedUntilRevealed() {
        func closed(_ mode: String) -> Bool {
            !MainShellLayout.resolve(
                windowWidth: 1600, inspectorMode: mode, surface: .chat, supportsInspector: true, inspectorHasContent: false
            ).showsRightInspector
        }
        XCTAssertTrue(closed("auto"))
        XCTAssertFalse(closed(InspectorPresence.effectiveMode(stored: "auto", revealedFor: "s1", sessionId: "s1")))
    }

    func testTheRailLeavesTheDetailItsMinimumWidthAtTheSmallestWindow() {
        let layout = MainShellLayout.resolve(
            windowWidth: MainShellLayout.minimumWindowSize.width - RightInspectorMetrics.railWidth,
            inspectorMode: "auto",
            supportsInspector: true
        )
        XCTAssertGreaterThanOrEqual(layout.middleWidth, MainShellLayout.minimumDetailWidth)
    }

    // MARK: - Overview

    func testDisclosureStartsWithPlanAndFilesOpenAndRemembersPerChat() {
        var chat = OverviewDisclosure()
        XCTAssertEqual(chat.open, [.plan, .files])
        chat.toggle(.plan)
        XCTAssertEqual(chat.open, [.files])

        let store = OverviewDisclosureStore()
        store.toggle(.sources, in: "chat-a")
        store.toggle(.files, in: "chat-a")
        XCTAssertTrue(store.isOpen(.sources, in: "chat-a"))
        XCTAssertFalse(store.isOpen(.files, in: "chat-a"))
        XCTAssertFalse(store.isOpen(.sources, in: "chat-b"), "another chat keeps its own state")
        XCTAssertTrue(store.isOpen(.files, in: "chat-b"))
        XCTAssertFalse(store.isOpen(.sources, in: nil))
    }
}
