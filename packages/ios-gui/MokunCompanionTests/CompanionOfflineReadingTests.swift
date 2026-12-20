import XCTest
@testable import MokunCompanion

/// What is fetched ahead, the offline line and the plan strip's facts.
final class CompanionOfflineReadingTests: XCTestCase {
    private func summary(_ id: String, updated: Double?, kind: String? = nil) -> SessionSummary {
        SessionSummary(
            id: id, title: id, projectName: nil, messageCount: 1, updatedAt: updated, projectId: nil,
            workspaceRoot: nil, kind: kind, projectIcon: nil, projectColor: nil, projectPinned: nil)
    }

    func testPrefetchWaitsForAnUnmeteredForegroundConnection() {
        XCTAssertTrue(OfflinePrefetchPolicy.allows(isConstrained: false, isExpensive: false, isActive: true, isConnected: true))
        XCTAssertFalse(OfflinePrefetchPolicy.allows(isConstrained: true, isExpensive: false, isActive: true, isConnected: true))
        XCTAssertFalse(OfflinePrefetchPolicy.allows(isConstrained: false, isExpensive: true, isActive: true, isConnected: true))
        XCTAssertFalse(OfflinePrefetchPolicy.allows(isConstrained: false, isExpensive: false, isActive: false, isConnected: true))
        XCTAssertFalse(OfflinePrefetchPolicy.allows(isConstrained: false, isExpensive: false, isActive: true, isConnected: false))
    }

    func testPrefetchTakesTheNewestChatsWithoutAFreshCopy() {
        let sessions = (0..<12).map { summary("c\($0)", updated: Double($0) * 1000) }
            + [summary("code", updated: 99_000, kind: "code")]
        let fresh = Date(timeIntervalSince1970: 100)
        let targets = OfflinePrefetchPolicy.targets(sessions: sessions) { id in id == "c11" ? fresh : nil }
        XCTAssertEqual(targets.count, OfflinePrefetchPolicy.recentChats - 1, "c11 is already current")
        XCTAssertFalse(targets.contains { $0.id == "code" })
        XCTAssertEqual(targets.first?.id, "c10")
    }

    func testPrefetchedDetailsAreTheNewestLightTurnsAndCutTexts() throws {
        func message(_ id: String, deferredTurn: String?, textDeferred: Bool) throws -> ChatMessage {
            let turn = deferredTurn.map {
                #","turnPresentation":{"turnId":"\#($0)","steps":[],"startedAt":1,"bodiesDeferred":true}"#
            } ?? ""
            return try JSONDecoder().decode(ChatMessage.self, from: Data(
                #"{"id":"\#(id)","role":"assistant","text":"x","textDeferred":\#(textDeferred)\#(turn)}"#.utf8))
        }
        let messages = try (0..<10).map { try message("m\($0)", deferredTurn: "t\($0)", textDeferred: $0 % 2 == 0) }
        let details = OfflinePrefetchPolicy.details(in: messages)
        XCTAssertEqual(details.turnIds, ["t9", "t8", "t7", "t6", "t5", "t4"])
        XCTAssertEqual(details.textMessageIds, ["m8", "m6", "m4", "m2", "m0"])
    }

    func testOfflineCapsuleNamesTheTimeOfTheLastSync() {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        XCTAssertEqual(ConnectionCapsule.text(syncedAt: nil, now: now, calendar: calendar), String(localized: "Offline"))
        let today = ConnectionCapsule.text(syncedAt: now.addingTimeInterval(-3600), now: now, calendar: calendar)
        let earlier = ConnectionCapsule.text(syncedAt: now.addingTimeInterval(-3 * 86_400), now: now, calendar: calendar)
        XCTAssertTrue(today.hasPrefix(String(localized: "Offline")))
        XCTAssertNotEqual(today, earlier, "an earlier day carries its date")
    }

    func testUnreachableHintAddsTheLastSyncOnlyWhenKnown() {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        let check = String(localized: "Is it asleep, or is Mokun closed there?")
        XCTAssertEqual(ConnectionCapsule.hint(syncedAt: nil, now: now), check)
        let known = ConnectionCapsule.hint(syncedAt: now.addingTimeInterval(-600), now: now)
        XCTAssertTrue(known.hasPrefix(check + " "))
        XCTAssertGreaterThan(known.count, check.count + 1)
    }

    func testPlanSummaryNamesTheStepInPlay() {
        let todos = [
            CompanionTodo(id: "1", content: "Read the brief", status: "completed"),
            CompanionTodo(id: "2", content: " Draft the outline ", status: "in_progress"),
            CompanionTodo(id: "3", content: "Review", status: "pending")
        ]
        let summary = PlanSummary(todos: todos)
        XCTAssertEqual(summary.current, "Draft the outline")
        XCTAssertEqual(summary.completed, 1)
        XCTAssertEqual(summary.total, 3)
        XCTAssertFalse(summary.allDone)
    }

    func testAFinishedPlanLeavesAfterTheNextSendAndComesBackWhenItChanges() {
        let done = [CompanionTodo(id: "1", content: "Ship", status: "completed")]
        XCTAssertNil(PlanVisibility.dismissalOnSend(sessionId: "s", todos: done + [
            CompanionTodo(id: "2", content: "More", status: "pending")]))
        let signature = PlanVisibility.dismissalOnSend(sessionId: "s", todos: done)
        XCTAssertNotNil(signature)
        XCTAssertFalse(PlanVisibility.isShown(sessionId: "s", todos: done, dismissed: signature))
        let next = [CompanionTodo(id: "1", content: "Ship", status: "completed"),
                    CompanionTodo(id: "2", content: "Again", status: "pending")]
        XCTAssertTrue(PlanVisibility.isShown(sessionId: "s", todos: next, dismissed: signature))
        XCTAssertFalse(PlanVisibility.isShown(sessionId: "s", todos: [], dismissed: nil))
    }

    func testAFinishedPlanFromAnEarlierTurnStaysFinishedWhileANewTurnRuns() {
        let earlier = [
            CompanionTodo(id: "1", content: "Read the flow", status: "completed", current: false),
            CompanionTodo(id: "2", content: "Adjust the tests", status: "completed", current: false),
            CompanionTodo(id: "3", content: "Update README", status: "completed", current: false),
        ]
        let summary = PlanSummary(todos: earlier)
        XCTAssertEqual(summary.progressLabel, "3/3")
        XCTAssertTrue(summary.allDone)
        XCTAssertEqual(summary.statuses, ["completed", "completed", "completed"])
        XCTAssertNil(TurnLivePlanItem(todos: earlier))
    }
}
