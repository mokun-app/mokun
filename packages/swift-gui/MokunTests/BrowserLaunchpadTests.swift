import XCTest
@testable import Mokun

/// The pane's start page: what the runtime's answer decodes to, which server a page belongs to
/// and how a started script waits for its port.
@MainActor
final class BrowserLaunchpadTests: XCTestCase {
    private func server(_ url: String, port: Int, script: String? = nil) -> BrowserLaunchpad.Server {
        BrowserLaunchpad.Server(url: url, port: port, taskId: "t1", command: "npm run dev", startedAt: 1, scriptName: script)
    }

    // MARK: Decoding

    func testTheAnswerDecodesServersScriptsAndRecentPages() {
        let raw: [String: Any] = [
            "success": true,
            "servers": [["url": "http://localhost:5173/", "port": 5173, "taskId": "t1", "command": "npm run dev", "startedAt": 1_000, "scriptName": "web"]],
            "scripts": [
                ["name": "web", "command": "npm run dev", "script": "vite", "taskId": "t1"],
                ["name": "storybook", "command": "npm run storybook", "script": "storybook dev -p 6006", "port": 6006],
            ],
            "recent": [["url": "http://localhost:5173/login", "title": "", "at": 5]],
        ]
        let launchpad = BrowserLaunchpad.parse(raw)
        XCTAssertEqual(launchpad?.servers.first?.scriptName, "web")
        XCTAssertEqual(launchpad?.scripts.map(\.name), ["web", "storybook"])
        XCTAssertEqual(launchpad?.scripts.first?.isRunning, true)
        XCTAssertEqual(launchpad?.scripts.last?.port, 6006)
        XCTAssertEqual(launchpad?.recent.first?.url, "http://localhost:5173/login")
    }

    func testAFailedOrMissingAnswerDecodesToNothing() {
        XCTAssertNil(BrowserLaunchpad.parse(["success": false]))
        XCTAssertNil(BrowserLaunchpad.parse(nil))
        XCTAssertEqual(BrowserLaunchpad.parse(["success": true]), BrowserLaunchpad.empty)
    }

    func testTheRecentPagesAnswerSaysWhetherItPersisted() {
        let answer = BrowserRecentPagesResult.parse(
            ["success": true, "persisted": false, "pages": [["url": "https://a.test/", "title": "A", "at": 2]]])
        XCTAssertEqual(answer?.persisted, false)
        XCTAssertEqual(answer?.pages, [BrowserRecentPage(url: "https://a.test/", title: "A", at: 2)])
    }

    func testAStartAnswerKeepsTheReasonOfARefusal() {
        let refused = BrowserScriptStart.parse(["success": false, "error": "Script not found"])
        XCTAssertFalse(refused.success)
        XCTAssertEqual(refused.error, "Script not found")
        XCTAssertTrue(BrowserScriptStart.parse(["success": true, "taskId": "t", "alreadyRunning": true]).alreadyRunning)
    }

    // MARK: Badge

    func testAPageOnAServerGetsTheScriptNameAndPort() {
        let servers = [server("http://localhost:5173/", port: 5173, script: "web"), server("http://localhost:3011/", port: 3011)]
        XCTAssertEqual(BrowserServerBadge.label(forPage: "http://localhost:5173/login", servers: servers), "web :5173")
        XCTAssertEqual(BrowserServerBadge.label(forPage: "http://127.0.0.1:3011/health?x=1", servers: servers), ":3011")
    }

    func testOtherPagesAndOtherPortsGetNoBadge() {
        let servers = [server("http://localhost:5173/", port: 5173, script: "web")]
        XCTAssertNil(BrowserServerBadge.label(forPage: "http://localhost:5174/", servers: servers))
        XCTAssertNil(BrowserServerBadge.label(forPage: "https://example.com:5173/", servers: servers))
        XCTAssertNil(BrowserServerBadge.label(forPage: "about:blank", servers: servers))
        XCTAssertNil(BrowserServerBadge.label(forPage: nil, servers: servers))
    }

    func testTheFieldShowsPathAndQueryNextToTheBadge() {
        XCTAssertEqual(BrowserServerBadge.displayPath(of: "http://localhost:5173/login?next=%2Fa"), "/login?next=%2Fa")
        XCTAssertEqual(BrowserServerBadge.displayPath(of: "http://localhost:5173"), "/")
    }

    func testARecentPageIsNamedByItsTitleElseItsPath() {
        XCTAssertEqual(BrowserLaunchpadFormat.recentLabel(BrowserRecentPage(url: "http://localhost:5173/login")), "/login")
        XCTAssertEqual(BrowserLaunchpadFormat.recentLabel(BrowserRecentPage(url: "http://localhost:5173/")), "localhost:5173")
        XCTAssertEqual(BrowserLaunchpadFormat.recentLabel(BrowserRecentPage(url: "http://a.test/", title: "Docs")), "Docs")
        XCTAssertEqual(BrowserLaunchpadFormat.letter("/login"), "L")
    }

