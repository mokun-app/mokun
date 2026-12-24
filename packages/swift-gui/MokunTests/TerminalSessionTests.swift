import XCTest
@testable import Mokun

@MainActor
private final class FakeScreen: TerminalScreen {
    var fed: [String] = []
    var notes: [String] = []
    var resets = 0
    var focuses = 0
    var size: (cols: Int, rows: Int)? = nil
    var onInput: ((String) -> Void)?
    var onReply: ((String) -> Void)?
    var onResize: ((_ cols: Int, _ rows: Int) -> Void)?

    func feed(_ text: String) { fed.append(text) }
    func note(_ text: String) { notes.append(text) }
    func reset() { resets += 1 }
    func focus() { focuses += 1 }
}

@MainActor
final class FakeShell: InspectorShellTaskRunning {
    var startResult = InspectorShellTaskStart(success: true, taskId: "t1", error: nil)
    var startThrows = false
    /// Delays the answer to `startInspectorShellTask` until `releaseStart()`.
    var holdStart = false
    private var startGate: CheckedContinuation<Void, Never>?
    var starts: [(cols: Int, rows: Int)] = []
    var reads: [InspectorShellTaskRead] = []
    var readOffsets: [Int] = []
    var readWaits: [Int] = []
    var readThrows = false
    var writes: [String] = []
    /// Holds each write until released, to model a request in flight.
    var holdWrites = false
    private var writeGates: [CheckedContinuation<Void, Never>] = []
    var resizes: [(String, Int, Int)] = []
    var kills: [String] = []
    /// The runtime a new shell is pinned to; nil: this fake itself.
    var currentRuntime: FakeShell?

    struct Unavailable: Error {}

    func pinnedToCurrentRuntime() -> InspectorShellTaskRunning { currentRuntime ?? self }

    func startInspectorShellTask(cols: Int, rows: Int) async throws -> InspectorShellTaskStart {
        starts.append((cols, rows))
        if startThrows { throw Unavailable() }
        if holdStart { await withCheckedContinuation { startGate = $0 } }
        return startResult
    }

    func releaseStart() {
        startGate?.resume()
        startGate = nil
    }

    /// A long poll: with nothing to say it waits until the session cancels it.
    func readInspectorShellTask(_ taskId: String, offset: Int, waitMs: Int) async throws -> InspectorShellTaskRead {
        readOffsets.append(offset)
        readWaits.append(waitMs)
        if readThrows { throw Unavailable() }
        if reads.isEmpty {
            try await Task.sleep(for: .seconds(60))
            return Self.running("")
        }
        return reads.removeFirst()
    }

    func writeInspectorShellTask(_ taskId: String, input: String) async throws -> Bool {
        writes.append(input)
        if holdWrites { await withCheckedContinuation { writeGates.append($0) } }
        return true
    }

    func releaseWrite() {
        guard !writeGates.isEmpty else { return }
        writeGates.removeFirst().resume()
    }

    func killInspectorShellTask(_ taskId: String) async throws -> Bool {
        kills.append(taskId)
        return true
    }

    func resizeInspectorShellTask(_ taskId: String, cols: Int, rows: Int) async throws -> Bool {
        resizes.append((taskId, cols, rows))
        return true
    }

    func listInspectorShellTasks() async throws -> [InspectorShellTaskItem] { [] }

    static func running(_ output: String) -> InspectorShellTaskRead {
        InspectorShellTaskRead(success: true, status: "running", output: output, exitCode: nil, signal: nil, error: nil)
    }

    static func exited(_ output: String, code: Int) -> InspectorShellTaskRead {
        InspectorShellTaskRead(success: true, status: "completed", output: output, exitCode: code, signal: nil, error: nil)
    }
}

@MainActor
final class TerminalSessionTests: XCTestCase {
    private func makeSession(
        _ shell: FakeShell,
        screen: FakeScreen = FakeScreen(),
        configure: Bool = true
    ) -> (TerminalSession, FakeScreen) {
        let session = TerminalSession(shell: shell)
        session.attach(screen: screen)
        if configure { session.configure(workspaceRoot: "/tmp/project") }
        return (session, screen)
    }

