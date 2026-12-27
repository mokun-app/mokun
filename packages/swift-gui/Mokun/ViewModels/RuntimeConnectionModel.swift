import Foundation
import Observation

/// Points the API client at whatever runtime the manager reports, for as long as the app lives. A window's
/// view cannot own this: with the last window closed and agents keeping the app in the menu bar, a chat
/// runtime that crashed and came back on a new port would otherwise never be reconnected.
@MainActor
final class RuntimeConnectionModel {
    /// Connects the client to a running runtime; set by `follow`, replaced in tests.
    var connect: (Int, String) async -> Void = { _, _ in }
    /// The runtime is gone: stop reconnecting to a dead port.
    var disconnect: () -> Void = {}
    /// Starts the successor of the window's ending runtime; its port and token, nil when none came up.
    var successor: (Int) async -> (port: Int, token: String)? = { _ in nil }
    private var replacing: (port: Int, task: Task<Bool, Never>)?

    private weak var runtime: RuntimeManager?
    private var lastPort: Int?
    private var started = false

    func follow(runtime: RuntimeManager, api: MokunAPIService, chatProjects: ChatProjectStore) {
        guard !started else { return }
        started = true
        self.runtime = runtime
        lastPort = runtime.port
        var syncedKey: String?
        connect = { port, token in
            api.warmsAllProjectSessions = true
            api.configure(port: port, token: token)
            chatProjects.runtimeAPI = api
            await chatProjects.refresh()
            let key = "\(port)|\(token)"
            guard syncedKey != key else { return }
            // Latched only once the runtime took the settings: a failed push retries on the next connect.
            if await api.restoreSettingsToNode() { syncedKey = key }
        }
        disconnect = { api.disconnect() }
        successor = { [weak runtime] port in await runtime?.replaceEndingRuntime(port: port) }
        api.replaceEndingRuntime = { [weak self] port in await self?.replace(endingPort: port) ?? false }
        runtime.closeClientSockets = { api.closeSockets(port: $0) }
        track()
    }

    /// The runtime on `port` answered that it is shutting down: take the reconnect path to its successor.
    /// Requests refused at the same moment share one replacement.
    func replace(endingPort port: Int) async -> Bool {
        if let replacing, replacing.port == port { return await replacing.task.value }
        // Already connected elsewhere: the request only has to go there.
        if let lastPort, lastPort != port { return true }
        disconnect()
        let task = Task { @MainActor in
            guard let next = await successor(port) else { return false }
            lastPort = next.port
            await connect(next.port, next.token)
            return true
        }
        replacing = (port, task)
        let replaced = await task.value
        replacing = nil
        return replaced
    }

    private func track() {
        withObservationTracking {
            _ = runtime?.port
        } onChange: { [weak self] in
            Task { @MainActor in
                guard let self else { return }
                self.portChanged(to: self.runtime?.port, token: self.runtime?.authToken ?? "")
                self.track()
            }
        }
    }

    func portChanged(to port: Int?, token: String) {
        guard port != lastPort else { return }
        lastPort = port
        guard let port else { return disconnect() }
        Task { @MainActor in await connect(port, token) }
    }
}
