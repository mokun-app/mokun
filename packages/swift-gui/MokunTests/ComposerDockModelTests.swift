import SwiftUI
import XCTest
@testable import Mokun

/// The field holds the keyboard while a question stands over the empty message.
@MainActor
final class ComposerQuestionKeyTests: XCTestCase {
    private func press(_ key: String, code: UInt16, in window: NSWindow) {
        let event = NSEvent.keyEvent(
            with: .keyDown, location: .zero, modifierFlags: [], timestamp: 0, windowNumber: window.windowNumber,
            context: nil, characters: key, charactersIgnoringModifiers: key, isARepeat: false, keyCode: code)!
        window.firstResponder?.keyDown(with: event)
    }

    func testReturnAndDigitsAnswerFromTheEmptyField() async throws {
        var answered: [String] = []
        var sent = 0
        let question = HStack {
            Button("Allow once") { answered.append("return") }.keyboardShortcut(.return, modifiers: [])
            Button("Second") { answered.append("2") }.keyboardShortcut("2", modifiers: [])
        }
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 400, height: 200), styleMask: [.titled], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        let root = NSView(frame: window.contentLayoutRect)
        let host = NSHostingView(rootView: question)
        host.frame = NSRect(x: 0, y: 100, width: 400, height: 80)
        let field = SendableTextView(frame: NSRect(x: 0, y: 0, width: 400, height: 60))
        field.onSend = { sent += 1 }
        root.addSubview(host)
        root.addSubview(field)
        window.contentView = root
        window.makeFirstResponder(field)
        try await Task.sleep(for: .milliseconds(100))

        press("\r", code: 36, in: window)
        XCTAssertEqual(sent, 1, "no question waits")
        field.keys.answersQuestion = true
        press("\r", code: 36, in: window)
        press("2", code: 19, in: window)
        XCTAssertEqual(answered, ["return", "2"])
        press("7", code: 26, in: window)
        XCTAssertEqual(field.string, "7", "a digit nobody waits for is text")
        press("\r", code: 36, in: window)
        XCTAssertEqual(answered.count, 2)
        XCTAssertEqual(sent, 2)
        window.close()
    }
}

final class ComposerDockSelectionTests: XCTestCase {
    func testTheMostUrgentSectionIsOpen() {
        XCTAssertEqual(ComposerDockSelection.expanded(present: [.queue, .notices], pinned: nil), .queue)
        XCTAssertEqual(ComposerDockSelection.expanded(present: [.queue, .permission, .notices], pinned: nil), .permission)
        XCTAssertEqual(ComposerDockSelection.expanded(present: [.question, .permission], pinned: nil), .permission)
        XCTAssertNil(ComposerDockSelection.expanded(present: [], pinned: nil))
    }

    func testAPickedTabOpensWhileItIsStillPresent() {
        XCTAssertEqual(ComposerDockSelection.expanded(present: [.permission, .queue], pinned: .queue), .queue)
        XCTAssertEqual(ComposerDockSelection.expanded(present: [.permission], pinned: .queue), .permission)
    }

    func testTabsAreTheOtherSectionsMostUrgentFirst() {
        let tabs = ComposerDockSelection.tabs(present: [.notices, .permission, .queue], expanded: .permission)
        XCTAssertEqual(tabs, [.queue, .notices])
    }

    func testAPickSurvivesUntilSomethingMoreUrgentArrives() {
        XCTAssertEqual(
            ComposerDockSelection.reconcilePin(pinned: .queue, previous: [.queue, .notices], current: [.queue, .notices]),
            .queue
        )
        XCTAssertEqual(
            ComposerDockSelection.reconcilePin(pinned: .queue, previous: [.queue], current: [.queue, .notices]),
            .queue
        )
        XCTAssertNil(
            ComposerDockSelection.reconcilePin(pinned: .queue, previous: [.queue], current: [.queue, .permission])
        )
    }

