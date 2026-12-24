import Combine
import Foundation

/// One repo's live code connection: a `CompanionAPI` on that repo's surface, plus the plan that gets it
/// connected. A runtime that is down is woken through the chat surface (`parent`) and the connection
/// retried with a pause until it answers (`CodeWakeMachine`); a refusal that arrives later, while the
/// chat is open (the Mac closed the runtime), starts the same plan again.
@MainActor
final class CodeSurfaceConnection: ObservableObject {
    let project: CodeProject
    let api: CompanionAPI
    @Published private(set) var phase: CodeSurfacePhase = .connecting

    private let parent: CompanionAPI
    private var machine = CodeWakeMachine()
    private var task: Task<Void, Never>?
    /// Bumped by every `start`; a plan that finds it changed belongs to an attempt that was replaced.
    private var generation = 0
    private var watch: AnyCancellable?
    private var host: CompanionHost?
    private var token = ""
    private var stopped = false

    init(project: CodeProject, parent: CompanionAPI) {
        self.project = project
        self.parent = parent
        api = CompanionAPI(surface: .code(projectId: project.projectId))
        api.onHostKind = { [weak parent] id, kind in parent?.onHostKind?(id, kind) }
        watch = api.$refusal.dropFirst().sink { [weak self] refusal in
            Task { @MainActor [weak self] in
                guard let self, refusal != nil, self.phase == .live else { return }
                self.start()
            }
        }
    }

    /// Connect (or reconnect) to the repo's runtime; safe to call again.
    func connect(host: CompanionHost, token: String) {
        guard !stopped else { return }
        self.host = host
        self.token = token
        guard task == nil else { return }
        if phase == .live, api.status == .connected { return }
        start()
    }

    /// The user's "Try again" on a state that gave up.
    func retry() {
        machine.reset()
        start()
    }

    /// The repo's folder is not there: drop the connection and any wake under way, keeping what was read.
    /// `connect` starts over once the folder is back.
    func suspend() {
        task?.cancel()
        task = nil
        generation += 1
        api.flushChatCache()
        api.disconnect()
        machine.reset()
        phase = .connecting
    }

    /// Final: the client's sessions and path monitor are released, so this connection is not reused.
    func stop() {
        stopped = true
        task?.cancel()
        task = nil
        api.shutdown()
    }

    /// Back in the foreground: a dropped socket reconnects through the client's own backoff.
    func reconnectIfNeeded() async {
        guard phase == .live else { return }
        await api.reconnectIfNeeded()
    }

    private func start() {
        guard let host, !stopped else { return }
        task?.cancel()
        machine.reset()
        phase = .connecting
        generation += 1
        let mine = generation
        task = Task { [weak self] in
            await self?.run(host: host)
            if let self, self.generation == mine { self.task = nil }
        }
    }

    /// Connect; while the runtime is down, wake it and poll the repo list (the Mac pushes nothing when the
    /// runtime comes up) until it reports `live`, then connect again.
    private func run(host: CompanionHost) async {
        var refusal: SurfaceRefusal?
        while !Task.isCancelled {
            let ready = refusal == nil ? true : await isLive()
            if ready {
                api.preferredOrigin = parent.preferredOrigin
                await api.connect(host: host, token: token)
                guard !Task.isCancelled else { return }
                refusal = api.refusal
            }
            guard let current = refusal else {
                // A stop that is not the proxy's refusal (a revoked token, another certificate) will not heal by retrying.
                if case .failed = api.status { phase = .unreachable } else { phase = .live }
                return
            }
            switch machine.onRefusal(current) {
            case .finish(let end):
                phase = end
                return
            case .retry(let pause):
                phase = .starting
                try? await Task.sleep(for: .seconds(pause))
            case .wake(let pause):
                phase = .starting
                if let end = machine.afterWake(await parent.wakeCodeProject(project.projectId)) {
                    phase = end
                    return
                }
                try? await Task.sleep(for: .seconds(pause))
            }
        }
    }

    private func isLive() async -> Bool {
        await parent.listCodeProjects().projects.first { $0.projectId == project.projectId }?.live == true
    }
}

/// The open code connections by repo. Only the repo on screen stays connected; moving to another repo
/// closes the previous socket.
@MainActor
final class CodeSurfaceStore: ObservableObject {
    private var connections: [String: CodeSurfaceConnection] = [:]

    func connection(for project: CodeProject, parent: CompanionAPI) -> CodeSurfaceConnection {
        if let held = connections[project.projectId] { return held }
        for other in connections.values { other.stop() }
        connections = [:]
        let made = CodeSurfaceConnection(project: project, parent: parent)
        connections[project.projectId] = made
        return made
    }

    func closeAll() {
        for held in connections.values { held.stop() }
        connections = [:]
    }
}
