import Foundation
import Observation

/// Where the runtime of a code chat is, relative to the one the window is attached to. A code runtime serves
/// exactly one workspace, so a chat of another workspace is never opened on the current runtime.
enum CodeChatRoute: Equatable {
    /// The chat belongs to the attached workspace: the runtime focuses it.
    case focusHere
    /// Its workspace has a pooled runtime: attach to it (instant), then focus the chat there.
    case attach
    /// Its workspace is asleep: show the transcript read-only, start the runtime, then focus the chat there.
    case peekThenStart

    static func plan(sessionRoot: String?, activeRoot: String?, pooledRoots: Set<String>) -> CodeChatRoute {
        guard let sessionRoot = sessionRoot?.nilIfEmpty else { return .focusHere }
        let root = SessionListCatalog.standardizedRoot(sessionRoot)
        if root == activeRoot.map(SessionListCatalog.standardizedRoot) { return .focusHere }
        return pooledRoots.contains(root) ? .attach : .peekThenStart
    }
}

/// Whether "Put to sleep" is offered for a workspace; running work or a running terminal is never the price of a slot.
enum CodeSleepVerdict: Equatable {
    case allowed
    case working
    case terminalRunning
    case alreadyAsleep

    var disabledReason: String? {
        switch self {
        case .allowed: return nil
        case .working: return String(localized: "Mokun is still working here. Put it to sleep when it is done.")
        case .terminalRunning:
            return String(localized: "A terminal is still running here. Close its tab to put the project to sleep.")
        case .alreadyAsleep: return String(localized: "Already asleep")
        }
    }

    /// `activeIsWorking` comes from the attached runtime's `sessionActivity`; `busyRoots` from the probe of the
    /// other pooled runtimes; `terminalRoots` from the terminal tabs the user works in.
    static func make(
        root: String,
        activeRoot: String?,
        pooledRoots: Set<String>,
        activeIsWorking: Bool,
        busyRoots: Set<String>,
        terminalRoots: Set<String> = []
    ) -> CodeSleepVerdict {
        let root = SessionListCatalog.standardizedRoot(root)
        guard pooledRoots.contains(root) else { return .alreadyAsleep }
        let isActive = root == activeRoot.map(SessionListCatalog.standardizedRoot)
        if isActive ? activeIsWorking : busyRoots.contains(root) { return .working }
        return terminalRoots.map(SessionListCatalog.standardizedRoot).contains(root) ? .terminalRunning : .allowed
    }

    /// The verdict at the click: the runtime's `/api/activity` `busy` also covers work no chat row shows (script
    /// runs, shell tasks, index passes). No answer counts as busy, as for eviction.
    func confirmed(runtimeBusy: Bool?) -> CodeSleepVerdict {
        self == .allowed && runtimeBusy != false ? .working : self
    }
}

/// The steps opening a code chat takes, so the order is one piece of code and a test can record it.
struct CodeChatSteps {
    var focusHere: @MainActor (String) -> Void
    /// Attaches the window to the pooled runtime of the workspace.
    var attach: @MainActor (String) async -> Void
    /// Paints the chat's transcript read-only (read through the current runtime) and says which workspace starts.
    var showPeek: @MainActor (_ sessionId: String, _ startingName: String) async -> Void
    /// Starts the workspace's runtime and attaches to it.
    var launch: @MainActor (String) async -> Void
    /// Waits until the window is connected to the runtime of the workspace.
    var awaitConnected: @MainActor (String) async -> Bool
    var switchSession: @MainActor (String) async -> Bool
    var finishStarting: @MainActor () -> Void
}

@MainActor
enum CodeChatOpener {
    /// Opens `session`, whichever workspace it belongs to. Returns false when the chat could not be focused
    /// on its own workspace's runtime.
    @discardableResult
    static func open(
        sessionId: String,
        sessionRoot: String?,
        workspaceName: String,
        activeRoot: String?,
        pooledRoots: Set<String>,
        steps: CodeChatSteps
    ) async -> Bool {
        switch CodeChatRoute.plan(sessionRoot: sessionRoot, activeRoot: activeRoot, pooledRoots: pooledRoots) {
        case .focusHere:
            steps.focusHere(sessionId)
            return true
        case .attach:
            guard let root = sessionRoot else { return false }
            await steps.attach(root)
            guard await steps.awaitConnected(root) else { return false }
            return await steps.switchSession(sessionId)
        case .peekThenStart:
            guard let root = sessionRoot else { return false }
            await steps.showPeek(sessionId, workspaceName)
            await steps.launch(root)
            defer { steps.finishStarting() }
            guard await steps.awaitConnected(root) else { return false }
            return await steps.switchSession(sessionId)
        }
    }
}

/// What the Code sidebar knows of the workspaces besides its own list: which other pooled runtimes are working
/// (asked of each runtime with the busy probe the pool uses for eviction) and what a workspace's runtime is.
@MainActor
@Observable
final class CodeWorkspaceModel {
    /// Pooled runtimes other than the attached one that have a chat generating or waiting on the person.
    private(set) var busyRoots: Set<String> = []
    /// Those runtimes' own `sessionActivity` rows, from the same probe: the status of a chat the attached runtime
    /// does not host.
    private(set) var peerActivity: [String: SessionActivity] = [:]
    @ObservationIgnored private var probeTask: Task<Void, Never>?

    func cancelPendingWork() {
        probeTask?.cancel()
        probeTask = nil
    }

    /// Asks every pooled runtime but the attached one whether a chat is mid-run. Called when the tree appears
    /// and when the list of chats changes, not on a timer.
    func refreshBusy(runtimeManager: RuntimeManager) {
        let activeRoot = runtimeManager.currentWorkspace.map { SessionListCatalog.standardizedRoot($0.path) }
        let others = runtimeManager.pooledCodeRoots.filter { $0 != activeRoot }
        let endpoints: [(root: String, port: Int, token: String)] = others.compactMap { root in
            runtimeManager.codeEndpoint(for: URL(fileURLWithPath: root)).map { (root, $0.port, $0.token) }
        }
        probeTask?.cancel()
        probeTask = Task { [weak self] in
            var busy: Set<String> = []
            var activity: [String: SessionActivity] = [:]
            for endpoint in endpoints {
                let state = await RuntimeBusyProbe.fetchState(port: endpoint.port, token: endpoint.token)
                if state.flatMap({ RuntimeBusyProbe.isBusy(stateJSON: $0) }) != false { busy.insert(endpoint.root) }
                if let rows = state.flatMap({ RuntimeBusyProbe.activity(stateJSON: $0) }) { activity.merge(rows) { _, new in new } }
            }
            guard !Task.isCancelled else { return }
            self?.busyRoots = busy
            self?.peerActivity = activity
        }
    }

    /// The runtime state of a workspace row.
    func state(
        root: String,
        activeRoot: String?,
        pooledRoots: Set<String>,
        activeIsWorking: Bool
    ) -> CodeWorkspaceState {
        let key = SessionListCatalog.standardizedRoot(root)
        let isActive = key == activeRoot.map(SessionListCatalog.standardizedRoot)
        return CodeWorkspaceState.make(
            pooled: isActive || pooledRoots.contains(key),
            working: isActive ? activeIsWorking : busyRoots.contains(key)
        )
    }
}
