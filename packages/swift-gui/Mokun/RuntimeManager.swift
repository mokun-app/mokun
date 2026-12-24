// Services/RuntimeManager.swift
// Manages the Node.js Mokun runtime process lifecycle.
//
// WARM RUNTIME POOL: instead of killing the runtime on every project/mode
// switch, the manager keeps the last few runtimes alive — one Node process per
// (workspace, mode). Switching to a pooled runtime is instant: just point the
// API service at its port/token. A runtime boots in about a second but a restart
// loses its running chats, so the pool never evicts one that is mid-run. Each
// pooled runtime holds roughly 370–510 MB; `RuntimePoolSizing` sizes the pool from
// the Mac's memory (or the user's choice) and decides which runtimes may leave.

import Foundation
import Observation
import Darwin

@MainActor
@Observable
final class RuntimeManager {

    // MARK: - State

    enum RuntimeState: Equatable {
        case stopped
        case launching
        case relaunching  // switch in progress — keep ContentView visible
        case running
        case crashed
    }

    var state: RuntimeState = .stopped

    /// Holds the Mac awake while any pooled runtime has a turn running.
    @ObservationIgnored let turnPower = TurnPowerMonitor()
    var port: Int? = nil
    var errorMessage: String? = nil
    /// Soft build-hash drift or hard protocol mismatch (Harness 2.0 §7.3).
    var identityMismatch: RuntimeIdentityMismatch? = nil
    private(set) var currentWorkspace: URL? = nil
    private(set) var surfaceMode: MokunSurfaceMode = .code
    /// What the current `.relaunching` is for, set where it starts: a project opened on the surface already shown
    /// is not a switch of surface. Nil before `launch` has named it (a surface switch announced by `stopForModeSwitch`).
    private(set) var relaunchTarget: RelaunchTarget?
    /// Shared secret received from the runtime on startup.
    /// Must be sent as `X-Mokun-Token` on every IPC request.
    private(set) var authToken: String? = nil
    /// App-side expected build hash from the bundled manifest (nil for bare dev dist).
    var expectedBuildHash: String? = nil

    // MARK: - iOS companion server state (docs/tracker/ios-companion-plan.md §3.2b)

    var companionRunning = false
    var companionPort: Int? = nil
    /// This launch's Mac-only token for the companion runtime's device routes;
    /// phones never see it (each has its own device token).
    var companionToken: String? = nil
    var companionDevices: [CompanionDevice] = []
    var companionPairing: CompanionPairingOffer? = nil
    var companionError: String? = nil
    var companionProcess: Process? = nil
    var companionStopRequested = false
    /// The Mac's "Allow code chats from your phone" switch, as the companion runtime holds it.
    var companionAllowCodeChats = true
    /// Which of the companion's answers may still be stored when they arrive.
    @ObservationIgnored var companionReads = CompanionReadOrder()
    /// Answers the companion's Mac-only routes in tests; nil asks the running companion.
    @ObservationIgnored var companionAdminStub: (@MainActor (_ route: String, _ body: [String: Any]?) async -> Data?)?
    /// The long poll that starts code runtimes the phone asked for (`GET /api/companion/wake`).
    var companionWakeTask: Task<Void, Never>? = nil

    // MARK: - Pool

    /// `@MainActor` because every field is read and written from the manager,
    /// which is main-actor isolated. Marking it makes that fact checkable
    /// instead of assumed — the spawn path hands instances across `Task`
    /// boundaries, which Swift 6 rejects for a non-Sendable type.
    @MainActor
    final class PooledRuntime {
        let key: String
        /// The process root (`--workspace`). A chat runtime runs in the Chat Workspace.
        let workspace: URL
        let mode: MokunSurfaceMode
        let process: Process
        let port: Int
        let token: String
        var lastUsed: Date
        /// The project the runtime serves now: a chat runtime serves every chat
        /// project and switches between them by IPC (`openChatProject`), never
        /// by a relaunch. Code: the process root.
        var served: URL

        init(
            key: String, workspace: URL, mode: MokunSurfaceMode, process: Process, port: Int, token: String,
            served: URL? = nil
        ) {
            self.key = key
            self.workspace = workspace
            self.mode = mode
            self.process = process
            self.port = port
            self.token = token
            self.lastUsed = Date()
            self.served = served ?? workspace
        }
    }

