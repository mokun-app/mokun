import AppKit
import Foundation

/// What the Code sidebar and a workspace's home do with a workspace: open its chats and its home, start a chat
/// there, start or put to sleep its runtime. The window holds one connection, to the attached workspace's
/// runtime; another workspace is reached by attaching to its pooled runtime (instant) or starting it.
@MainActor
struct CodeWorkspaceActions {
    let apiService: MokunAPIService
    let appState: MokunAppState
    let runtimeManager: RuntimeManager
    let recents: RecentProjectsStore
    let model: CodeWorkspaceModel

    /// The attached workspace's folder.
    var activeRoot: String? { apiService.scope?.workspaceRoot ?? runtimeManager.currentWorkspace?.path }

    var activeIsWorking: Bool {
        apiService.sessionActivity.values.contains { $0.generating || $0.pendingPermission || $0.pendingUserInput }
    }

    func state(ofRoot root: String) -> CodeWorkspaceState {
        model.state(
            root: root, activeRoot: activeRoot, pooledRoots: runtimeManager.pooledCodeRoots, activeIsWorking: activeIsWorking
        )
    }

    func sleepVerdict(ofRoot root: String) -> CodeSleepVerdict {
        CodeSleepVerdict.make(
            root: root,
            activeRoot: activeRoot,
            pooledRoots: runtimeManager.pooledCodeRoots,
            activeIsWorking: activeIsWorking,
            busyRoots: model.busyRoots,
            terminalRoots: runtimeManager.terminalRoots()
        )
    }

    // MARK: Chats

    /// Opens a chat of any workspace: the current runtime focuses its own; another workspace's runtime is
    /// attached first, or started while the transcript shows read-only.
    func openChat(_ session: SessionSummary, in list: SessionListViewModel) {
        let root = session.workspaceRoot
        let name = session.projectName?.nilIfEmpty ?? root.map { URL(fileURLWithPath: $0).lastPathComponent } ?? ""
        appState.navigationGuard.run {
            Task {
                let opened = await CodeChatOpener.open(
                    sessionId: session.id,
                    sessionRoot: root,
                    workspaceName: name,
                    activeRoot: activeRoot,
                    pooledRoots: runtimeManager.pooledCodeRoots,
                    steps: steps(list: list)
                )
                if !opened { appState.showToast(String(localized: "Could not open chat in \(name)"), isError: true) }
            }
        }
    }

    private func steps(list: SessionListViewModel) -> CodeChatSteps {
        CodeChatSteps(
            focusHere: { id in
                SessionListViewModel.focusSession(id: id, apiService: apiService, appState: appState)
            },
            attach: { root in await attach(root) },
            showPeek: { id, name in
                appState.selectedSessionId = id
                appState.dismissModal()
                appState.showChat()
                if let peeked = try? await apiService.peekSession(id: id) {
                    apiService.cacheSessionMessages(sessionId: id, messages: peeked.messages)
                    if apiService.beginOptimisticSwitch(to: id) { apiService.paintOptimisticSwitch(to: id) }
                }
                appState.startingWorkspaceName = name
            },
            launch: { root in await attach(root) },
            awaitConnected: { root in await awaitConnected(root: root) },
            switchSession: { id in
                appState.selectedSessionId = id
                return (try? await apiService.switchSession(id: id)) ?? false
            },
            finishStarting: { appState.startingWorkspaceName = nil }
        )
    }

    /// A new chat in the open workspace (⌘N), or in `root`'s: attached or started first.
    func newChat(inRoot root: String?, list: SessionListViewModel) {
        guard let root, SessionListCatalog.standardizedRoot(root) != activeRoot.map(SessionListCatalog.standardizedRoot) else {
            return list.createSession(apiService: apiService, appState: appState)
        }
        appState.navigationGuard.run {
            Task {
                if await !startChat(inRoot: root, list: list) {
                    appState.showToast(String(localized: "Could not start this project"), isError: true)
                }
            }
        }
    }