    func testOpensTheLoginShellAtTheScreensSizeAndShowsRawOutput() async {
        let shell = FakeShell()
        shell.reads = [FakeShell.running("héllo 👋\r\n\u{1B}[32mok\u{1B}[0m\r\n"), FakeShell.exited("bye\r\n", code: 0)]
        let screen = FakeScreen()
        screen.size = (100, 30)
        let (session, _) = makeSession(shell, screen: screen)

        await waitUntil { session.hasExited }

        XCTAssertEqual(shell.starts.count, 1)
        XCTAssertEqual(shell.starts.first?.cols, 100)
        XCTAssertEqual(shell.starts.first?.rows, 30)
        // Escape sequences reach the screen untouched.
        XCTAssertEqual(screen.fed, ["héllo 👋\r\n\u{1B}[32mok\u{1B}[0m\r\n", "bye\r\n"])
        XCTAssertEqual(screen.notes, ["shell exited with code 0"])
        // The second read starts after the first chunk in JS string units.
        XCTAssertEqual(shell.readOffsets, [0, "héllo 👋\r\n\u{1B}[32mok\u{1B}[0m\r\n".utf16.count])
        XCTAssertTrue(shell.readWaits.allSatisfy { $0 == TerminalSession.readWaitMs })
    }

    func testFollowsTheRuntimesAbsoluteNextOffset() async {
        let shell = FakeShell()
        var skipped = FakeShell.running("head\r\n…[omitted]…\r\ntail\r\n")
        skipped.nextOffset = 500_000
        shell.reads = [skipped, FakeShell.exited("", code: 0)]
        let (session, _) = makeSession(shell)

        await waitUntil { session.hasExited }

        XCTAssertEqual(shell.readOffsets, [0, 500_000])
    }

    func testTypedKeysGoOutRawAndInOrder() async {
        let shell = FakeShell()
        shell.holdWrites = true
        let (session, screen) = makeSession(shell)
        await waitUntil { session.phase == .running }

        screen.onInput?("l")
        await waitUntil { shell.writes.count == 1 }
        screen.onInput?("s")
        screen.onInput?("\u{1B}[A")
        shell.releaseWrite()
        await waitUntil { shell.writes.count == 2 }

        // Nothing is added to the keys, and what was typed during a write
        // follows as one chunk.
        XCTAssertEqual(shell.writes, ["l", "s\u{1B}[A"])
        shell.releaseWrite()
        session.stop()
    }

    func testKeysTypedWhileTheShellStartsAreSentOnceItRuns() async {
        let shell = FakeShell()
        shell.holdStart = true
        let (session, screen) = makeSession(shell)
        await waitUntil { shell.starts.count == 1 }

        screen.onInput?("echo hi")
        XCTAssertTrue(shell.writes.isEmpty)
        shell.releaseStart()
        await waitUntil { !shell.writes.isEmpty }

        XCTAssertEqual(shell.writes, ["echo hi"])
        session.stop()
    }

    func testForwardsResizesAndAppliesOneThatHappenedWhileStarting() async {
        let shell = FakeShell()
        shell.holdStart = true
        let (session, screen) = makeSession(shell)
        await waitUntil { shell.starts.count == 1 }
        XCTAssertEqual(shell.starts.first?.cols, TerminalSession.columns)

        screen.onResize?(132, 40)
        shell.releaseStart()
        await waitUntil { !shell.resizes.isEmpty }
        XCTAssertEqual(shell.resizes.first?.0, "t1")
        XCTAssertEqual(shell.resizes.first?.1, 132)
        XCTAssertEqual(shell.resizes.first?.2, 40)

        screen.onResize?(90, 20)
        await waitUntil { shell.resizes.count == 2 }
        XCTAssertEqual(shell.resizes.last?.1, 90)
        session.stop()
    }