    /// Chat plus the most recently used code runtimes stay warm — the first
    /// switch in either direction attaches instantly. Several warm runtimes
    /// share CodeGraph's project SQLite safely through the runtime's per-project
    /// write lock (`gui/codegraph-manager.ts`). Same-folder runtimes cannot
    /// coexist — the pool key dedupes them into one process.
    /// Memory-derived unless the user chose a number (`RuntimePoolSizing.capacity`).
    var poolCapacity: Int {
        RuntimePoolSizing.capacity(
            physicalMemory: ProcessInfo.processInfo.physicalMemory,
            observedFootprints: pool.values.compactMap {
                RuntimePoolSizing.footprint(ofProcess: $0.process.processIdentifier)
            },
            override: UserDefaults.standard.integer(forKey: MokunDefaultsKey.runtimePoolSlots)
        )
    }

    /// Code runtimes the pool can keep for agents: the chat runtime holds one slot.
    var keepAliveCodeSlots: Int { poolCapacity - 1 }

    var pool: [String: PooledRuntime] = [:]
    /// An agent has a schedule or folder trigger: the chat runtime plans and runs
    /// it, so the pool never evicts that runtime (tracker D7).
    var agentsKeepAlive = false
    /// Pool keys of code runtimes kept up for agents with schedule or folder triggers in
    /// their workspace. The one eviction condition: a kept runtime is never a victim.
    private(set) var keptWorkspaceKeys: Set<String> = []
    /// Folders of the terminal tabs the user works in (`TerminalTabStore.heldRoots`), asked each time:
    /// their code runtimes are neither evicted nor put to sleep. The app sets it.
    @ObservationIgnored var terminalRoots: @MainActor () -> Set<String> = { [] }
    /// Pool keys of runtimes a phone woke, each kept until its time is up; every wake
    /// extends it. The phone is using that runtime, so the pool does not evict it for a window.
    private var phoneKeptUntil: [String: Date] = [:]
    /// How long a phone-woken runtime stays protected from eviction after its last wake.
    /// @provenance design
    private nonisolated static let phoneKeepSeconds: TimeInterval = 30 * 60
    /// A phone wake may overflow the pool by one runtime, the same overflow `launch` allows
    /// while a switch is landing; beyond it the wake waits for a slot.
    private var phoneWakeCeiling: Int { poolCapacity + 1 }
    var activeKey: String? = nil
    /// In-flight spawns. Later callers (e.g. a user launch racing a startup
    /// preload of the same workspace) await the SAME task instead of either
    /// duplicating the process or silently dropping the request.
    private var spawnTasks: [String: Task<PooledRuntime?, Never>] = [:]
    /// Most recent spawn failure — surfaced by launch() even when the failed
    /// spawn itself was a background preload that must not touch UI state.
    private var lastSpawnError: String?
    /// Latest-wins token of `launch`/`stop`: a launch that finds it moved on after an
    /// await was superseded and must not activate, report a crash or touch the chrome.
    private var launchGeneration = 0
    /// Processes between `run()` and the pool: a quit during boot must still reach them.
    var bootingProcesses: [Process] = []

    /// What a relaunch shows: the surface it switches to, or the project it opens on the same surface.
    enum RelaunchTarget: Equatable {
        case surface(MokunSurfaceMode)
        case project(name: String)

        static func make(from current: MokunSurfaceMode, to mode: MokunSurfaceMode, workspace: URL) -> RelaunchTarget {
            mode == current ? .project(name: workspace.lastPathComponent) : .surface(mode)
        }
    }

    static func poolKey(workspace: URL, mode: MokunSurfaceMode) -> String {
        "\(mode.rawValue)|\(processWorkspace(for: workspace, mode: mode).standardizedFileURL.path)"
    }

    /// The folder a runtime process runs in: one chat runtime (the Chat
    /// Workspace) serves every chat project; a code runtime runs in its repo.
    static func processWorkspace(for workspace: URL, mode: MokunSurfaceMode) -> URL {
        mode == .chat ? MokunAppPaths.chatWorkspaceURL : workspace
    }

    nonisolated static func sameFolder(_ a: URL?, _ b: URL?) -> Bool {
        guard let a, let b else { return false }
        return a.standardizedFileURL.path == b.standardizedFileURL.path
    }

    // MARK: - Public API

