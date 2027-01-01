import Foundation
import Observation

/// What the open project wants to start and the user has not decided on: its connectors
/// (`getPendingMcpProjectServers`) and its hooks (`getProjectExtras`).
@MainActor
@Observable
final class ProjectTrustViewModel {
    enum Decision { case start, block }

    private(set) var waiting = ProjectTrustChoice()
    private(set) var found = ProjectExtras.Found()
    var pendingServers: [PendingMcpServerInfo] { waiting.servers }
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
                show(ProjectTrustChoice(), workspaceRoot: nil)
                return
            }
            do {
                async let servers = apiService.getPendingMcpProjectServers(workspaceRoot: workspaceRoot)
                async let extras = apiService.getProjectExtras()
                let (pending, brought) = try await (servers, extras)
                guard isCurrent() else { return }
                show(ProjectTrustChoice(servers: pending, hooks: brought.hooks), found: brought.found, workspaceRoot: workspaceRoot)
            } catch {
                NSLog("[ProjectTrust] refresh failed: %@", String(describing: error))
            }
        }
    }

    /// Takes the runtime's list and asks about it once per workspace.
    func show(_ waiting: ProjectTrustChoice, found: ProjectExtras.Found = .init(), workspaceRoot: String?) {
        self.waiting = waiting
        self.found = found
        if waiting.isEmpty {
            isPresented = false
        } else if askedWorkspace != workspaceRoot {
            review()
        }
    }

    func review() {
        mutationError = nil
        isPresented = !waiting.isEmpty
    }

    func dismiss(workspaceRoot: String?) {
        isPresented = false
        askedWorkspace = workspaceRoot
    }

    func noteWorkspaceChanged(_ workspaceRoot: String?) {
        askedWorkspace = nil
        if workspaceRoot?.isEmpty != false { show(ProjectTrustChoice(), workspaceRoot: nil) }
    }

    /// Starting closes the question; blocking leaves the ticked ones on screen to be started.
    func decide(
        _ decision: Decision,
        for choice: ProjectTrustChoice,
        apiService: MokunAPIService,
        workspaceRoot: String?
    ) {
        isMutating = true
        mutationError = nil
        mutations.enqueue { [weak self] in
            defer { self?.isMutating = false }
            do {
                for server in choice.servers {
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
                    self?.waiting.servers.removeAll { $0.id == server.id }
                }
                for source in choice.hooks {
                    try await Self.decide(decision, for: source, apiService: apiService)
                    let decided = Set(source.hooks.map(\.id))
                    self?.waiting.hooks = self?.waiting.filter(
                        server: { _ in false }, hook: { !decided.contains($0.id) }
                    ).hooks ?? []
                }
                if decision == .start || self?.waiting.isEmpty == true {
                    self?.dismiss(workspaceRoot: workspaceRoot)
                }
            } catch {
                guard !Task.isCancelled else { return }
                self?.mutationError = String(localized: "Could not save your decision — \(error.localizedDescription)")
            }
            apiService.invalidateMcpServersCache()
            self?.refresh(apiService: apiService, workspaceRoot: workspaceRoot)
        }
    }

    /// Allowing switches the source's other hooks off; a blocked hook is switched off and not asked about again.
    private static func decide(
        _ decision: Decision, for source: ProjectHookSource, apiService: MokunAPIService
    ) async throws {
        switch decision {
        case .start:
            guard let hash = source.hash else { return }
            _ = try await apiService.trustHookSource(source.id, hash: hash, hookIds: source.hooks.map(\.id))
        case .block:
            for hook in source.hooks { _ = try await apiService.switchProjectHook(hook.id, on: false) }
        }
    }
}
