import AppKit
import Foundation
import Observation

/// The app-level side of agents: what the menu bar shows and what keeps the app
/// and its chat runtime alive with no window open. It follows the runtime's
/// pushed `agentsStatus` by observation, not through a view, so it keeps
/// working after the last window closed (tracker D7, D8).
@MainActor
@Observable
final class AgentsBackgroundModel {
    /// The last status of the chat runtime (the only one that plans agents).
    private(set) var status: AgentsStatus?

    var showsMenuBar: Bool { AgentKeepAlive.showsMenuBar(status, agentsKnown: agentsKnown) }
    /// Agents were on show when the chat runtime last answered: the menu bar outlives its going away.
    private var agentsKnown = false
    var needsAttention: Bool { AgentKeepAlive.needsAttention(status) }
    var keepsRunning: Bool { AgentKeepAlive.keepsRunning(status) }
    /// What the menu lists, composed by the runtime.
    var tray: AgentsStatus.Tray { status?.tray ?? .empty }
    /// The Agents page's non-blocking note when more code workspaces have schedules than the pool keeps up.
    private(set) var workspaceNote: String?

    /// Opens a window when none is left; set by the menu bar item, which lives as long as one can be needed.
    var openWindow: (() -> Void)?

    private weak var api: MokunAPIService?
    private weak var runtime: RuntimeManager?
    private weak var appState: MokunAppState?
    private weak var recents: RecentProjectsStore?
    private weak var chatProjects: ChatProjectStore?
    private var tasks: [Task<Void, Never>] = []
    @ObservationIgnored private var zoneObserver: NSObjectProtocol?
    private var workspaceTask: Task<Void, Never>?
    /// The chat runtime's own status while another surface is active.
    private var probed: AgentsStatus?
    private var probeTask: Task<Void, Never>?
    /// What the running probe loop was started for (`AgentStatusProbe.restartKey`).
    private var probeKey: String?
    /// Failed probes in a row; the last answer is dropped at `AgentStatusProbe.missesToClear`.
    private var probeMisses = 0
    /// Menu-bar agents whose run request is in flight: a second click does nothing.
    private(set) var starting: Set<String> = []

    init(status: AgentsStatus? = nil) {
        self.status = status
    }