    /// Launch (or instantly attach to) the Mokun runtime for a workspace.
    /// Pooled runtimes switch in milliseconds; new workspaces spawn a fresh
    /// process while the previous one stays alive in the pool.
    /// `respawn` discards a warm runtime for the workspace first (the build-mismatch "Retry").
    func launch(workspace: URL, mode: MokunSurfaceMode = .code, respawn: Bool = false) async {
        let key = Self.poolKey(workspace: workspace, mode: mode)
        launchGeneration += 1
        let generation = launchGeneration

        // Fast path: warm runtime available — just repoint the connection.
        if let pooled = pool[key], pooled.process.isRunning {
            // A chat runtime serving another project switches by IPC first
            // (`ModeSwitchCoordinator`); reaching here with a different project
            // means that failed (an older runtime) — the restart path below.
            if !respawn, Self.sameFolder(pooled.served, workspace) {
                await activate(pooled)
                return
            }
            kill(pooled)
            pool.removeValue(forKey: key)
            if activeKey == key { activeKey = nil }
        }

        // Keep the UI visible if something is already running (.relaunching),
        // only show the full splash on a true cold start.
        if state == .running || state == .relaunching {
            state = .relaunching
            relaunchTarget = RelaunchTarget.make(from: surfaceMode, to: mode, workspace: workspace)
        } else {
            state = .launching
        }
        errorMessage = nil
        // Reflect the target immediately so the chrome shows where we're going.
        currentWorkspace = workspace
        surfaceMode = mode

        // Idle code runtimes leave BEFORE the spawn, so their SIGTERM grace
        // overlaps the new process's boot. A full pool of chat + the ACTIVE
        // code runtime has nobody idle to spare: it overflows by one until
        // the switch lands and `trimPoolAfterActivation` drops the old code runtime.
        let inFlight = spawningCount
        await evictIdleRuntimes(
            keeping: poolCapacity - inFlight - (spawnTasks[key] == nil ? 1 : 0),
            mayEvictChat: false
        )
        guard generation == launchGeneration else { return }

        let spawned = await spawnPooled(
            workspace: workspace, mode: mode, key: key, userInitiated: true
        )
        guard generation == launchGeneration else { return }
        guard var pooled = spawned else {
            state = .crashed
            errorMessage = errorMessage ?? lastSpawnError ?? String(localized: "Runtime failed to start.")
            return
        }
        // Joined a startup preload that opened another chat project: start
        // again in the one asked for (the runtime picks its first project at boot).
        if !Self.sameFolder(pooled.served, workspace) {
            kill(pooled)
            pool.removeValue(forKey: key)
            let respawnedRuntime = await spawnPooled(
                workspace: workspace, mode: mode, key: key, userInitiated: true
            )
            guard generation == launchGeneration else { return }
            guard let respawned = respawnedRuntime else {
                state = .crashed
                errorMessage = errorMessage ?? lastSpawnError ?? String(localized: "Runtime failed to start.")
                return
            }
            pooled = respawned
        }
        await activate(pooled)
        await trimPoolAfterActivation()
    }

    /// Spawn a runtime into the pool WITHOUT switching to it. Used at startup
    /// (warm the most likely workspaces while the splash/welcome screen shows)
    /// so the first real open attaches instantly.
    func preload(workspace: URL, mode: MokunSurfaceMode) async {
        let key = Self.poolKey(workspace: workspace, mode: mode)
        guard pool[key] == nil, spawnTasks[key] == nil else { return }
        guard occupiedSlots < poolCapacity else { return }
        guard FileManager.default.fileExists(atPath: workspace.path) else { return }

        _ = await spawnPooled(workspace: workspace, mode: mode, key: key, userInitiated: false)
    }

    /// The warm chat runtime for a client that needs the runtime before any
    /// space is open (first-run onboarding): joins a startup preload still
    /// booting, or spawns it when none exists. Never switches to it.
    func warmChatRuntime(workspace: URL) async -> PooledRuntime? {
        let key = Self.poolKey(workspace: workspace, mode: .chat)
        if let pooled = pool[key], pooled.process.isRunning { return pooled }
        return await spawnPooled(workspace: workspace, mode: .chat, key: key, userInitiated: false)
    }

