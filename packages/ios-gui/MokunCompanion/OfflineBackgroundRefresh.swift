import BackgroundTasks
import Network
import os

/// iOS app refresh that keeps the offline copy current while the app is closed, so a chat held only on
/// the Mac reads later without it. A run reaches the Mac as a foreground connect does and runs the same
/// queued sends and prefetch (`afterConnect`); iOS picks the time and skips it with Background App
/// Refresh off.
enum OfflineBackgroundRefresh {
    /// Listed under `BGTaskSchedulerPermittedIdentifiers` in Info.plist.
    static let identifier = "app.mokun.companion.offline-refresh"

    /// Earliest next run after the app leaves the screen or a run ends; iOS stretches it to its own pace.
    /// @provenance design
    static let interval: TimeInterval = 30 * 60

    static func schedule() {
        let request = BGAppRefreshTaskRequest(identifier: identifier)
        request.earliestBeginDate = Date(timeIntervalSinceNow: interval)
        try? BGTaskScheduler.shared.submit(request)
    }

    /// One refresh: nothing on a metered or Low Data network, otherwise connect, then wait for the
    /// prefetch the connect starts. Cancelled by iOS when its window closes.
    @MainActor
    static func run(api: CompanionAPI, hostStore: HostStore) async {
        schedule()
        guard let host = hostStore.selectedHost, !host.needsPairing else { return }
        let path = await NetworkPathProbe.current()
        guard OfflinePrefetchPolicy.allows(
            isConstrained: path.isConstrained, isExpensive: path.isExpensive, inWindow: true,
            isConnected: path.isSatisfied) else { return }
        api.inRefreshWindow = true
        defer { api.inRefreshWindow = false }
        await withTaskCancellationHandler {
            if api.status == .connected {
                api.afterConnect()
            } else {
                await api.ensureConnected(host: host, token: hostStore.token(for: host))
            }
            await api.prefetchTask?.value
        } onCancel: {
            Task { @MainActor in api.prefetchTask?.cancel() }
        }
    }
}

/// The network as it is right now, read once.
enum NetworkPathProbe {
    struct Facts: Sendable {
        let isSatisfied: Bool
        let isConstrained: Bool
        let isExpensive: Bool
    }

    static func current() async -> Facts {
        await withCheckedContinuation { continuation in
            let monitor = NWPathMonitor()
            let answered = OSAllocatedUnfairLock(initialState: false)
            monitor.pathUpdateHandler = { path in
                let first = answered.withLock { done in
                    defer { done = true }
                    return !done
                }
                guard first else { return }
                monitor.cancel()
                continuation.resume(returning: Facts(
                    isSatisfied: path.status == .satisfied, isConstrained: path.isConstrained,
                    isExpensive: path.isExpensive))
            }
            monitor.start(queue: DispatchQueue(label: "dev.mokun.companion.path-probe"))
        }
    }
}
