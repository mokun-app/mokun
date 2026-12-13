import Foundation
import Observation

/// Owns thin shell async work in `ContentView`: permission resolution, state refresh,
/// runtime relaunch retries, and the last window width for column toggles —
/// surface switches stay on `ModeSwitchCoordinator`.
@MainActor
@Observable
final class AppShellViewModel {
    /// Latest window width for ⌃⌘S / ⌘⌥I — kept outside GeometryReader so the
    /// shortcuts always toggle against fresh layout state.
    var lastWindowWidth: CGFloat = 1200

    /// Permission answers are not idempotent: each runs to the end, in order.
    @ObservationIgnored private let permissionQueue = SerialTaskQueue()
    @ObservationIgnored private let stateRefreshSlot = LatestTaskSlot()
    @ObservationIgnored private let runtimeRelaunchSlot = LatestTaskSlot()

    func cancelPendingWork() {
        permissionQueue.cancelAll()
        stateRefreshSlot.cancel()
        runtimeRelaunchSlot.cancel()
    }

    func updateWindowWidth(_ width: CGFloat) {
        lastWindowWidth = max(0, width)
    }

    func refreshState(apiService: MokunAPIService) {
        stateRefreshSlot.start { _ in
            if !apiService.isConnected { apiService.connectWebSocket() }
            _ = try? await apiService.getState()
        }
    }

    func reportUnresolvedPermission(apiService: MokunAPIService, appState: MokunAppState) {
        appState.showToast(String(localized: "That approval no longer applied — showing the current request."), isError: true)
        refreshState(apiService: apiService)
    }

    func resolvePermission(
        allowed: Bool,
        toolCallId: String,
        rememberPathPrefix: String? = nil,
        apiService: MokunAPIService,
        appState: MokunAppState,
        onUnresolved: @escaping () -> Void
    ) {
        permissionQueue.enqueue {
            do {
                let ok = try await apiService.resolvePermission(
                    allowed: allowed,
                    toolCallId: toolCallId,
                    rememberPathPrefix: rememberPathPrefix
                )
                guard !Task.isCancelled else { return }
                if !ok { onUnresolved() }
            } catch {
                guard !Task.isCancelled else { return }
                let reason = error.localizedDescription
                appState.showToast(
                    allowed
                        ? String(localized: "Could not allow permission — \(reason)")
                        : String(localized: "Could not deny permission — \(reason)"),
                    isError: true
                )
            }
        }
    }

    func resolveAllowAlways(
        prefixes: [String],
        toolCallId: String,
        apiService: MokunAPIService,
        appState: MokunAppState,
        onUnresolved: @escaping () -> Void
    ) {
        permissionQueue.enqueue {
            do {
                let saved = try await apiService.addAllowedCommands(prefixes)
                let ok = try await apiService.resolvePermission(
                    allowed: true,
                    toolCallId: toolCallId
                )
                guard !Task.isCancelled else { return }
                if !ok {
                    onUnresolved()
                } else if !saved {
                    appState.showToast(
                        String(localized: "Could not save allow-always rules — allowed this command once."),
                        isError: true
                    )
                }
            } catch {
                guard !Task.isCancelled else { return }
                _ = try? await apiService.resolvePermission(
                    allowed: false,
                    toolCallId: toolCallId
                )
                appState.showToast(
                    String(localized: "Permission update failed — \(error.localizedDescription)"),
                    isError: true
                )
            }
        }
    }

    /// The build-mismatch "Retry": the warm runtime is the mismatched one, so it is replaced, not reattached.
    func relaunchRuntime(runtimeManager: RuntimeManager) {
        runtimeRelaunchSlot.start { _ in
            if let workspace = runtimeManager.currentWorkspace {
                await runtimeManager.launch(
                    workspace: workspace,
                    mode: runtimeManager.surfaceMode,
                    respawn: true
                )
            }
        }
    }

    func noteChromeSpawningActivity(
        toolCallRecords: [ToolCallRecord]?,
        appManagementPermission: AppManagementPermissionModel
    ) {
        appManagementPermission.noteToolCalls(toolCallRecords ?? [])
    }
}