    /// Keeps a code runtime up for each of these workspaces (they run their own agents' schedules)
    /// and lets the previous ones go back to the normal pool rules. The caller chose them within
    /// `keepAliveCodeSlots`; spawning stays behind the same dedupe as every other runtime.
    func keepCodeRuntimesAlive(_ workspaces: [URL]) async {
        let wanted = workspaces.map { ($0, Self.poolKey(workspace: $0, mode: .code)) }
        keptWorkspaceKeys = Set(wanted.map(\.1))
        for (workspace, key) in wanted where pool[key] == nil && FileManager.default.fileExists(atPath: workspace.path) {
            _ = await spawnPooled(workspace: workspace, mode: .code, key: key, userInitiated: false)
        }
    }

    /// Starts the runtime the phone needs — the chat runtime, or the code runtime of
    /// `workspace` — without switching the window to it. Evicts an idle runtime the way
    /// `launch` does, keeps this one from eviction for `phoneKeepSeconds` (each wake renews
    /// it) and never touches `activeKey`.
    func wakeRuntimeForPhone(workspace: URL, mode: MokunSurfaceMode, now: Date = Date()) async {
        let key = Self.poolKey(workspace: workspace, mode: mode)
        phoneKeptUntil = phoneKeptUntil.filter { $0.value > now }
        guard FileManager.default.fileExists(atPath: workspace.path) else { return }
        if let pooled = pool[key], pooled.process.isRunning {
            phoneKeptUntil[key] = now.addingTimeInterval(Self.phoneKeepSeconds)
            pooled.lastUsed = now
            return
        }
        if spawnTasks[key] == nil {
            await evictIdleRuntimes(keeping: poolCapacity - spawningCount - 1, mayEvictChat: false)
            guard occupiedSlots < phoneWakeCeiling else { return }
        }
        phoneKeptUntil[key] = now.addingTimeInterval(Self.phoneKeepSeconds)
        _ = await spawnPooled(workspace: workspace, mode: mode, key: key, userInitiated: false)
    }

    /// Runtimes the pool never picks as an eviction victim: kept for agents, in use by a phone, or
    /// running a terminal tab's shell.
    var protectedRuntimeKeys: Set<String> {
        keptWorkspaceKeys
            .union(phoneKeptUntil.filter { $0.value > Date() }.keys)
            .union(terminalRuntimeKeys)
    }

    private var terminalRuntimeKeys: Set<String> {
        Set(terminalRoots().map { Self.poolKey(workspace: URL(fileURLWithPath: $0), mode: .code) })
    }

    /// Deduplicated spawn: joins an in-flight spawn for the same key, inserts
    /// a successful result into the pool, and records (but does not display)
    /// failures unless the spawn was user-initiated.
    private func spawnPooled(
        workspace: URL,
        mode: MokunSurfaceMode,
        key: String,
        userInitiated: Bool
    ) async -> PooledRuntime? {
        if let existing = spawnTasks[key] {
            let joined = await existing.value
            if let pooled = joined, pooled.process.isRunning { return pooled }
            return nil
        }
        let task = Task { [weak self] in
            await self?.spawnRuntime(
                workspace: workspace, mode: mode, key: key, userInitiated: userInitiated
            )
        }
        spawnTasks[key] = task
        let result = await task.value
        spawnTasks[key] = nil
        if let pooled = result {
            pool[key] = pooled
        } else {
            // No launch will land for this spawn: settle any trim it held back.
            await trimPoolAfterActivation()
        }
        return result
    }

    func reportSpawnFailure(_ message: String, userInitiated: Bool) {
        lastSpawnError = message
        // Background preloads must never stomp the UI of whatever the user is
        // actually working in.
        guard userInitiated else { return }
        errorMessage = message
        state = .crashed
    }

    
    /// The running chat runtime now serves `project` (its `openChatProject`
    /// succeeded): the chrome and the pool follow without a relaunch.
    func noteServedChatProject(_ project: URL) {
        guard let key = activeKey, let pooled = pool[key], pooled.mode == .chat else { return }
        pooled.served = project
        pooled.lastUsed = Date()
        currentWorkspace = project
        if state == .relaunching { state = .running }
    }

    /// A chat runtime is up and connected: a project switch is an IPC call.
    var servesChatProjects: Bool {
        guard state == .running || state == .relaunching, surfaceMode == .chat,
              let key = activeKey, let pooled = pool[key] else { return false }
        return pooled.process.isRunning
    }

