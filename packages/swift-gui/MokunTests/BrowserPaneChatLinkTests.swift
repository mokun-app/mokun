import XCTest
@testable import Mokun

/// Chat links that open in the pane, "show in the pane", and the restart of a crashed dev server.
@MainActor
final class BrowserPaneChatLinkTests: XCTestCase {
    private func url(_ raw: String) throws -> URL { try XCTUnwrap(URL(string: raw)) }

    // MARK: Link policy

    func testAWebLinkOnADevOriginOpensInThePane() throws {
        let link = try url("http://localhost:5173/login")
        XCTAssertEqual(ChatLinkOpenPolicy.decide(link, isDevOrigin: true), .openInPane(link))
        XCTAssertEqual(ChatLinkOpenPolicy.decide(link, isDevOrigin: false), .openExternal(link))
        XCTAssertEqual(ChatLinkOpenPolicy.decide(link), .openExternal(link))
    }

    func testOnlyHttpLinksCanOpenInThePane() throws {
        let mail = try url("mailto:a@example.org")
        XCTAssertEqual(ChatLinkOpenPolicy.decide(mail, isDevOrigin: true), .openExternal(mail))
        let file = try url("file:///etc/hosts")
        XCTAssertNotEqual(ChatLinkOpenPolicy.decide(file, roots: ["/ws"], isDevOrigin: true), .openInPane(file))
        XCTAssertEqual(ChatLinkOpenPolicy.decide(try url("ftp://x.test/"), isDevOrigin: true), .refuse)
    }

    func testTheWireAnswersDecode() {
        let origins = BrowserDevOrigins.parse(["success": true, "origins": ["http://localhost:5173"], "isDevOrigin": true])
        XCTAssertEqual(origins, BrowserDevOrigins(origins: ["http://localhost:5173"], isDevOrigin: true))
        XCTAssertNil(BrowserDevOrigins.parse(["success": false]))
        XCTAssertEqual(BrowserDevOrigins.parse(["success": true])?.isDevOrigin, nil)
        let restart = BrowserTaskRestart.parse(["success": true, "taskId": "t2", "command": "npm run dev"])
        XCTAssertEqual(restart, BrowserTaskRestart(success: true, taskId: "t2", command: "npm run dev"))
        XCTAssertEqual(BrowserTaskRestart.parse(["success": false, "error": "No such task"]).error, "No such task")
    }

    // MARK: Recording client

    private final class Client: BrowserPaneClient, BrowserChatLinkClient, BrowserLaunchpadClient {
        var navigations: [(url: String?, action: String?, tabId: String?)] = []
        var restarts: [String] = []
        var restartAnswer = BrowserTaskRestart(success: true, taskId: "t2")
        var launchpads: [BrowserLaunchpad] = []
        private(set) var launchpadAsks = 0

        func browserPaneNavigate(url: String?, action: String?, tabId: String?, sessionId: String?) async -> WorkbenchActionResult {
            navigations.append((url, action, tabId))
            return WorkbenchActionResult(success: true, reason: nil)
        }
        func browserPaneInput(_ input: BrowserPaneUserInput, sessionId: String?) async -> WorkbenchActionResult {
            WorkbenchActionResult(success: true, reason: nil)
        }
        func browserPaneResize(width: Int, height: Int, deviceScaleFactor: Double, sessionId: String?) async -> Bool { true }
        func browserPaneSetPicking(_ picking: Bool, sessionId: String?) async -> WorkbenchActionResult {
            WorkbenchActionResult(success: true, reason: nil)
        }
        func browserPanePickElement(x: Double, y: Double, sessionId: String?) async -> AttachActionOutcome {
            .rejected(code: nil, reason: "unused")
        }
        func readBrowserPaneFrame(afterSeq: Int?, waitMs: Int, sessionId: String?) async -> BrowserPaneFrameRead? { nil }

