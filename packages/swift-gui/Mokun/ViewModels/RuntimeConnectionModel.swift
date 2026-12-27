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
        runtime.closeClientSockets = { api.closeSockets(port: $0) }
        track()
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
