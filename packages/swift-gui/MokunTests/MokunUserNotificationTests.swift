import XCTest
@testable import Mokun

final class MokunUserNotificationTests: XCTestCase {
    func testInactivePermissionPatchNotifiesOncePerId() {
        let previous = MokunUserNotification.Snapshot()
        let next = MokunUserNotification.Snapshot(
            permissionId: "call-1",
            permissionTitle: "Run this command?",
            sessionId: "s1"
        )
        let first = MokunUserNotification.actions(previous: previous, next: next, appIsActive: false)
        XCTAssertEqual(
            first,
            [
                .post(
                    id: MokunUserNotification.permissionIdentifier("call-1"),
                    title: "Mokun needs you",
                    body: "Run this command?",
                    sessionId: "s1"
                )
            ]
        )
        let repeatPatch = MokunUserNotification.actions(previous: next, next: next, appIsActive: false)
        XCTAssertEqual(repeatPatch, [])
    }

    func testActiveAppDoesNotNotify() {
        let next = MokunUserNotification.Snapshot(
            userInputId: "ask-1",
            userInputQuestion: "Which folder?",
            sessionId: "s1"
        )
        XCTAssertEqual(
            MokunUserNotification.actions(previous: .empty, next: next, appIsActive: true),
            []
        )
    }

    func testClearingPendingRemovesNotification() {
        let previous = MokunUserNotification.Snapshot(userInputId: "ask-1", userInputQuestion: "Pick one")
        let cleared = MokunUserNotification.actions(previous: previous, next: .empty, appIsActive: true)
        XCTAssertEqual(
            cleared,
            [.clear(ids: [MokunUserNotification.userInputIdentifier("ask-1")])]
        )
    }

    func testUserInputBodyIsTruncated() {
        let long = String(repeating: "a", count: 400)
        let next = MokunUserNotification.Snapshot(userInputId: "ask-2", userInputQuestion: long)
        let actions = MokunUserNotification.actions(previous: .empty, next: next, appIsActive: false)
        guard case .post(_, _, let body, _)? = actions.first else {
            return XCTFail("expected post")
        }
        XCTAssertEqual(body.count, 180)
        XCTAssertTrue(body.hasSuffix("…"))
    }

    func testAPullRequestThatWaitsForTheUserPostsOnce() {
        func snapshot(_ waits: SessionActivity.PullRequestWaits?) -> MokunUserNotification.Snapshot {
            .init(sessionId: "front", runs: ["s1": .init(pullRequest: waits)])
        }
        let ready = snapshot(.init(id: "w1", number: 42, news: "ready"))
        let expected = MokunUserNotification.Action.post(
            id: MokunUserNotification.pullRequestIdentifier("s1"), title: "Clamp the zoom",
            body: String(localized: "#\(42) is ready to merge."), sessionId: "s1"
        )
        let titleOf: (String) -> String? = { _ in "Clamp the zoom" }
        XCTAssertEqual(MokunUserNotification.actions(previous: snapshot(nil), next: ready, appIsActive: true, titleOf: titleOf), [expected])
        XCTAssertEqual(MokunUserNotification.actions(previous: ready, next: ready, appIsActive: true, titleOf: titleOf), [])
        XCTAssertEqual(MokunUserNotification.actions(previous: snapshot(nil), next: ready, appIsActive: false, level: .off, titleOf: titleOf), [])
    }

    // MARK: - Levels (contracts/notification-levels.json, Tauri attention-notifications.test.ts)

    private struct LevelContract: Decodable {
        struct Case: Decodable {
            let name: String
            let event: String
            let level: String
            let appActive: Bool
            let sessionFocused: Bool
            let notify: Bool
        }
        let levels: [String]
        let defaultLevel: String
        let outcomeEvents: [String: String?]
        let cases: [Case]
    }

    private func levelContract() throws -> LevelContract {
        // MokunTests/… → packages/swift-gui → packages → repo root
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .appendingPathComponent("contracts/notification-levels.json")
        return try JSONDecoder().decode(LevelContract.self, from: Data(contentsOf: url))
    }

    func testRoutingMatchesTheSharedContract() throws {
        let contract = try levelContract()
        XCTAssertEqual(MokunUserNotification.Level.allCases.map(\.rawValue), contract.levels)
        XCTAssertEqual(MokunUserNotification.Level.defaultLevel.rawValue, contract.defaultLevel)
        XCTAssertEqual(MokunUserNotification.Level(setting: "loud"), .defaultLevel)
        for testCase in contract.cases {
            let event = try XCTUnwrap(MokunUserNotification.Event(rawValue: testCase.event))
            let level = try XCTUnwrap(MokunUserNotification.Level(rawValue: testCase.level))
            XCTAssertEqual(
                MokunUserNotification.shouldPost(
                    event,
                    level: level,
                    appIsActive: testCase.appActive,
                    sessionFocused: testCase.sessionFocused
                ),
                testCase.notify,
                testCase.name
            )
        }
        for (outcome, event) in contract.outcomeEvents {
            let row = outcome == "released" ? nil : MokunUserNotification.RunActivity(outcome: outcome)
            XCTAssertEqual(MokunUserNotification.runEndEvent(row)?.rawValue, event, outcome)
        }
    }

    func testRunEndPostsPerChatWithItsTitle() {
        var previous = MokunUserNotification.Snapshot(sessionId: "s1")
        previous.runs = ["s1": .init(generating: true), "bg": .init(generating: true)]
        var next = MokunUserNotification.Snapshot(sessionId: "s1")
        next.runs = ["s1": .init(outcome: "completed")]
        let titles = ["s1": "Focused chat", "bg": "Refactor auth"]

        let actions = MokunUserNotification.actions(
            previous: previous, next: next, appIsActive: false, titleOf: { titles[$0] }
        )
        XCTAssertEqual(actions, [
            .post(id: MokunUserNotification.runIdentifier("bg"), title: "Refactor auth", body: "Response ready.", sessionId: "bg"),
            .post(id: MokunUserNotification.runIdentifier("s1"), title: "Focused chat", body: "Response ready.", sessionId: "s1")
        ])
        // Frontmost: only the background chat's run is news.
        XCTAssertEqual(
            MokunUserNotification.actions(previous: previous, next: next, appIsActive: true, titleOf: { titles[$0] }).count,
            1
        )
        // Important: completions stay quiet.
        XCTAssertEqual(
            MokunUserNotification.actions(previous: previous, next: next, appIsActive: false, level: .important),
            []
        )
    }

    func testBlockedAndFailedRunsPostUnderImportant() {
        var previous = MokunUserNotification.Snapshot(sessionId: "s1")
        previous.runs = ["a": .init(generating: true), "b": .init(generating: true), "c": .init(generating: true)]
        var next = MokunUserNotification.Snapshot(sessionId: "s1")
        next.runs = [
            "a": .init(outcome: "blocked"),
            "b": .init(phase: "failed", outcome: "failed", error: "Provider down"),
            "c": .init(outcome: "cancelled")
        ]
        let bodies = MokunUserNotification.actions(
            previous: previous, next: next, appIsActive: false, level: .important
        ).compactMap { action -> String? in
            if case .post(_, _, let body, _) = action { return body }
            return nil
        }
        XCTAssertEqual(bodies, ["Stopped before finishing — open the chat to continue.", "Provider down"])
        XCTAssertEqual(
            MokunUserNotification.actions(previous: previous, next: next, appIsActive: false, level: .off),
            []
        )
    }
}