    /// Code workspaces with a running runtime in the pool, as standardized folder paths. The open one is among them.
    var pooledCodeRoots: Set<String> {
        Set(pool.values.filter { $0.mode == .code && $0.process.isRunning }.map { $0.served.standardizedFileURL.path })
    }

    /// A runtime could be spawned without making another leave (a mere expand never evicts).
    var hasFreeSlot: Bool { occupiedSlots < poolCapacity }

    /// Port and token of the pooled code runtime of `workspace`, for a read-only probe of its activity.
    func codeEndpoint(for workspace: URL) -> (port: Int, token: String)? {
        guard let pooled = pool[Self.poolKey(workspace: workspace, mode: .code)], pooled.process.isRunning else { return nil }
        return (pooled.port, pooled.token)
    }

    /// Puts the code runtime of `workspace` to sleep, unless a terminal tab's shell runs on it. The open
    /// workspace's runtime goes through `stop()`; the caller has checked that no chat there is working
    /// (`CodeSleepVerdict`).
    func sleepRuntime(workspace: URL) {
        let key = Self.poolKey(workspace: workspace, mode: .code)
        guard !terminalRuntimeKeys.contains(key) else { return }
        if activeKey == key { return stop() }
        guard let pooled = pool[key] else { return }
        kill(pooled)
        pool.removeValue(forKey: key)
        keptWorkspaceKeys.remove(key)
    }

    /// Starts the sleep guard: every live pooled runtime is asked whether a turn or a model download runs; a dead one counts as idle.
    func startTurnPower() {
        turnPower.start { [weak self] in
            guard let self else { return false }
            let endpoints = self.pool.values.filter { $0.process.isRunning }.map { (port: $0.port, token: $0.token) }
            return await withTaskGroup(of: Bool.self) { group in
                for endpoint in endpoints {
                    group.addTask {
                        await RuntimeBusyProbe.needsAwake(port: endpoint.port, token: endpoint.token)
                    }
                }
                for await busy in group where busy { return true }
                return false
            }
        }
    }

    /// Terminate the ACTIVE runtime (explicit user stop) and drop it from the pool.
    func stop() {
        launchGeneration += 1
        if let key = activeKey, let pooled = pool[key] {
            kill(pooled)
            pool.removeValue(forKey: key)
        }
        activeKey = nil
        port = nil
        authToken = nil
        currentWorkspace = nil
        surfaceMode = .code
        state = .stopped
    }

    /// Terminate every pooled runtime. Called from `applicationWillTerminate`, so
    /// the wait is deliberately blocking — see `terminate(_:grace:blocking:)`.
    ///
    /// SIGTERM goes to every runtime first, then we wait once. Killing them one
    /// after another would serialise the grace periods (n × 2s); this way the
    /// whole quit costs one grace period regardless of pool size.
    func stopAll() {
        launchGeneration += 1
        turnPower.shutDown()
        let processes = pool.values.map(\.process) + bootingProcesses + [companionProcess].compactMap { $0 }
        for process in processes where process.processIdentifier > 0 {
            Foundation.kill(-process.processIdentifier, SIGTERM)
        }
        let deadline = Date().addingTimeInterval(Self.terminationGraceSeconds)
        while processes.contains(where: { $0.isRunning }), Date() < deadline {
            usleep(RuntimeReapTiming.graceSlice)
        }
        for process in processes where process.isRunning {
            let pid = process.processIdentifier
            Foundation.kill(-pid, SIGKILL)
            Foundation.kill(pid, SIGKILL)
        }
        // Let the kills land before the app image goes away.
        let reapDeadline = Date().addingTimeInterval(RuntimeReapTiming.reapDeadline)
        while processes.contains(where: { $0.isRunning }), Date() < reapDeadline {
            usleep(RuntimeReapTiming.reapSlice)
        }

        pool.removeAll()
        activeKey = nil
        port = nil
        authToken = nil
        currentWorkspace = nil
        state = .stopped
        companionStopRequested = true
        companionProcess = nil
        companionRunning = false
        companionPort = nil
    }

    /// Mode-switch hook. With the warm pool the previous runtime is deliberately
    /// KEPT ALIVE — this only flips a running UI into the transitional state so
    /// ContentView stays visible while `launch()` attaches/spawns. A stopped or
    /// crashed manager keeps its state: `launch()` takes the splash path for it.
    func stopForModeSwitch() {
        if state == .running {
            state = .relaunching
            relaunchTarget = nil
        }
    }

