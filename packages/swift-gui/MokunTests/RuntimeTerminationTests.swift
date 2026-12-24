import XCTest
@testable import Mokun

/// `RuntimeManager.terminate` is the single termination path for runtimes we own.
/// These drive it against real child processes: the escalation is the whole point,
/// so mocking the signal would test nothing.
final class RuntimeTerminationTests: XCTestCase {

    /// A child in its own process group, so `kill(-pid, …)` reaches it the same way
    /// it reaches a real runtime plus its MCP children.
    private func spawn(_ script: String) throws -> Process {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/bin/sh")
        process.arguments = ["-c", script]
        process.standardOutput = Pipe()
        process.standardError = Pipe()
        try process.run()
        let pid = process.processIdentifier
        XCTAssertGreaterThan(pid, 0)
        setpgid(pid, pid)
        // Give the shell a moment to install its trap before we signal it.
        Thread.sleep(forTimeInterval: 0.3)
        return process
    }

    func testGracefulChildExitsOnSigtermWithoutEscalation() throws {
        // Exits on SIGTERM, like the runtime's `cleanup()` handler.
        let process = try spawn("trap 'exit 0' TERM; while :; do sleep 0.05; done")
        defer { if process.isRunning { process.terminate() } }

        let started = Date()
        RuntimeManager.terminate(process, grace: 2.0, blocking: true)
        let elapsed = Date().timeIntervalSince(started)

        XCTAssertFalse(process.isRunning)
        XCTAssertEqual(process.terminationStatus, 0, "clean exit code must survive")
        XCTAssertLessThan(
            elapsed, 1.0,
            "a child that honours SIGTERM must not be made to wait out the grace period"
        )
    }

    func testWedgedChildIsEscalatedToSigkillAfterGrace() throws {
        // Ignores SIGTERM entirely — the hung-runtime case.
        let process = try spawn("trap '' TERM; while :; do sleep 0.05; done")
        defer { if process.isRunning { process.terminate() } }

        RuntimeManager.terminate(process, grace: 0.4, blocking: true)

        XCTAssertFalse(process.isRunning, "escalation must not leave the process behind")
        XCTAssertEqual(
            process.terminationReason, .uncaughtSignal,
            "a child that ignores SIGTERM is expected to die by signal"
        )
    }

    func testNonBlockingTerminationReturnsImmediatelyAndStillEscalates() throws {
        let process = try spawn("trap '' TERM; while :; do sleep 0.05; done")
        defer { if process.isRunning { process.terminate() } }

        let started = Date()
        RuntimeManager.terminate(process, grace: 0.4, blocking: false)
        XCTAssertLessThan(
            Date().timeIntervalSince(started), 0.2,
            "non-blocking termination must not stall the caller"
        )

        let killed = expectation(description: "escalated to SIGKILL in the background")
        DispatchQueue.global().async {
            let deadline = Date().addingTimeInterval(3)
            while process.isRunning, Date() < deadline { usleep(50_000) }
            if !process.isRunning { killed.fulfill() }
        }
        wait(for: [killed], timeout: 4)
    }
}

final class RuntimePoolEvictionTests: XCTestCase {
    private typealias Entry = (key: String, mode: MokunSurfaceMode, lastUsed: Date)

    private func entry(_ key: String, _ mode: MokunSurfaceMode, age: TimeInterval) -> Entry {
        (key, mode, Date(timeIntervalSince1970: 1_000 - age))
    }

    func testIdleCodeRuntimeLeavesBeforeChat() {
        let victims = RuntimeManager.evictionVictims(
            entries: [entry("chat", .chat, age: 500), entry("codeA", .code, age: 10), entry("codeB", .code, age: 0)],
            activeKey: "codeB",
            keeping: 2,
            mayEvictChat: true
        )
        XCTAssertEqual(victims, ["codeA"], "The older chat runtime stays; the idle code runtime goes")
    }

    func testPreSpawnEvictionNeverTouchesChat() {
        // Active code A + chat, launching code B: nothing idle to spare, the pool overflows by one.
        let victims = RuntimeManager.evictionVictims(
            entries: [entry("chat", .chat, age: 500), entry("codeA", .code, age: 0)],
            activeKey: "codeA",
            keeping: 1,
            mayEvictChat: false
        )
        XCTAssertEqual(victims, [])
    }