    func testExitStaysOnScreenAndRestartOpensANewShellInTheSameScreen() async {
        let shell = FakeShell()
        shell.reads = [FakeShell.exited("logout\r\n", code: 130)]
        let (session, screen) = makeSession(shell)
        await waitUntil { session.hasExited }
        XCTAssertEqual(screen.notes, ["shell exited with code 130"])
        XCTAssertEqual(session.phase, .exited("shell exited with code 130"))

        shell.startResult = InspectorShellTaskStart(success: true, taskId: "t2", error: nil)
        session.restart()
        await waitUntil { session.phase == .running }

        XCTAssertEqual(shell.starts.count, 2)
        // Only the first configure cleared the screen; a restart keeps the scrollback.
        XCTAssertEqual(screen.resets, 1)
        // The ended shell is gone already; only a live one is killed.
        XCTAssertTrue(shell.kills.isEmpty)
        session.stop()
        await waitUntil { shell.kills == ["t2"] }
    }

    func testAnotherWorkspaceIsANewShellInAFreshScreen() async {
        let shell = FakeShell()
        let (session, screen) = makeSession(shell)
        await waitUntil { session.phase == .running }

        session.configure(workspaceRoot: "/tmp/project")
        XCTAssertEqual(shell.starts.count, 1)

        shell.startResult = InspectorShellTaskStart(success: true, taskId: "t2", error: nil)
        session.configure(workspaceRoot: "/tmp/other")
        await waitUntil { shell.kills == ["t1"] && shell.starts.count == 2 }

        XCTAssertEqual(screen.resets, 2)
        session.stop()
    }

    func testClosingAMidStartTabKillsTheShellItJustOpened() async {
        let shell = FakeShell()
        shell.holdStart = true
        let (session, _) = makeSession(shell)
        await waitUntil { shell.starts.count == 1 }

        session.stop()
        shell.releaseStart()
        await waitUntil { shell.kills == ["t1"] }

        XCTAssertEqual(shell.kills, ["t1"])
        XCTAssertEqual(session.phase, .idle)
    }

    func testStartFailureIsShownInTheTerminal() async {
        let shell = FakeShell()
        shell.startResult = InspectorShellTaskStart(success: false, taskId: nil, error: "no pty")
        let (session, screen) = makeSession(shell)

        await waitUntil { session.hasExited }

        XCTAssertEqual(screen.notes.count, 1)
        XCTAssertTrue(screen.notes[0].contains("no pty"))
    }

    func testAShellWhoseReadsKeepFailingIsReportedLost() async {
        let shell = FakeShell()
        shell.readThrows = true
        let (session, screen) = makeSession(shell)

        await waitUntil { session.hasExited }

        XCTAssertEqual(shell.readOffsets.count, TerminalSession.maxReadFailures)
        XCTAssertEqual(screen.notes, ["lost the connection to the shell"])
    }

    func testOutputBeforeAScreenExistsIsShownWhenOneIsAttached() async {
        let shell = FakeShell()
        shell.reads = [FakeShell.running("early\r\n")]
        let session = TerminalSession(shell: shell)
        session.configure(workspaceRoot: "/tmp/project")
        await waitUntil { shell.readOffsets.count == 2 }

        let screen = FakeScreen()
        session.attach(screen: screen)

        XCTAssertEqual(screen.fed, ["early\r\n"])
        session.stop()
    }

    func testNoWorkspaceNoShell() {
        let shell = FakeShell()
        let (session, _) = makeSession(shell, configure: false)
        session.configure(workspaceRoot: nil)
        session.configure(workspaceRoot: "")
        XCTAssertEqual(session.phase, .idle)
        XCTAssertTrue(shell.starts.isEmpty)
    }

    func testSwiftTermScreenForwardsKeysAndSizeAndFollowsTheAppearance() {
        let screen = SwiftTermScreen()
        var typed: [String] = []
        var sizes: [String] = []
        screen.onInput = { typed.append($0) }
        screen.onResize = { sizes.append("\($0)x\($1)") }

        screen.send(source: screen.terminalView, data: Array("ls\r".utf8)[...])
        screen.sizeChanged(source: screen.terminalView, newCols: 90, newRows: 20)
        screen.sizeChanged(source: screen.terminalView, newCols: 0, newRows: 0)

        XCTAssertEqual(typed, ["ls\r"])
        XCTAssertEqual(sizes, ["90x20"])
        XCTAssertEqual(screen.size?.cols, 90)

        screen.terminalView.appearance = NSAppearance(named: .darkAqua)
        TerminalPalette.apply(to: screen.terminalView)
        let dark = screen.terminalView.nativeBackgroundColor
        screen.terminalView.appearance = NSAppearance(named: .aqua)
        TerminalPalette.apply(to: screen.terminalView)
        XCTAssertNotEqual(dark, screen.terminalView.nativeBackgroundColor)
    }