    func testAPickForAGoneSectionIsDropped() {
        XCTAssertNil(ComposerDockSelection.reconcilePin(pinned: .queue, previous: [.queue, .permission], current: [.permission]))
    }
}

final class ComposerDockNoticeTests: XCTestCase {
    func testNoNoticesWhenConnectedAndClean() {
        XCTAssertTrue(ComposerDockNotice.rows(isConnected: true, providerHealth: .healthy, general: nil, git: nil, dictation: nil).isEmpty)
        XCTAssertTrue(ComposerDockNotice.rows(isConnected: true, providerHealth: .healthy, general: "", git: nil, dictation: nil).isEmpty)
    }

    func testOfflineComesFirstAndCannotBeDismissed() {
        let rows = ComposerDockNotice.rows(isConnected: false, providerHealth: .healthy, general: "Could not attach", git: nil, dictation: nil)
        XCTAssertEqual(rows.map(\.source), [.offline, .general])
        XCTAssertFalse(rows[0].isDismissible)
        XCTAssertTrue(rows[1].isDismissible)
    }

    func testAnUnreachableProviderSitsBehindOfflineAndOnlyDownCounts() {
        let down = ComposerDockNotice.rows(isConnected: false, providerHealth: .down, general: "x", git: nil, dictation: nil)
        XCTAssertEqual(down.map(\.source), [.offline, .provider, .general])
        XCTAssertFalse(down[1].isDismissible)
        for health in [ProviderHealth.healthy, .degraded] {
            XCTAssertTrue(ComposerDockNotice.rows(isConnected: true, providerHealth: health, general: nil, git: nil, dictation: nil).isEmpty)
        }
        XCTAssertTrue(ComposerDockNotice.rows(isConnected: true, providerHealth: nil, general: nil, git: nil, dictation: nil).isEmpty)
    }

    func testErrorsKeepTheirSourceOrder() {
        let rows = ComposerDockNotice.rows(isConnected: true, providerHealth: .healthy, general: "a", git: "b", dictation: "c")
        XCTAssertEqual(rows.map(\.source), [.general, .git, .dictation])
        XCTAssertEqual(rows.map(\.message), ["a", "b", "c"])
        XCTAssertEqual(Set(rows.map(\.id)).count, 3)
    }

    func testTalkFailureIsOneDismissibleRowAfterTheOthers() {
        let rows = ComposerDockNotice.rows(isConnected: true, providerHealth: .healthy, general: nil, git: nil, dictation: "c", talk: "t")
        XCTAssertEqual(rows.map(\.source), [.dictation, .talk])
        XCTAssertTrue(rows.allSatisfy(\.isDismissible))
    }

    func testAMessageThatMayHaveArrivedIsOneDismissibleRow() {
        let rows = ComposerDockNotice.rows(
            isConnected: true, providerHealth: .healthy, general: nil, git: nil, dictation: nil, mayHaveArrived: true
        )
        XCTAssertEqual(rows.map(\.source), [.mayHaveArrived])
        XCTAssertTrue(rows[0].isDismissible)
    }
}

final class PermissionAlwaysOptionTests: XCTestCase {
    private func decode(_ json: String) throws -> PendingPermission {
        try JSONDecoder().decode(PendingPermission.self, from: Data(json.utf8))
    }

    func testTheRuntimesScopesKeepTheirOrderAndKinds() throws {
        let permission = try decode("""
        {"toolCallId":"c1","toolName":"shell_exec","reason":"run it","presentation":{
          "title":"Run this command?","subtitle":"shell exec","preview":"npm test","alwaysLabel":"Always",
          "alwaysOptions":[
            {"id":"path","kind":"path","label":"Anything inside /tmp/out","help":"h","value":"/tmp/out"},
            {"id":"rule","kind":"rule","label":"Always on shop.example.com","help":"h","value":"browser:shop.example.com"},
            {"id":"prefix","kind":"prefix","label":"Commands starting with npm test","help":"h","value":"npm test","values":["npm test","npm"]}
          ]}}
        """)
        let options = try XCTUnwrap(permission.presentation?.alwaysOptions)
        XCTAssertEqual(options.map(\.kind), [.path, .rule, .prefix])
        XCTAssertEqual(options[0].names, ["/tmp/out"])
        XCTAssertEqual(options[2].names, ["npm test", "npm"])
    }