    func follow(
        api: MokunAPIService, runtime: RuntimeManager, appState: MokunAppState,
        recents: RecentProjectsStore? = nil, chatProjects: ChatProjectStore? = nil
    ) {
        guard self.api == nil else { return }
        self.api = api
        self.runtime = runtime
        self.appState = appState
        self.recents = recents
        self.chatProjects = chatProjects
        refresh()
        track()
        zoneObserver = NotificationCenter.default.addObserver(forName: .NSSystemTimeZoneDidChange, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.systemZoneChanged() }
        }
    }

    /// The runtime plans schedules in the zone the client reports with a request: forget the cached zone and
    /// send every running runtime one cheap call, so the new value reaches it without waiting for other traffic.
    func systemZoneChanged() {
        HostTimeZoneHeader.refreshSystemZone()
        let endpoints = (runtime.map { Array($0.pool.values) } ?? []).filter { $0.process.isRunning }.map { ($0.port, $0.token) }
        launch {
            for (port, token) in endpoints { _ = await AgentStatusProbe.fetch(port: port, token: token) }
        }
    }

    private func track() {
        withObservationTracking {
            _ = api?.chromeState?.agentsStatus
            _ = runtime?.surfaceMode
            _ = runtime?.state
            _ = runtime?.pool.count
            _ = recents?.projects.map(\.path)
        } onChange: { [weak self] in
            Task { @MainActor in
                self?.refresh()
                self?.track()
            }
        }
    }

    private func refresh() {
        guard let runtime else { return }
        updateProbe(chatIsActive: runtime.surfaceMode == .chat)
        applyStatus()
        refreshWorkspaces()
    }

    /// The status the app acts on, and the keep-alive it implies.
    private func applyStatus() {
        guard let api, let runtime else { return }
        let next = AgentKeepAlive.mirrored(incoming: api.chromeState?.agentsStatus, activeMode: runtime.surfaceMode, probed: probed)
        if next != status { status = next }
        agentsKnown = AgentKeepAlive.agentsKnown(after: next, previous: agentsKnown)
        runtime.agentsKeepAlive = keepsRunning
    }

    private func pooledChatRuntime() -> RuntimeManager.PooledRuntime? {
        runtime?.pool.values.first(where: { $0.mode == .chat && $0.process.isRunning })
    }

    /// Whether agent actions have no chat runtime to reach (the menu offers to open it).
    var chatIsDown: Bool {
        guard let runtime else { return false }
        return runtime.surfaceMode == .chat ? runtime.state != .running : pooledChatRuntime() == nil
    }

    /// Outside the chat surface the pushed state is another runtime's: ask the chat runtime itself, so a
    /// schedule keeps the app alive and the menu bar visible whatever tab is open. The loop restarts when
    /// the surface or the pooled chat runtime changes (a runtime coming up is noticed at once), not on every
    /// observed change, and ends with the model.
    private func updateProbe(chatIsActive: Bool) {
        let pooled = pooledChatRuntime()
        let key = AgentStatusProbe.restartKey(chatIsActive: chatIsActive, chatRuntime: pooled.map { ($0.port, $0.token) })
        guard key != probeKey else { return }
        probeKey = key
        probeTask?.cancel()
        probeTask = nil
        probeMisses = 0
        if chatIsActive {
            probed = nil
            return
        }
        if probed == nil { probed = status }
        probeTask = Task { [weak self] in
            while !Task.isCancelled {
                guard let delay = await self?.probeOnce() else { return }
                try? await Task.sleep(for: delay)
            }
        }
    }

    /// One probe. A failed call (or no chat runtime) keeps the last answer for one more round and clears it on
    /// the second miss in a row, asking again at the short interval. Returns how long to wait.
    private func probeOnce() async -> Duration {
        let step = AgentStatusProbe.step(appActive: NSApp.isActive, last: probed)
        guard step.fetch else { return step.next }
        var fetched: AgentsStatus?
        if let pooled = pooledChatRuntime() { fetched = await AgentStatusProbe.fetch(port: pooled.port, token: pooled.token) }
        guard !Task.isCancelled else { return step.next }
        let settled = AgentStatusProbe.settle(fetched: fetched, kept: probed, misses: probeMisses, appActive: NSApp.isActive)
        probeMisses = settled.misses
        if settled.status != probed {
            probed = settled.status
            applyStatus()
        }
        return settled.next
    }

    /// Where agent actions go: the chat runtime, which owns every run. While chat is the active surface that is
    /// the app's own client; elsewhere it is a client of the pooled chat runtime (nil while that is down).
    func agentActions() -> AgentLinkAPI? {
        guard let runtime else { return api }
        if runtime.surfaceMode == .chat { return api }
        guard let pooled = pooledChatRuntime() else { return nil }
        return ChatRuntimeAgents(port: pooled.port, token: pooled.token, statusAgents: status?.agents ?? [])
    }

    /// Asks the runtime which recently opened code workspaces have scheduled agents and keeps a code runtime up
    /// for as many as the pool allows; the rest are named in `workspaceNote`.
    private func refreshWorkspaces() {
        guard let api, let runtime, let recents, runtime.state == .running else { return }
        let paths = recents.projects.map(\.path)
        workspaceTask?.cancel()
        workspaceTask = Task { [weak self] in
            guard let plan = try? await api.listScheduledWorkspaces(paths: paths, slots: runtime.keepAliveCodeSlots),
                  !Task.isCancelled
            else { return }
            self?.workspaceNote = plan.note
            await runtime.keepCodeRuntimesAlive(plan.keep.map { URL(fileURLWithPath: $0) })
        }
    }

    // MARK: Actions

    func showMainWindow() {
        NSApp.activate(ignoringOtherApps: true)
        if let window = Self.mainWindows.first {
            window.deminiaturize(nil)
            window.makeKeyAndOrderFront(nil)
        } else {
            openWindow?()
        }
    }

    func openChat(_ sessionId: String) {
        showMainWindow()
        Task { @MainActor in
            await MokunUserNotification.focusSession(sessionId, appState: appState, apiService: api)
        }
    }

    func runNow(_ row: AgentsStatus.Tray.AgentRow) {
        guard let api = agentActions() else { return reportChatRuntimeDown() }
        guard starting.insert(row.id).inserted else { return }
        launch { [weak self] in
            defer { self?.starting.remove(row.id) }
            do {
                let sessionId = try await api.runAgent(name: row.name, test: false, projectId: row.projectId, extraText: nil)
                self?.openChat(sessionId)
            } catch let refusal as AgentRunRefusal where refusal.needsTrust {
                // The way out of the trust gate is the editor's trust card, not a retry.
                self?.showMainWindow()
                self?.appState?.openAgentEditor(name: row.name, projectId: row.projectId)
                self?.report(String(localized: "\(row.title) needs your trust before it can run."))
            } catch {
                self?.report(String(localized: "Could not start \(row.title) — \(error.localizedDescription)"))
            }
        }
    }

    /// Pauses or resumes every agent trigger of the app (the menu bar's "Pause all automations").
    func setAllPaused(_ paused: Bool) {
        guard let api = agentActions() else { return reportChatRuntimeDown() }
        launch { [weak self] in
            do {
                try await api.setAgentsPaused(paused)
            } catch {
                self?.report(String(localized: "Could not change the pause — \(error.localizedDescription)"))
            }
        }
    }

    /// Answers a waiting run (menu bar or notification button) the way the Agents page does. A notification
    /// names the ask it was posted for (`askId`); when the run has moved on to another ask, nothing is answered.
    func answer(sessionId: String, askId: String? = nil, _ choice: AgentWaitingAnswer.Choice) {
        guard let api = agentActions(), let item = status?.waiting.first(where: { $0.sessionId == sessionId }) else {
            if askId != nil { report(AgentAskError.stale.localizedDescription) }
            return
        }
        if let askId, let current = item.askId, askId != current {
            report(AgentAskError.stale.localizedDescription)
            return
        }
        launch { [weak self] in
            do {
                let scope = choice == .always ? await AgentWaitingAnswer.resolveScope(for: item, known: [], api: api) : nil
                try await AgentWaitingAnswer.perform(choice, item: item, askId: askId, scope: scope, api: api)
            } catch {
                self?.report(String(localized: "Could not answer \(item.title) — \(error.localizedDescription)"))
            }
        }
    }

    private func reportChatRuntimeDown() {
        let text = String(localized: "Chat is not running, so automations cannot be reached.")
        guard Self.hasVisibleWindow else { return MokunUserNotification.postNotice(text) }
        appState?.showToast(text, isError: true, actionTitle: String(localized: "Open Mokun Chat")) { [weak self] in
            self?.openChatRuntime()
        }
    }

    /// Brings the window up on the Chat tab, which starts the chat runtime that owns every agent run.
    func openChatRuntime() {
        showMainWindow()
        guard let appState, let runtime, let recents, let chatProjects else { return }
        ModeSwitchCoordinator.switchSurfaceMode(
            to: .chat, appState: appState, runtimeManager: runtime, recentProjects: recents, chatProjects: chatProjects
        )
    }

    /// A failure of a background action: a toast while a window is on screen, else an OS notification
    /// (a toast with no window is never seen).
    private func report(_ text: String) {
        if Self.hasVisibleWindow {
            appState?.showToast(text, isError: true)
        } else {
            MokunUserNotification.postNotice(text)
        }
    }

    static var hasVisibleWindow: Bool {
        NSApp.isActive && Self.mainWindows.contains { $0.isVisible && !$0.isMiniaturized }
    }

    /// The app's own window(s): previews and presenter windows opened beside it are not what "open Mokun" means.
    private static var mainWindows: [NSWindow] {
        let auxiliary = AuxiliaryWindowRetention.shared.retainedWindows
        return NSApp.windows.filter { window in
            window.canBecomeMain && !(window is NSPanel) && !auxiliary.contains { $0 === window }
        }
    }

    func quit() {
        NSApp.terminate(nil)
    }

    private func launch(_ work: @escaping @MainActor () async -> Void) {
        tasks.removeAll { $0.isCancelled }
        tasks.append(Task { await work() })
    }
}