    func testTerminalTrafficRidesItsOwnConnectionPool() {
        let api = MokunAPIService.shared
        for method in IpcActionLane.terminalMethods {
            XCTAssertTrue(api.actionSession(for: method) === api.terminalSession, method)
        }
        XCTAssertTrue(api.actionSession(for: "sendMessage") === api.session)
        XCTAssertTrue(IpcActionLane.terminalMethods.isDisjoint(with: IpcActionLane.controlMethods))
        XCTAssertTrue(IpcActionLane.terminalMethods.isDisjoint(with: IpcActionLane.liveViewMethods))
        let waitSeconds = TimeInterval(TerminalSession.readWaitMs) / 1000
        XCTAssertGreaterThan(IpcActionLane.terminalConfiguration().timeoutIntervalForRequest, waitSeconds)
    }

    func testAShellStaysWithItsRuntimeWhenTheClientMovesOn() async {
        let client = FakeShell()
        let first = FakeShell()
        let second = FakeShell()
        second.startResult = InspectorShellTaskStart(success: true, taskId: "t2", error: nil)
        client.currentRuntime = first
        var runtime = "http://127.0.0.1:1111"
        let session = TerminalSession(shell: client, runtimeIdentity: { runtime })
        first.reads = [FakeShell.running("one\r\n")]
        let screen = FakeScreen()
        session.attach(screen: screen)
        session.configure(workspaceRoot: "/tmp/project-a")

        client.currentRuntime = second
        runtime = "http://127.0.0.1:2222"
        await waitUntil { first.readOffsets.count == 2 }
        XCTAssertEqual(session.phase, .running, "its runtime is still there")
        XCTAssertTrue(second.readOffsets.isEmpty)

        first.startResult = InspectorShellTaskStart(success: true, taskId: "t3", error: nil)
        session.restart(in: "/tmp/project-b")
        await waitUntil { first.kills == ["t1"] && first.starts.count == 2 && session.phase == .running }
        XCTAssertTrue(second.starts.isEmpty, "a new shell of this tab opens on the tab's runtime")
        XCTAssertEqual(session.workspaceRoot, "/tmp/project-a")

        first.startThrows = true
        session.restart(in: "/tmp/project-b")
        await waitUntil { first.kills == ["t1", "t3"] && second.starts.count == 1 && session.phase == .running }
        XCTAssertEqual(session.workspaceRoot, "/tmp/project-b", "its runtime is gone: the tab moves")
        XCTAssertTrue(second.kills.isEmpty, "the new runtime does not know the old task")
        session.stop()
        await waitUntil { second.kills == ["t2"] }
    }

    func testNewShellWaitsWhileNoProjectIsServedAndTheTabsRuntimeIsGone() async {
        let client = FakeShell()
        let first = FakeShell()
        let second = FakeShell()
        first.reads = [FakeShell.exited("", code: 0)]
        client.currentRuntime = first
        let session = TerminalSession(shell: client, runtimeIdentity: { "r" })
        session.configure(workspaceRoot: "/tmp/project-a")
        await waitUntil { session.hasExited }

        client.currentRuntime = second
        first.startThrows = true
        session.restart(in: nil)
        await waitUntil { first.starts.count == 2 && session.hasExited }

        XCTAssertTrue(second.starts.isEmpty)
        XCTAssertEqual(session.workspaceRoot, "/tmp/project-a")
    }