    func testActiveRuntimeIsNeverAVictim() {
        let victims = RuntimeManager.evictionVictims(
            entries: [entry("chat", .chat, age: 1), entry("codeA", .code, age: 0)],
            activeKey: "chat",
            keeping: 0,
            mayEvictChat: true
        )
        XCTAssertEqual(victims, ["codeA"])
    }

    func testOldestIdleCodeRuntimeGoesFirst() {
        let victims = RuntimeManager.evictionVictims(
            entries: [entry("codeA", .code, age: 100), entry("codeB", .code, age: 50), entry("chat", .chat, age: 0)],
            activeKey: "chat",
            keeping: 2,
            mayEvictChat: false
        )
        XCTAssertEqual(victims, ["codeA"])
    }

    func testPostActivationTrimWaitsForABootingSpawn() {
        // A active, chat warm, B activated while C still boots: trimming now would
        // count C as a slot and evict the chat runtime.
        XCTAssertNil(RuntimeManager.postActivationSlots(spawning: 1, capacity: 4))
        XCTAssertEqual(RuntimeManager.postActivationSlots(spawning: 0, capacity: 4), 4)
    }

    func testTrimAfterTheLastSpawnLandsKeepsChatAndTheActiveRuntime() {
        // A -> B -> C: when C's launch finishes, both idle code runtimes go, chat stays.
        let victims = RuntimeManager.evictionVictims(
            entries: [
                entry("chat", .chat, age: 500), entry("codeA", .code, age: 20),
                entry("codeB", .code, age: 10), entry("codeC", .code, age: 0)
            ],
            activeKey: "codeC",
            keeping: RuntimeManager.postActivationSlots(spawning: 0, capacity: 2) ?? 0,
            mayEvictChat: true
        )
        XCTAssertEqual(victims, ["codeA", "codeB"])
    }
}

final class RuntimePoolBusyEvictionTests: XCTestCase {
    private typealias Entry = (key: String, mode: MokunSurfaceMode, lastUsed: Date)

    private func entry(_ key: String, _ mode: MokunSurfaceMode, age: TimeInterval) -> Entry {
        (key, mode, Date(timeIntervalSince1970: 1_000 - age))
    }

    private func victims(
        _ entries: [Entry],
        active: String?,
        keeping: Int,
        mayEvictChat: Bool = false,
        protected: Set<String> = [],
        busy: Set<String> = [],
        silent: Set<String> = []
    ) async -> (keys: [String], asked: [String]) {
        let asked = AskedKeys()
        let keys = await RuntimePoolSizing.idleVictims(
            entries: entries, activeKey: active, keeping: keeping, mayEvictChat: mayEvictChat, protectedKeys: protected,
            isBusy: { key in
                asked.append(key)
                return silent.contains(key) ? nil : busy.contains(key)
            }
        )
        return (keys, asked.keys)
    }

    func testARuntimeWithARunningChatIsSkippedAndTheNextIdleOneGoes() async {
        let entries = [entry("chat", .chat, age: 0), entry("codeA", .code, age: 100), entry("codeB", .code, age: 50), entry("codeC", .code, age: 1)]
        let result = await victims(entries, active: "codeC", keeping: 3, busy: ["codeA"])
        XCTAssertEqual(result.keys, ["codeB"], "codeA is the oldest but mid-run, so the pool lets the next idle one go")
        XCTAssertEqual(result.asked, ["codeA", "codeB"])
    }

    func testOldestIdleGoesFirstAndOnlyVictimsAreAsked() async {
        let entries = [entry("chat", .chat, age: 0), entry("codeA", .code, age: 100), entry("codeB", .code, age: 50), entry("codeC", .code, age: 1)]
        let result = await victims(entries, active: "codeC", keeping: 3)
        XCTAssertEqual(result.keys, ["codeA"])
        XCTAssertEqual(result.asked, ["codeA"], "runtimes that stay are never probed")
    }

