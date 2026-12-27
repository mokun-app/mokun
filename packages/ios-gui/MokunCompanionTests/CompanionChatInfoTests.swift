import MokunGUIKit
import XCTest
@testable import MokunCompanion

final class CompanionChatInfoTests: XCTestCase {
    private func run(_ id: String, _ status: String) -> SubAgentRunPresentation {
        SubAgentRunPresentation(agentId: id, name: "Agent \(id)", status: status)
    }

    private func message(_ id: String, role: String = "assistant", urls: [String] = []) -> ChatMessage {
        var row = ChatMessage(id: id, role: role, text: "t", reasoning: nil, createdAt: nil, order: nil)
        if !urls.isEmpty { row.citations = urls.map { MessageCitation(url: $0) } }
        return row
    }

    func testSlotOrderFollowsTheInspector() {
        XCTAssertEqual(ChatInfoSlot.allCases, [.overview, .files, .agents, .background, .tools])
        XCTAssertEqual(ChatInfoSlot.visible(hasBackground: false), [.overview, .files, .agents, .tools])
    }

    func testBadgeCountsRunningSubAgentsOnly() {
        let runs = [run("a", "running"), run("b", "completed"), run("c", "running"), run("d", "failed")]
        XCTAssertEqual(ChatInfoFacts.runningCount(runs), 2)
        XCTAssertEqual(ChatInfoFacts.badge(for: .agents, runs: runs, tasks: []), 2)
        XCTAssertEqual(ChatInfoFacts.badge(for: .files, runs: runs, tasks: []), 0)
        XCTAssertNil(ChatInfoFacts.badgeText(0))
        XCTAssertEqual(ChatInfoFacts.badgeText(2), "2")
    }

    private func task(_ id: String, _ status: String, ended: Double? = nil) -> CompanionBackgroundTask {
        CompanionBackgroundTask(id: id, title: "node", status: status, startedAtMs: 1_000, endedAtMs: ended)
    }

    func testBackgroundTasksRunFirstThenSettledNewestFirstAndFeedTheBadges() {
        let tasks = [task("a", "completed", ended: 2_000), task("b", "running"), task("c", "failed", ended: 3_000)]
        XCTAssertEqual(BackgroundTaskFacts.ordered(tasks).map(\.id), ["b", "c", "a"])
        XCTAssertEqual(ChatInfoFacts.badge(for: .background, runs: [], tasks: tasks), 1)
        XCTAssertEqual(ChatInfoFacts.menuBadge(runs: [run("x", "running")], tasks: tasks), 2)
    }

    func testStateDecodesBackgroundTasksWithoutCommandLines() throws {
        let json = #"{"backgroundTasks":[{"id":"t1","title":"npm","status":"running","startedAtMs":1700000000000}]}"#
        let state = try JSONDecoder().decode(CompanionState.self, from: Data(json.utf8))
        XCTAssertEqual(state.backgroundTasks?.map(\.title), ["npm"])
        XCTAssertEqual(state.backgroundTasks?.first?.isRunning, true)
    }

    func testRunningRunsComeFirstInTranscriptOrder() {
        let runs = [run("a", "completed"), run("b", "running"), run("c", "failed"), run("d", "running")]
        XCTAssertEqual(ChatInfoFacts.orderedRuns(runs).map(\.agentId), ["b", "d", "a", "c"])
    }

    func testSourcesAreDistinctInFirstCitedOrder() {
        let rows = [message("1", urls: ["https://a.example", "https://b.example"]),
                    message("2", urls: ["https://b.example", "https://c.example"])]
        XCTAssertEqual(ChatInfoFacts.sources(rows).map(\.url),
                       ["https://a.example", "https://b.example", "https://c.example"])
    }

    func testALoadedSitesIconShowsOnEverySourceOfThatSite() {
        let icon = "data:image/png;base64,iVBORw0KGgo="
        let hits = message("1", role: "tool", urls: ["https://www.wiki.example/a", "https://shop.example/b"])
        var page = message("2")
        page.citations = [MessageCitation(url: "https://wiki.example/c", favicon: icon)]
        XCTAssertEqual(ChatInfoFacts.sources([hits, page]).map(\.favicon), [icon, nil, icon],
                       "a site only found in search keeps its glyph")
    }

    func testARowOffersWhatTheRuntimeListedAndNothingWhileARunIsInFlight() {
        var row = message("a")
        XCTAssertFalse(row.offers("regenerate", generating: false))
        row.actions = ["regenerate", "unknown"]
        XCTAssertTrue(row.offers("regenerate", generating: false))
        XCTAssertFalse(row.offers("edit", generating: false))
        XCTAssertFalse(row.offers("regenerate", generating: true))
    }
}