    func testAnswersOfTheTerminalReachTheShellButAreNotTyping() async {
        let screen = SwiftTermScreen()
        var typed: [String] = []
        var replies: [String] = []
        screen.onInput = { typed.append($0) }
        screen.onReply = { replies.append($0) }

        // The shell asks where the cursor is.
        screen.feed("\u{1B}[6n")
        await waitUntil { !replies.isEmpty }
        screen.terminalView.send(txt: "ls")
        await waitUntil { !typed.isEmpty }

        XCTAssertEqual(replies, ["\u{1B}[1;1R"])
        XCTAssertEqual(typed, ["ls"])
    }

    func testOnlyTypingMakesATabHoldItsRuntime() async {
        let shell = FakeShell()
        let (session, screen) = makeSession(shell)
        await waitUntil { session.phase == .running }

        screen.onReply?("\u{1B}[1;1R")
        XCTAssertFalse(session.holdsRuntime)
        screen.onInput?("l")
        XCTAssertTrue(session.holdsRuntime)
        session.stop()
        XCTAssertFalse(session.holdsRuntime)
    }

    func testAnUnusedTabGoesWithItsRuntimeAndAUsedOneStaysEnded() async {
        let killed = InspectorShellTaskRead(
            success: true, status: "killed", output: "", exitCode: nil, signal: nil, error: nil
        )
        let shell = FakeShell()
        shell.readThrows = true
        let store = TerminalTabStore(makeSession: { TerminalSession(shell: shell, runtimeIdentity: { "r" }) })
        store.addTab(workspaceRoot: "/tmp/garden")
        await waitUntil { store.tabs.isEmpty }
        await waitUntil { shell.kills == ["t1"] }

        shell.readThrows = false
        shell.reads = [killed]
        store.addTab(workspaceRoot: "/tmp/garden")
        await waitUntil { store.tabs.isEmpty }

        shell.reads = [killed]
        store.addTab(workspaceRoot: "/tmp/garden")
        // Typed before the shell is up: it counts.
        store.activeTab?.screen.onInput?("ls\r")
        await waitUntil { store.activeTab?.session.hasExited == true }

        XCTAssertEqual(store.tabs.count, 1)
    }

    func testATabOnceTypedIntoNeverVanishesThoughItsNewShellHoldsNothing() async {
        let shell = FakeShell()
        shell.reads = [FakeShell.exited("built\r\n", code: 0)]
        let store = TerminalTabStore(makeSession: { TerminalSession(shell: shell, runtimeIdentity: { "r" }) })
        store.addTab(workspaceRoot: "/tmp/garden")
        store.activeTab?.screen.onInput?("make\r")
        await waitUntil { store.activeTab?.session.hasExited == true }

        shell.reads = [
            InspectorShellTaskRead(success: true, status: "killed", output: "", exitCode: nil, signal: nil, error: nil)
        ]
        store.activeTab?.session.restart()
        await waitUntil { shell.starts.count == 2 && store.activeTab?.session.hasExited == true }
        await waitUntil { shell.kills == ["t1"] }

        XCTAssertEqual(store.tabs.count, 1)
        XCTAssertEqual(store.activeTab?.session.holdsRuntime, false)
    }

    func testTheTabOnScreenStaysEndedWhenItsRuntimeStopsAnswering() async {
        let shell = FakeShell()
        shell.readThrows = true
        let store = TerminalTabStore(makeSession: { TerminalSession(shell: shell, runtimeIdentity: { "r" }) })
        store.isDrawerShown = true
        store.addTab(workspaceRoot: "/tmp/garden")
        store.addTab(workspaceRoot: "/tmp/bakery")
        let onScreen = store.activeTabId

        await waitUntil { store.tabs.count == 1 && store.activeTab?.session.hasExited == true }

        XCTAssertEqual(store.tabs.map(\.id), [onScreen])
    }