    func testAPoolFullOfBusyRuntimesStaysOverItsCap() async {
        let entries = [entry("chat", .chat, age: 0), entry("codeA", .code, age: 100), entry("codeB", .code, age: 50), entry("codeC", .code, age: 1)]
        let result = await victims(entries, active: "codeC", keeping: 2, busy: ["codeA", "codeB"])
        XCTAssertEqual(result.keys, [], "no idle runtime to give up: the pool overflows rather than kill a run")
    }

    func testARuntimeThatDoesNotAnswerCountsAsBusy() async {
        let entries = [entry("chat", .chat, age: 0), entry("codeA", .code, age: 100), entry("codeB", .code, age: 50)]
        let result = await victims(entries, active: "chat", keeping: 2, silent: ["codeA"])
        XCTAssertEqual(result.keys, ["codeB"], "unknown is not idle: the silent runtime is spared and the next one goes")
    }

    func testProtectedAndActiveRuntimesAreNeverAskedOrChosen() async {
        let entries = [entry("chat", .chat, age: 0), entry("codeA", .code, age: 100), entry("codeB", .code, age: 50), entry("codeC", .code, age: 1)]
        let result = await victims(entries, active: "codeC", keeping: 1, protected: ["codeA"])
        XCTAssertEqual(result.keys, ["codeB"])
        XCTAssertFalse(result.asked.contains("codeA"))
        XCTAssertFalse(result.asked.contains("codeC"))
        XCTAssertFalse(result.asked.contains("chat"), "chat stays unless the caller allows evicting it")
    }

    func testStateSnapshotCarriesEveryChatsStatusRow() {
        let json = #"{"sessionActivity":{"a":{"status":"running","generating":true},"b":{"status":"idle"}}}"#
        let rows = RuntimeBusyProbe.activity(stateJSON: Data(json.utf8))
        XCTAssertEqual(rows?["a"]?.status, .running)
        XCTAssertEqual(rows?["b"]?.status, .idle)
        XCTAssertNil(RuntimeBusyProbe.activity(stateJSON: Data("{}".utf8)))
    }

    func testRelaunchOnTheShownSurfaceOpensAProjectAndAnotherSurfaceSwitches() {
        let repo = URL(fileURLWithPath: "/tmp/gitea")
        XCTAssertEqual(RuntimeManager.RelaunchTarget.make(from: .code, to: .code, workspace: repo), .project(name: "gitea"))
        XCTAssertEqual(RuntimeManager.RelaunchTarget.make(from: .code, to: .chat, workspace: repo), .surface(.chat))
    }