    /// Whether `workspace` is already shown or being attached: a crashed or
    /// stopped manager still remembers its last workspace but serves nothing,
    /// so re-opening that folder must launch again.
    func isServingOrAttaching(_ workspace: URL) -> Bool {
        Self.isServingOrAttaching(workspace, current: currentWorkspace, state: state)
    }

    nonisolated static func isServingOrAttaching(_ workspace: URL, current: URL?, state: RuntimeState) -> Bool {
        state != .crashed && state != .stopped && sameFolder(current, workspace)
    }
    // MARK: - Pool internals

    private func activate(_ pooled: PooledRuntime) async {
        pooled.lastUsed = Date()
        activeKey = pooled.key
        currentWorkspace = pooled.served
        surfaceMode = pooled.mode
        port = pooled.port
        authToken = pooled.token
        errorMessage = nil
        state = .running
    }

    /// Pool slots in use, counting spawns still booting (a preload racing a
    /// launch would otherwise both see a free slot).
    private var occupiedSlots: Int { pool.count + spawningCount }

    private var spawningCount: Int { spawnTasks.keys.filter { pool[$0] == nil }.count }

    /// Which pooled runtimes to evict so at most `keeping` remain: never the
    /// active one; idle code runtimes first (least recently used first), the
    /// chat runtime only when `mayEvictChat` — chat is the surface the next
    /// switch back is most likely to want warm.
    nonisolated static func evictionVictims(
        entries: [(key: String, mode: MokunSurfaceMode, lastUsed: Date)],
        activeKey: String?,
        keeping: Int,
        mayEvictChat: Bool,
        protectedKeys: Set<String> = []
    ) -> [String] {
        let candidates = entries
            .filter { $0.key != activeKey && !protectedKeys.contains($0.key) && (mayEvictChat || $0.mode != .chat) }
            .sorted { lhs, rhs in
                if (lhs.mode == .chat) != (rhs.mode == .chat) { return rhs.mode == .chat }
                return lhs.lastUsed < rhs.lastUsed
            }
        let excess = max(0, entries.count - max(0, keeping))
        return candidates.prefix(excess).map(\.key)
    }

    /// Evicts down to `keeping` runtimes, asking each would-be victim whether a chat is mid-run
    /// and sparing it if so. When every candidate is busy the pool stays over its cap, however
    /// far over: a run is never the price of a slot, and the next switch tries again.
    private func evictIdleRuntimes(keeping: Int, mayEvictChat: Bool) async {
        let endpoints = pool.mapValues { (port: $0.port, token: $0.token, running: $0.process.isRunning) }
        let victims = await RuntimePoolSizing.idleVictims(
            entries: pool.values.map { ($0.key, $0.mode, $0.lastUsed) },
            activeKey: activeKey,
            keeping: keeping,
            // The phone's chats run in the chat runtime: it stays while the companion serves one.
            mayEvictChat: mayEvictChat && !agentsKeepAlive && !companionRunning,
            protectedKeys: protectedRuntimeKeys,
            isBusy: { key in
                guard let endpoint = endpoints[key], endpoint.running else { return false }
                return await RuntimeBusyProbe.fetch(port: endpoint.port, token: endpoint.token)
            }
        )
        // The pool moved while the runtimes answered: only a runtime still pooled and not the active one goes.
        for key in victims where key != activeKey {
            guard let victim = pool[key] else { continue }
            kill(victim)
            pool.removeValue(forKey: key)
        }
    }

    /// Slots the post-activation trim keeps, or nil while a spawn is still
    /// booting: that launch trims once it lands, and trimming earlier would
    /// count the booting runtime as occupying a slot and evict the warm chat.
    nonisolated static func postActivationSlots(spawning: Int, capacity: Int) -> Int? {
        spawning == 0 ? capacity : nil
    }

    /// The switch landed on the new runtime: bring the pool back to its cap.
    private func trimPoolAfterActivation() async {
        guard let keeping = Self.postActivationSlots(spawning: spawningCount, capacity: poolCapacity) else { return }
        await evictIdleRuntimes(keeping: keeping, mayEvictChat: true)
    }
}