        func browserPaneDevOrigins(url: String?, sessionId: String?) async -> BrowserDevOrigins? { nil }
        func browserPaneRestartTask(taskId: String, sessionId: String?) async -> BrowserTaskRestart {
            restarts.append(taskId)
            return restartAnswer
        }
        func browserPaneLaunchpad(sessionId: String?) async -> BrowserLaunchpad? {
            launchpadAsks += 1
            return launchpads.count > 1 ? launchpads.removeFirst() : launchpads.first
        }
        func browserPaneStartScript(name: String, sessionId: String?) async -> BrowserScriptStart { BrowserScriptStart(success: true) }
        func browserPaneRecentPages(limit: Int?, add: [BrowserRecentPage], sessionId: String?) async -> BrowserRecentPagesResult? { nil }
    }

    private func waitUntil(_ condition: @MainActor () -> Bool) async {
        for _ in 0..<400 where !condition() { try? await Task.sleep(for: .milliseconds(5)) }
    }

    private func tab(_ id: String, _ url: String) -> BrowserPaneTab { BrowserPaneTab(id: id, title: "", url: url, active: false) }

    // MARK: Show / open link

    func testShowRevealsThePaneAndSelectsTheCardsTab() async {
        let client = Client()
        let store = BrowserPaneStore()
        store.client = client
        store.show(.init(url: "http://localhost:5173/", tabId: "t9"), tabs: [tab("t9", "http://localhost:5173/")], sessionId: "s1")
        XCTAssertTrue(store.isOpen(for: "s1"))
        await waitUntil { !client.navigations.isEmpty }
        XCTAssertEqual(client.navigations.first?.action, "selectTab")
        XCTAssertEqual(client.navigations.first?.tabId, "t9")
    }

    func testShowWithoutAMatchOnlyRevealsThePane() async {
        let client = Client()
        let store = BrowserPaneStore()
        store.client = client
        store.show(.init(url: "http://localhost:5173/"), tabs: [], sessionId: "s1")
        try? await Task.sleep(for: .milliseconds(30))
        XCTAssertTrue(store.isOpen(for: "s1"))
        XCTAssertTrue(client.navigations.isEmpty)
    }

    func testALinkOnADevOriginReusesItsTabElseOpensANewOne() async throws {
        let client = Client()
        let store = BrowserPaneStore()
        store.client = client
        store.openLink(try url("http://localhost:5173/login"), tabs: [tab("a", "http://localhost:5173/login")], sessionId: "s1")
        store.openLink(try url("http://localhost:5173/admin"), tabs: [tab("a", "http://localhost:5173/login")], sessionId: "s1")
        await waitUntil { client.navigations.count == 2 }
        XCTAssertEqual(client.navigations[0].action, "selectTab")
        XCTAssertEqual(client.navigations[0].tabId, "a")
        XCTAssertEqual(client.navigations[1].action, "newTab")
        XCTAssertEqual(client.navigations[1].url, "http://localhost:5173/admin")
    }

    // MARK: Restart

    private func listening(_ origin: String) -> BrowserLaunchpad {
        BrowserLaunchpad(servers: [.init(url: origin, port: 5173, taskId: "t2", command: "npm run dev", startedAt: 1)])
    }

    func testARestartWaitsForTheServerThenReloads() async {
        let client = Client()
        client.launchpads = [BrowserLaunchpad(), listening("http://localhost:5173/")]
        let store = BrowserTaskRestartStore()
        store.client = client
        store.launchpadClient = client
        store.backoff = [.milliseconds(1), .milliseconds(1), .milliseconds(1)]
        var reloads = 0
        store.restart(taskId: "t1", pageURL: "http://127.0.0.1:5173/login", sessionId: "s1") { reloads += 1 }
        XCTAssertTrue(store.restarting.contains("t1"))
        await waitUntil { reloads > 0 }
        XCTAssertEqual(reloads, 1)
        XCTAssertEqual(client.restarts, ["t1"])
        XCTAssertEqual(client.launchpadAsks, 2)
        XCTAssertTrue(store.restarting.isEmpty)
        XCTAssertNil(store.error)
    }