    /// A chat in `root`, its workspace attached or started first, `firstMessage` sent into it. False when the
    /// workspace did not start or the chat was not created (the caller says so).
    func startChat(
        inRoot root: String, list: SessionListViewModel, firstMessage: String? = nil, request: ComposerStartRequest? = nil
    ) async -> Bool {
        if SessionListCatalog.standardizedRoot(root) != activeRoot.map(SessionListCatalog.standardizedRoot) {
            guard await attach(root), await awaitConnected(root: root) else { return false }
        }
        return await list.startSession(
            apiService: apiService, appState: appState, firstMessage: firstMessage, request: request
        )
    }

    // MARK: Runtime

    /// Attaches the window to `root`'s runtime: a pooled one at once, otherwise starting it.
    @discardableResult
    func attach(_ root: String) async -> Bool {
        await ModeSwitchCoordinator.attachCodeWorkspace(
            URL(fileURLWithPath: root), appState: appState, runtimeManager: runtimeManager, recentProjects: recents
        )
    }

    /// Opens a workspace's home. A pooled runtime is attached so the home's panes act on it; a sleeping one is
    /// shown as asleep until "Start".
    func openHome(root: String, tab: ProjectHomeTab = .chats, section: ProjectHomeSection? = nil) {
        appState.navigationGuard.run {
            appState.dismissModal()
            appState.presentProjectHome(SessionListCatalog.standardizedRoot(root), kind: .code, tab: tab, section: section)
            let isActive = activeRoot.map(SessionListCatalog.standardizedRoot) == SessionListCatalog.standardizedRoot(root)
            if !isActive, runtimeManager.pooledCodeRoots.contains(SessionListCatalog.standardizedRoot(root)) {
                Task { await attach(root) }
            }
        }
    }

    /// Expanding a sleeping workspace warms its runtime only when the pool has a free slot.
    func warmIfRoom(root: String) {
        let key = SessionListCatalog.standardizedRoot(root)
        guard !runtimeManager.pooledCodeRoots.contains(key), runtimeManager.hasFreeSlot else { return }
        Task { await runtimeManager.preload(workspace: URL(fileURLWithPath: key), mode: .code) }
    }

    func sleep(root: String) {
        guard sleepVerdict(ofRoot: root) == .allowed else { return }
        let workspace = URL(fileURLWithPath: root)
        Task {
            if let endpoint = runtimeManager.codeEndpoint(for: workspace) {
                let busy = await RuntimeBusyProbe.fetch(port: endpoint.port, token: endpoint.token)
                // The answer takes a moment: the terminal and the chats are judged again with it.
                if let reason = sleepVerdict(ofRoot: root).confirmed(runtimeBusy: busy).disabledReason {
                    return appState.showToast(reason, isError: false)
                }
            }
            runtimeManager.sleepRuntime(workspace: workspace)
            model.refreshBusy(runtimeManager: runtimeManager)
        }
    }

    /// Waits for the window's connection to belong to `root`'s runtime, up to the switch gate's own limit.
    func awaitConnected(root: String) async -> Bool {
        let key = SessionListCatalog.standardizedRoot(root)
        let deadline = ContinuousClock.now + MokunAPIService.switchSettleTimeout
        while ContinuousClock.now < deadline {
            if apiService.isConnected, apiService.scope.map({ SessionListCatalog.standardizedRoot($0.workspaceRoot) }) == key { return true }
            try? await Task.sleep(for: .milliseconds(50))
        }
        return false
    }

    // MARK: Folder

    func reveal(root: String) {
        NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: root)])
    }

    func copyPath(root: String) {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(root, forType: .string)
    }

    func forget(root: String) {
        recents.forget(path: root)
        if appState.visibleProjectHomeId(designTab: false) == SessionListCatalog.standardizedRoot(root) { appState.showChat() }
    }

    func togglePinned(root: String) {
        recents.setPinned(root, !recents.pinned.contains(SessionListCatalog.standardizedRoot(root)))
    }

    /// Open Folder… (⌘O): choose a folder and open it as the code workspace.
    func openFolder() {
        ModeSwitchCoordinator.chooseAndLaunchCodeWorkspace(appState: appState, runtimeManager: runtimeManager, recentProjects: recents)
    }
}
