import Foundation
import Observation

/// The connectors of the open project that wait for a decision (`getPendingMcpProjectServers` IPC).
@MainActor
@Observable
final class McpProjectTrustViewModel {
    enum Decision { case start, block }

    private(set) var pendingServers: [PendingMcpServerInfo] = []
    private(set) var isPresented = false
    private(set) var isMutating = false
    private(set) var mutationError: String?

    @ObservationIgnored private let refreshSlot = LatestTaskSlot()
    @ObservationIgnored private let mutations = SerialTaskQueue()
    /// The workspace whose question was answered or put off: it is not asked again by itself.
    private var askedWorkspace: String?

    func cancelPendingWork() {
        refreshSlot.cancel()
        mutations.cancelAll()
        isMutating = false
    }

    func refresh(apiService: MokunAPIService, workspaceRoot: String?) {
        refreshSlot.start { [weak self] isCurrent in
            guard let self else { return }
            guard apiService.isConnected, let workspaceRoot, !workspaceRoot.isEmpty else {
                show([], workspaceRoot: nil)
                return
            }
            do {
                let loaded = try await apiService.getPendingMcpProjectServers(workspaceRoot: workspaceRoot)
                guard isCurrent() else { return }
                show(loaded, workspaceRoot: workspaceRoot)
            } catch {
                NSLog("[McpProjectTrust] refresh failed: %@", String(describing: error))
            }
        }
    }

    /// Takes the runtime's list and asks about it once per workspace.
    func show(_ servers: [PendingMcpServerInfo], workspaceRoot: String?) {
        pendingServers = servers
        if servers.isEmpty {
            isPresented = false
        } else if askedWorkspace != workspaceRoot {
            review()
        }
    }

    func review() {
        mutationError = nil
        isPresented = !pendingServers.isEmpty
    }

    func dismiss(workspaceRoot: String?) {
        isPresented = false
        askedWorkspace = workspaceRoot
    }

    func noteWorkspaceChanged(_ workspaceRoot: String?) {
        askedWorkspace = nil
        if workspaceRoot?.isEmpty != false { show([], workspaceRoot: nil) }
    }

    /// Starting closes the question; blocking leaves the ticked ones on screen to be started.
    func decide(
        _ decision: Decision,
        for servers: [PendingMcpServerInfo],
        apiService: MokunAPIService,
        workspaceRoot: String?
    ) {
        isMutating = true
        mutationError = nil
        mutations.enqueue { [weak self] in
            defer { self?.isMutating = false }
            do {
                for server in servers {
                    switch decision {
                    case .start:
                        _ = try await apiService.trustMcpProjectServer(
                            name: server.name,
                            launchDigest: server.launchDigest,
                            workspaceRoot: workspaceRoot
                        )
                    case .block:
                        _ = try await apiService.blockMcpProjectServer(name: server.name, workspaceRoot: workspaceRoot)
                    }
                    self?.pendingServers.removeAll { $0.id == server.id }
                }
                if decision == .start || self?.pendingServers.isEmpty == true {
                    self?.dismiss(workspaceRoot: workspaceRoot)
                }
            } catch {
                guard !Task.isCancelled else { return }
                self?.mutationError = String(localized: "Could not update connector trust — \(error.localizedDescription)")
            }
            apiService.invalidateMcpServersCache()
            self?.refresh(apiService: apiService, workspaceRoot: workspaceRoot)
        }
    }
}