    func testChoicesThatDifferOnlyInReachStandUnderOneHeading() throws {
        let permission = try decode("""
        {"toolCallId":"c1","toolName":"shell_exec","reason":"run it","presentation":{
          "title":"Run this command?","subtitle":"","preview":"npm test","alwaysLabel":"Always allow",
          "alwaysOptions":[
            {"id":"rule","kind":"rule","label":"npm: for this chat only","help":"h","value":"session-shell:x"},
            {"id":"prefix","kind":"prefix","label":"In this project: npm test","help":"h","value":"npm test",
             "scope":"project","group":"npm test","shortLabel":"In this project"},
            {"id":"prefix-everywhere","kind":"prefix","label":"In all projects: npm test","help":"h","value":"npm test",
             "scope":"global","group":"npm test","shortLabel":"In all projects"}
          ]}}
        """)
        let sections = PermissionAlwaysOption.sections(try XCTUnwrap(permission.presentation?.alwaysOptions))
        XCTAssertEqual(sections.map(\.heading), [nil, "npm test"])
        XCTAssertEqual(sections.map { $0.options.map(\.scope) }, [[nil], ["project", "global"]])
    }

    func testAnMcpToolIsOfferedAsTheToolNotAsACommand() throws {
        let permission = try decode("""
        {"toolCallId":"c1","toolName":"mcp_github_search","reason":"Search","presentation":{
          "title":"Approval needed","subtitle":"Github · Search","alwaysLabel":"Always",
          "alwaysOptions":[{"id":"mcpTool","kind":"mcpTool","label":"This tool: Github · Search","help":"h",
            "value":"mcp_github_search","values":["mcp_github_search"]}]}}
        """)
        XCTAssertEqual(permission.presentation?.alwaysOptions.first?.kind, .mcpTool)
        XCTAssertEqual(permission.presentation?.alwaysOptions.first?.names, ["mcp_github_search"])
    }

    func testAFlaggedCallCarriesNoScopeToGrant() throws {
        let permission = try decode("""
        {"toolCallId":"c1","toolName":"shell_exec","reason":"rm","safetyLevel":"destructive","presentation":{
          "title":"Run this command?","subtitle":"shell exec","preview":"rm -rf x","alwaysLabel":"Always","alwaysOptions":[]}}
        """)
        XCTAssertEqual(permission.presentation?.alwaysOptions, [])
    }
}

final class ComposerPlanTests: XCTestCase {
    private func todos(_ statuses: [String]) -> [TodoItem] {
        statuses.enumerated().map { TodoItem(id: "t\($0.offset)", content: "Step \($0.offset)", status: $0.element) }
    }

    func testThePlanIsTheLeastUrgentSection() {
        XCTAssertEqual(ComposerDockSelection.expanded(present: [.plan], pinned: nil), .plan)
        XCTAssertEqual(ComposerDockSelection.expanded(present: [.plan, .notices], pinned: nil), .notices)
        XCTAssertEqual(ComposerDockSelection.tabs(present: [.plan, .question], expanded: .question), [.plan])
        XCTAssertEqual(ComposerDockSelection.expanded(present: [.plan, .question], pinned: .plan), .plan)
    }

    func testAnAnsweredQuestionHandsTheDockBackToThePlan() {
        XCTAssertNil(ComposerDockSelection.reconcilePin(pinned: .plan, previous: [.plan], current: [.plan, .question]))
        XCTAssertEqual(ComposerDockSelection.expanded(present: [.plan], pinned: nil), .plan)
    }