    func testAServerThatNeverListsEndsTheWaitAndStillReloads() async {
        let client = Client()
        client.launchpads = [BrowserLaunchpad()]
        let store = BrowserTaskRestartStore()
        store.client = client
        store.launchpadClient = client
        store.backoff = [.milliseconds(1), .milliseconds(1)]
        var reloads = 0
        store.restart(taskId: "t1", pageURL: "http://localhost:5173/", sessionId: nil) { reloads += 1 }
        await waitUntil { reloads > 0 }
        XCTAssertEqual(reloads, 1)
        XCTAssertEqual(client.launchpadAsks, 2)
    }

    func testARefusedRestartStaysInlineAndDoesNotReload() async {
        let client = Client()
        client.restartAnswer = BrowserTaskRestart(success: false, error: "The task is gone.")
        let store = BrowserTaskRestartStore()
        store.client = client
        store.launchpadClient = client
        var reloads = 0
        store.restart(taskId: "t1", pageURL: "http://localhost:5173/", sessionId: nil) { reloads += 1 }
        await waitUntil { store.restarting.isEmpty }
        XCTAssertEqual(store.error, "The task is gone.")
        XCTAssertEqual(reloads, 0)
        XCTAssertEqual(client.launchpadAsks, 0)
    }

    func testASecondTapWhileRestartingIsIgnored() async {
        let client = Client()
        client.launchpads = [listening("http://localhost:5173/")]
        let store = BrowserTaskRestartStore()
        store.client = client
        store.launchpadClient = client
        store.backoff = [.milliseconds(1)]
        store.restart(taskId: "t1", pageURL: "http://localhost:5173/", sessionId: nil) {}
        store.restart(taskId: "t1", pageURL: "http://localhost:5173/", sessionId: nil) {}
        await waitUntil { store.restarting.isEmpty }
        XCTAssertEqual(client.restarts, ["t1"])
    }

    // MARK: Crash panel

    func testALoadErrorCarriesItsTaskFromTheWire() throws {
        let json = """
        {"url":"http://localhost:5173/","message":"refused","task":{"taskId":"t1","command":"npm run dev",
         "status":"exited","exitCode":1,"log":["a","","b"]}}
        """
        let error = try JSONDecoder().decode(BrowserPaneLoadError.self, from: Data(json.utf8))
        let task = try XCTUnwrap(error.task)
        XCTAssertFalse(task.isRunning)
        XCTAssertEqual(task.exitCode, 1)
        XCTAssertEqual(BrowserServerTaskPanel.lastLines(task.log ?? []), ["a", "b"])
        let bare = try JSONDecoder().decode(BrowserPaneLoadError.self, from: Data(#"{"url":"u","message":"m"}"#.utf8))
        XCTAssertNil(bare.task)
    }

    func testTheStatusLineNamesTheStateOfTheServer() {
        let exited = BrowserPaneLoadTask(taskId: "t", command: "npm run dev", status: "exited", exitCode: 1)
        XCTAssertEqual(BrowserServerTaskPanel.statusText(exited), "Server npm run dev exited (code 1)")
        let running = BrowserPaneLoadTask(taskId: "t", command: "npm run dev", status: "running")
        XCTAssertEqual(BrowserServerTaskPanel.statusText(running), "Server npm run dev is running")
        let killed = BrowserPaneLoadTask(taskId: "t", command: "npm run dev", status: "exited", signal: "SIGKILL")
        XCTAssertEqual(BrowserServerTaskPanel.statusText(killed), "Server npm run dev was stopped")
    }

    func testOnlyTheLastLinesOfALongLogShow() {
        let log = (1...40).map { "line \($0)" }
        XCTAssertEqual(BrowserServerTaskPanel.lastLines(log).count, 12)
        XCTAssertEqual(BrowserServerTaskPanel.lastLines(log).last, "line 40")
    }
}