    func testTabsStayWhenAnotherProjectIsShown() async {
        let shell = FakeShell()
        let store = TerminalTabStore(makeSession: { TerminalSession(shell: shell, runtimeIdentity: { "r" }) })

        store.show(project: "/tmp/garden")
        await waitUntil { shell.starts.count == 1 }
        let first = store.activeTabId
        store.show(project: nil)
        store.show(project: "/tmp/bakery")
        await waitUntil { shell.starts.count == 2 }

        XCTAssertEqual(store.tabs.map(\.label), ["garden 1", "bakery 2"])
        store.show(project: "/tmp/garden")
        XCTAssertEqual(store.activeTabId, first)
        XCTAssertEqual(store.tabs.count, 2)
        XCTAssertTrue(shell.kills.isEmpty)

        for tab in store.tabs { store.closeTab(tab.id) }
        await waitUntil { shell.kills.count == 2 }
        XCTAssertTrue(store.tabs.isEmpty)
    }

    func testAProjectIsServedOnlyWhenRuntimeClientAndSurfaceAgree() {
        let folder = URL(fileURLWithPath: "/tmp/garden")
        func served(
            _ state: RuntimeManager.RuntimeState = .running, _ mode: MokunSurfaceMode = .code,
            port: Int? = 1111, client: String = "http://127.0.0.1:1111"
        ) -> String? {
            TerminalTabStore.servedProject(state: state, mode: mode, folder: folder, runtimePort: port, clientURL: client)
        }

        XCTAssertEqual(served(), "/tmp/garden")
        XCTAssertNil(served(.relaunching))
        XCTAssertNil(served(.running, .chat))
        XCTAssertNil(served(client: "http://127.0.0.1:2222"), "the client has not moved yet")
        XCTAssertNil(served(port: nil, client: ""))
    }

    func testTheShellLaneKeepsTheAddressItWasPinnedTo() throws {
        let api = MokunAPIService.shared
        let previous = (api.baseURL, api.authToken)
        defer { (api.baseURL, api.authToken) = previous }
        api.baseURL = "http://127.0.0.1:1111"
        api.authToken = "test-token-a"

        let lane = try XCTUnwrap(api.pinnedToCurrentRuntime() as? PinnedShellRuntime)
        api.baseURL = "http://127.0.0.1:2222"
        api.authToken = "test-token-b"

        let request = try XCTUnwrap(lane.request("killInspectorShellTask", params: ["taskId": "t1"]))
        XCTAssertEqual(request.url?.absoluteString, "http://127.0.0.1:1111/api/action")
        XCTAssertEqual(request.value(forHTTPHeaderField: "X-Mokun-Token"), "test-token-a")
    }

    func testASessionThatIsDroppedIsReleased() async {
        let shell = FakeShell()
        var session: TerminalSession? = TerminalSession(shell: shell, runtimeIdentity: { "r" })
        weak var released = session
        session?.configure(workspaceRoot: "/tmp/project")
        await waitUntil { shell.readOffsets.count == 1 }

        session = nil
        await waitUntil { released == nil }

        XCTAssertNil(released, "the read loop must not keep the session alive")
        await waitUntil { shell.kills == ["t1"] }
        XCTAssertEqual(shell.kills, ["t1"], "a dropped session ends its shell")
    }

    func testOutputWithoutAScreenIsBounded() {
        let shell = FakeShell()
        let session = TerminalSession(shell: shell, runtimeIdentity: { "r" })
        let chunk = String(repeating: "x", count: 400_000)
        for _ in 0..<10 {
            session.apply(FakeShell.running(chunk))
        }
        let screen = FakeScreen()
        session.attach(screen: screen)
        XCTAssertLessThanOrEqual(screen.fed.joined().utf16.count, TerminalSession.unshownLimit)
    }

    func testClipboardWritesFromTheShellNeedARecentKeystroke() {
        var gate = TerminalClipboardGate()
        let start = ContinuousClock.now
        XCTAssertFalse(gate.allowsWrite(byteCount: 10, at: start), "no user input yet")
        gate.noteUserInput(at: start)
        XCTAssertTrue(gate.allowsWrite(byteCount: 10, at: start + .seconds(1)))
        XCTAssertFalse(gate.allowsWrite(byteCount: 10, at: start + .seconds(30)), "idle user")
        XCTAssertFalse(gate.allowsWrite(byteCount: TerminalClipboardGate.maxBytes + 1, at: start + .seconds(1)))
    }
}