    func testStateSnapshotIsBusyForAGeneratingOrParkedChat() {
        func busy(_ json: String) -> Bool? { RuntimeBusyProbe.isBusy(stateJSON: Data(json.utf8)) }
        XCTAssertEqual(busy(#"{"sessionActivity":{}}"#), false)
        XCTAssertEqual(busy(#"{"sessionActivity":{"s1":{"generating":false,"phase":"idle","pendingPermission":false,"pendingUserInput":false}}}"#), false)
        XCTAssertEqual(busy(#"{"sessionActivity":{"s1":{"generating":false},"s2":{"generating":true}}}"#), true)
        XCTAssertEqual(busy(#"{"sessionActivity":{"s1":{"pendingPermission":true}}}"#), true)
        XCTAssertEqual(busy(#"{"sessionActivity":{"s1":{"pendingUserInput":true}}}"#), true)
        XCTAssertNil(busy(#"{"error":"nope"}"#), "an answer without the activity map says nothing")
        XCTAssertNil(busy("not json"))
    }
}

private final class AskedKeys: @unchecked Sendable {
    private(set) var keys: [String] = []
    func append(_ key: String) { keys.append(key) }
}

final class RuntimePoolSizingTests: XCTestCase {
    private let gb: UInt64 = 1024 * 1024 * 1024
    private let mb: UInt64 = 1024 * 1024

    func testSlotsFollowAnEighthOfTheMemoryOverTheMeasuredFootprint() {
        // 32 GB / 8 = 4 GB; the heaviest measured runtime holds 400 MB.
        XCTAssertEqual(RuntimePoolSizing.capacity(physicalMemory: 32 * gb, observedFootprints: [250 * mb, 400 * mb], override: 0), 8)
        XCTAssertEqual(RuntimePoolSizing.capacity(physicalMemory: 16 * gb, observedFootprints: [500 * mb], override: 0), 4)
    }

    func testUnmeasuredPoolUsesTheDocumentedEstimate() {
        let estimate = RuntimePoolSizing.estimatedFootprint
        XCTAssertEqual(
            RuntimePoolSizing.capacity(physicalMemory: 16 * gb, observedFootprints: [], override: 0),
            Int((16 * gb / 8) / estimate)
        )
    }

    func testFloorKeepsChatAndOneCodeRuntimeOnASmallMac() {
        XCTAssertEqual(RuntimePoolSizing.capacity(physicalMemory: 4 * gb, observedFootprints: [900 * mb], override: 0), RuntimePoolSizing.floorSlots)
        XCTAssertEqual(RuntimePoolSizing.floorSlots, 2)
    }

    func testCeilingBoundsAHugeMac() {
        XCTAssertEqual(RuntimePoolSizing.capacity(physicalMemory: 512 * gb, observedFootprints: [100 * mb], override: 0), RuntimePoolSizing.ceilingSlots)
    }

    func testTheUsersChoiceWinsOverMemoryWithinTheBounds() {
        XCTAssertEqual(RuntimePoolSizing.capacity(physicalMemory: 8 * gb, observedFootprints: [500 * mb], override: 6), 6)
        XCTAssertEqual(RuntimePoolSizing.capacity(physicalMemory: 512 * gb, observedFootprints: [], override: 3), 3)
        XCTAssertEqual(RuntimePoolSizing.capacity(physicalMemory: 512 * gb, observedFootprints: [], override: 1), 2, "never below chat plus one code runtime")
        XCTAssertEqual(RuntimePoolSizing.capacity(physicalMemory: 8 * gb, observedFootprints: [], override: 99), RuntimePoolSizing.ceilingSlots)
    }

    func testTheMeasuredFootprintOfThisProcessIsReadable() throws {
        let bytes = try XCTUnwrap(RuntimePoolSizing.footprint(ofProcess: getpid()))
        XCTAssertGreaterThan(bytes, 1024 * 1024)
        XCTAssertNil(RuntimePoolSizing.footprint(ofProcess: 0))
    }

    func testEveryPickerChoiceIsAValidOverride() {
        XCTAssertEqual(RuntimePoolSizing.overrideChoices.first, 0, "Automatic leads")
        for choice in RuntimePoolSizing.overrideChoices.dropFirst() {
            XCTAssertEqual(RuntimePoolSizing.capacity(physicalMemory: 8 * gb, observedFootprints: [], override: choice), choice)
        }
    }
}

@MainActor
final class RuntimePoolTerminalHoldTests: XCTestCase {
    private let garden = "/tmp/mokun-terminal-hold-garden"
    private var gardenURL: URL { URL(fileURLWithPath: garden) }
    private var gardenKey: String { RuntimeManager.poolKey(workspace: gardenURL, mode: .code) }

    /// A manager holding one pooled code runtime (never launched), wired to a tab store as the app wires it.
    private func pooledManager(_ shell: FakeShell) -> (RuntimeManager, TerminalTabStore) {
        let store = TerminalTabStore(makeSession: { TerminalSession(shell: shell, runtimeIdentity: { "r" }) })
        let manager = RuntimeManager()
        manager.terminalRoots = { store.heldRoots }
        manager.pool[gardenKey] = RuntimeManager.PooledRuntime(
            key: gardenKey, workspace: gardenURL, mode: .code, process: Process(), port: 1111, token: "test-token"
        )
        return (manager, store)
    }

    private func victims(_ manager: RuntimeManager) -> [String] {
        RuntimeManager.evictionVictims(
            entries: [(gardenKey, .code, Date(timeIntervalSince1970: 0))],
            activeKey: nil, keeping: 0, mayEvictChat: false, protectedKeys: manager.protectedRuntimeKeys
        )
    }

    private func sleepVerdict(_ store: TerminalTabStore) -> CodeSleepVerdict {
        CodeSleepVerdict.make(
            root: garden, activeRoot: nil, pooledRoots: [garden], activeIsWorking: false, busyRoots: [],
            terminalRoots: store.heldRoots
        )
    }

    private func type(into store: TerminalTabStore) {
        store.activeTab?.screen.onInput?("ls\r")
    }

    func testAnUntouchedTabHoldsNothing() async {
        let shell = FakeShell()
        let (manager, store) = pooledManager(shell)
        store.show(project: garden)
        await waitUntil { store.activeTab?.session.phase == .running }

        XCTAssertEqual(victims(manager), [gardenKey])
        XCTAssertEqual(sleepVerdict(store), .allowed)
        manager.sleepRuntime(workspace: gardenURL)
        XCTAssertNil(manager.pool[gardenKey])
    }

    func testATypedIntoTabHoldsItsRuntimeAgainstEvictionAndSleep() async {
        let shell = FakeShell()
        let (manager, store) = pooledManager(shell)
        store.addTab(workspaceRoot: garden)
        await waitUntil { store.activeTab?.session.phase == .running }
        type(into: store)

        XCTAssertEqual(victims(manager), [])
        XCTAssertEqual(sleepVerdict(store), .terminalRunning)
        XCTAssertNotNil(sleepVerdict(store).disabledReason)
        manager.sleepRuntime(workspace: gardenURL)
        XCTAssertNotNil(manager.pool[gardenKey])
    }

    func testAnEndedTabHoldsNothing() async {
        let shell = FakeShell()
        shell.reads = [FakeShell.exited("", code: 0)]
        let (manager, store) = pooledManager(shell)
        store.addTab(workspaceRoot: garden)
        type(into: store)
        await waitUntil { store.activeTab?.session.hasExited == true }

        XCTAssertEqual(victims(manager), [gardenKey])
        XCTAssertEqual(sleepVerdict(store), .allowed)
        manager.sleepRuntime(workspace: gardenURL)
        XCTAssertNil(manager.pool[gardenKey])
    }

    func testClosingTheLastTabOfAProjectReleasesItsRuntime() async {
        let shell = FakeShell()
        let (manager, store) = pooledManager(shell)
        store.addTab(workspaceRoot: garden)
        type(into: store)
        store.addTab(workspaceRoot: garden)
        type(into: store)
        await waitUntil { shell.starts.count == 2 }

        store.closeTab(store.tabs[0].id)
        XCTAssertEqual(victims(manager), [], "the second tab still runs there")
        store.closeTab(store.tabs[0].id)
        XCTAssertEqual(victims(manager), [gardenKey])
        XCTAssertEqual(sleepVerdict(store), .allowed)
    }
}

@MainActor
final class RuntimeLaunchStateTests: XCTestCase {
    func testLatestNodeVersionComparesNumerically() {
        XCTAssertEqual(
            RuntimeManager.latestNodeVersion(in: ["v9.11.2", "v20.11.0", "v18.19.1", "alias", "v20.9.0"]),
            "v20.11.0"
        )
        XCTAssertNil(RuntimeManager.latestNodeVersion(in: ["default", "lts"]))
    }

    func testStopForModeSwitchOnlyFlipsARunningManager() {
        let manager = RuntimeManager()
        manager.state = .crashed
        manager.stopForModeSwitch()
        XCTAssertEqual(manager.state, .crashed, "a crashed manager keeps the splash path of launch()")

        manager.state = .running
        manager.stopForModeSwitch()
        XCTAssertEqual(manager.state, .relaunching)
    }

    func testCrashedManagerDoesNotCountAsServingItsLastWorkspace() {
        let folder = URL(fileURLWithPath: "/tmp/mokun-launch-state-project")
        for state in [RuntimeManager.RuntimeState.running, .relaunching, .launching] {
            XCTAssertTrue(RuntimeManager.isServingOrAttaching(folder, current: folder, state: state))
        }
        for state in [RuntimeManager.RuntimeState.crashed, .stopped] {
            XCTAssertFalse(
                RuntimeManager.isServingOrAttaching(folder, current: folder, state: state),
                "re-opening the folder after a failure must launch again"
            )
        }
        XCTAssertFalse(RuntimeManager.isServingOrAttaching(folder, current: nil, state: .running))
    }
}