    // MARK: Store

    private final class FakeClient: BrowserLaunchpadClient {
        var answers: [BrowserLaunchpad]
        var start = BrowserScriptStart(success: true, taskId: "t1")
        private(set) var asked = 0
        private(set) var started: [String] = []
        init(_ answers: [BrowserLaunchpad]) { self.answers = answers }

        func browserPaneLaunchpad(sessionId: String?) async -> BrowserLaunchpad? {
            asked += 1
            return answers.count > 1 ? answers.removeFirst() : answers.first
        }

        func browserPaneStartScript(name: String, sessionId: String?) async -> BrowserScriptStart {
            started.append(name)
            return start
        }

        func browserPaneRecentPages(limit: Int?, add: [BrowserRecentPage], sessionId: String?) async -> BrowserRecentPagesResult? { nil }
    }

    private func waitUntil(_ condition: @MainActor () -> Bool) async {
        for _ in 0..<400 where !condition() { try? await Task.sleep(for: .milliseconds(5)) }
    }

    private let idle = BrowserLaunchpad(scripts: [.init(name: "web", command: "npm run dev", script: "vite")])

    func testAStartAsksAgainUntilItsPortShows() async {
        let listening = BrowserLaunchpad(servers: [server("http://localhost:5173/", port: 5173, script: "web")])
        let client = FakeClient([idle, idle, listening])
        let store = BrowserLaunchpadStore()
        store.client = client
        store.backoff = [.milliseconds(1), .milliseconds(1), .milliseconds(1), .milliseconds(1), .milliseconds(1)]
        store.start(script: "web", sessionId: "s")
        XCTAssertTrue(store.starting.contains("web"))
        await waitUntil { store.starting.isEmpty }

        XCTAssertEqual(client.started, ["web"])
        XCTAssertEqual(client.asked, 3, "stops asking once the port shows")
        XCTAssertEqual(store.launchpad(for: "s").servers.count, 1)
        XCTAssertEqual(store.badge(forPage: "http://localhost:5173/", sessionId: "s"), "web :5173")
        XCTAssertNil(store.badge(forPage: "http://localhost:5173/", sessionId: "other"))
    }

    func testTheWaitForAPortIsBounded() async {
        let client = FakeClient([idle])
        let store = BrowserLaunchpadStore()
        store.client = client
        store.backoff = [.milliseconds(1), .milliseconds(1)]
        store.start(script: "web", sessionId: "s")
        await waitUntil { store.starting.isEmpty }
        XCTAssertEqual(client.asked, 2)
    }

    func testARefusedStartShowsItsReasonAndAsksNothing() async {
        let client = FakeClient([idle])
        client.start = BrowserScriptStart(success: false, error: "Blocked by policy")
        let store = BrowserLaunchpadStore()
        store.client = client
        store.start(script: "web", sessionId: "s")
        await waitUntil { store.starting.isEmpty }
        XCTAssertEqual(store.error, "Blocked by policy")
        XCTAssertEqual(client.asked, 0)
    }

    func testAChatSwitchDropsTheAnswerAndTheWait() async {
        let client = FakeClient([idle])
        let store = BrowserLaunchpadStore()
        store.client = client
        store.refresh(sessionId: "a")
        await waitUntil { store.loadedSessionId == "a" }
        store.reset()
        XCTAssertEqual(store.launchpad(for: "a"), .empty)
        XCTAssertTrue(store.starting.isEmpty)
    }

    private func state(_ url: String, loading: Bool = false, error: BrowserPaneLoadError? = nil) -> BrowserPaneState {
        BrowserPaneState(
            url: url, title: "", loading: loading, canGoBack: false, canGoForward: false,
            viewport: BrowserPaneViewport(width: 800, height: 600), loadError: error)
    }

    func testTheLaunchpadShowsForNoPageAndForANewTab() {
        XCTAssertTrue(BrowserLaunchpadPolicy.showsLaunchpad(nil))
        XCTAssertTrue(BrowserLaunchpadPolicy.showsLaunchpad(state("")))
        XCTAssertTrue(BrowserLaunchpadPolicy.showsLaunchpad(state("about:blank")))
        XCTAssertFalse(BrowserLaunchpadPolicy.showsLaunchpad(state("about:blank", loading: true)))
        XCTAssertFalse(BrowserLaunchpadPolicy.showsLaunchpad(state("http://localhost:5173/")))
        XCTAssertFalse(BrowserLaunchpadPolicy.showsLaunchpad(
            state("about:blank", error: BrowserPaneLoadError(url: "http://a.test/", message: "x"))))
    }
}