    func testSummaryNamesTheStepInPlay() {
        let running = ComposerPlanSummary(todos: todos(["completed", "in_progress", "pending"]))
        XCTAssertEqual(running.progressLabel, "1/3")
        XCTAssertEqual(running.current, "Step 1")
        XCTAssertFalse(running.allDone)
        let next = ComposerPlanSummary(todos: todos(["completed", "pending"]))
        XCTAssertEqual(next.current, "Step 1")
    }

    func testTheLineNamesTheLastStepEvenWhenTheRailShowsIt() {
        let last = todos(["completed", "completed", "in_progress"])
        let inRail = ComposerPlanSummary(todos: last, railTodoId: "t2")
        XCTAssertEqual(inRail.lineStep, "Step 2")
        XCTAssertFalse(inRail.lineStepIsNext)
        let settled = ComposerPlanSummary(todos: todos(["completed", "completed", "completed"]), railTodoId: "t2")
        XCTAssertNil(settled.lineStep)
        let middle = ComposerPlanSummary(todos: todos(["completed", "in_progress", "pending"]), railTodoId: "t1")
        XCTAssertEqual(middle.lineStep, "Step 2")
        XCTAssertTrue(middle.lineStepIsNext)
        XCTAssertNil(ComposerPlanSummary(todos: todos(["completed"])).lineStep)
    }

    func testAFinishedPlanIsDoneAndNeverBackInProgress() {
        let done = todos(["completed", "completed", "completed"])
        let summary = ComposerPlanSummary(todos: done)
        XCTAssertTrue(summary.allDone)
        XCTAssertEqual(summary.progressLabel, "3/3")
        XCTAssertEqual(summary.countedStatuses, ["completed", "completed", "completed"])
        XCTAssertEqual(summary.current, "Step 2")
    }

    func testAnEarlierSubmitsPlanIsHistoryNotTheStepInPlay() {
        let earlier = (0..<3).map { TodoItem(id: "t\($0)", content: "Step \($0)", status: $0 == 2 ? "in_progress" : "completed", current: false) }
        let summary = ComposerPlanSummary(todos: earlier, railTodoId: "t2")
        XCTAssertEqual(summary.countedStatuses, ["completed", "completed", "pending"])
        XCTAssertFalse(summary.railShowsCurrent)
        XCTAssertNil(summary.next)
        XCTAssertFalse(summary.allDone)
        XCTAssertEqual(effectiveTodoStatus(earlier[2]), "pending")
    }

    func testSendingPastAFinishedPlanHidesItUntilItChanges() {
        let done = todos(["completed", "cancelled"])
        let dismissed = ComposerPlanVisibility.dismissalOnSend(sessionId: "s1", todos: done)
        XCTAssertNotNil(dismissed)
        func shown(_ list: [TodoItem], session: String = "s1") -> Bool {
            ComposerPlanVisibility.isShown(
                todoCount: list.count,
                planLooksUnsynced: false,
                signature: ComposerPlanVisibility.signature(sessionId: session, todos: list),
                dismissed: dismissed
            )
        }
        XCTAssertFalse(shown(done))
        XCTAssertTrue(shown(todos(["completed", "cancelled", "pending"])))
        XCTAssertTrue(shown(done, session: "s2"))
    }

    func testAPlanInPlayIsNeverDismissedBySending() {
        XCTAssertNil(ComposerPlanVisibility.dismissalOnSend(sessionId: "s1", todos: todos(["completed", "pending"])))
        XCTAssertNil(ComposerPlanVisibility.dismissalOnSend(sessionId: "s1", todos: []))
    }

    func testNoTodosAndNoUnsyncedPlanShowNothing() {
        XCTAssertFalse(ComposerPlanVisibility.isShown(todoCount: 0, planLooksUnsynced: false, signature: "s|", dismissed: nil))
        XCTAssertTrue(ComposerPlanVisibility.isShown(todoCount: 0, planLooksUnsynced: true, signature: "s|", dismissed: nil))
    }
}
