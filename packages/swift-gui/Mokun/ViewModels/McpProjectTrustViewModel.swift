import Foundation
import Observation

/// Workspace-scoped MCP project trust prompts (`getPendingMcpProjectServers` IPC).
@MainActor
@Observable
final class McpProjectTrustViewModel {
    var pendingServers: [PendingMcpServerInfo] = []
    var presentedServer: PendingMcpServerInfo?
    var isLoading = false
    var isMutating = false
    var mutationError: String?

    @ObservationIgnored private let refreshSlot = LatestTaskSlot()
    @ObservationIgnored private let mutations = SerialTaskQueue()
    private var runningMutations = 0
    private var skippedAutoPresentWorkspace: String?
    /// Servers answered "Not now" since the last review began: the next one is asked instead.
    private var deferredNames: Set<String> = []
    /// The user opened the questions themself, so a server that can only be blocked is shown too.
    private var isReviewing = false

    func cancelPendingWork() {
        refreshSlot.cancel()
        mutations.cancelAll()
        runningMutations = 0
        isMutating = false
        isLoading = false
    }

    func refresh(
        apiService: MokunAPIService,
        workspaceRoot: String?,
        autoPresent: Bool = true
    ) {
        refreshSlot.start({ [weak self] isCurrent in
            await self?.performRefresh(
                apiService: apiService,
                workspaceRoot: workspaceRoot,
                autoPresent: autoPresent,
                isCurrent: isCurrent
            )
        }, finally: { [weak self] in self?.isLoading = false })
    }

    private func performRefresh(
        apiService: MokunAPIService,
        workspaceRoot: String?,
        autoPresent: Bool,
        isCurrent: @MainActor () -> Bool
    ) async {
        guard apiService.isConnected,
              let workspaceRoot,
              !workspaceRoot.isEmpty else {
            pendingServers = []
            presentedServer = nil
            return
        }

        isLoading = pendingServers.isEmpty

        do {
            let loaded = try await apiService.getPendingMcpProjectServers(workspaceRoot: workspaceRoot)
            guard isCurrent() else { return }
            pendingServers = loaded

            if loaded.isEmpty {
                presentedServer = nil
                return
            }

            if let presented = presentedServer,
               !loaded.contains(where: { $0.id == presented.id }) {
                presentedServer = nil
            }

            if autoPresent,
               presentedServer == nil,
               skippedAutoPresentWorkspace != workspaceRoot {
                presentNext()
            }
        } catch {
            NSLog("[McpProjectTrust] refresh failed: %@", String(describing: error))
        }
    }

    func present(_ server: PendingMcpServerInfo) {
        presentedServer = server
        mutationError = nil
    }

    /// Asks about every pending server, one after the other.
    func review() {
        deferredNames = []
        skippedAutoPresentWorkspace = nil
        isReviewing = true
        presentNext()
    }

    /// "Not now" leaves this server for later and asks about the next one.
    func deferPresented(workspaceRoot: String?) {
        if let presentedServer { deferredNames.insert(presentedServer.name) }
        presentNext()
        if presentedServer == nil { dismissPresented(workspaceRoot: workspaceRoot) }
    }

    private func presentNext() {
        presentedServer = pendingServers.first { server in
            !deferredNames.contains(server.name) && (isReviewing || !server.reservedName)
        }
        mutationError = nil
    }

    func dismissPresented(workspaceRoot: String?) {
        presentedServer = nil
        isReviewing = false
        if let workspaceRoot, !workspaceRoot.isEmpty {
            skippedAutoPresentWorkspace = workspaceRoot
        }
    }

    func noteWorkspaceChanged(_ workspaceRoot: String?) {
        skippedAutoPresentWorkspace = nil
        deferredNames = []
        isReviewing = false
        if workspaceRoot?.isEmpty != false {
            pendingServers = []
            presentedServer = nil
        }
    }

    func trust(
        server: PendingMcpServerInfo,
        apiService: MokunAPIService,
        appState: MokunAppState,
        workspaceRoot: String?
    ) {
        runMutation(
            server: server,
            apiService: apiService,
            appState: appState,
            workspaceRoot: workspaceRoot
        ) {
            _ = try await apiService.trustMcpProjectServer(
                name: server.name,
                launchDigest: server.launchDigest,
                workspaceRoot: workspaceRoot
            )
            apiService.invalidateMcpServersCache()
            appState.showToast(String(localized: "Trusted custom connector “\(server.name)”"), isError: false)
        }
    }

    func block(
        server: PendingMcpServerInfo,
        apiService: MokunAPIService,
        appState: MokunAppState,
        workspaceRoot: String?
    ) {
        runMutation(
            server: server,
            apiService: apiService,
            appState: appState,
            workspaceRoot: workspaceRoot
        ) {
            _ = try await apiService.blockMcpProjectServer(name: server.name, workspaceRoot: workspaceRoot)
            apiService.invalidateMcpServersCache()
            appState.showToast(String(localized: "Blocked custom connector “\(server.name)” for this project"), isError: false)
        }
    }

    private func runMutation(
        server: PendingMcpServerInfo,
        apiService: MokunAPIService,
        appState: MokunAppState,
        workspaceRoot: String?,
        action: @escaping () async throws -> Void
    ) {
        runningMutations += 1
        isMutating = true
        mutationError = nil
        mutations.enqueue { [weak self] in
            guard let self else { return }
            defer {
                runningMutations -= 1
                isMutating = runningMutations > 0
            }
            do {
                try await action()
                presentedServer = nil
                refresh(apiService: apiService, workspaceRoot: workspaceRoot, autoPresent: true)
            } catch {
                guard !Task.isCancelled else { return }
                mutationError = error.localizedDescription
                appState.showToast(
                    String(localized: "Could not update connector trust — \(error.localizedDescription)"),
                    isError: true
                )
            }
        }
    }
}
