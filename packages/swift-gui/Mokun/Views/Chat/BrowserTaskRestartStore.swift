import Foundation
import Observation

/// The restart of a crashed dev server: asks the runtime to restart the task, waits (bounded)
/// until the server lists on its address again, then reloads the page. A refusal stays inline.
@MainActor
@Observable
final class BrowserTaskRestartStore {
    private(set) var restarting: Set<String> = []
    private(set) var error: String?

    @ObservationIgnored weak var client: BrowserChatLinkClient?
    @ObservationIgnored weak var launchpadClient: BrowserLaunchpadClient?
    @ObservationIgnored var backoff: [Duration] = BrowserLaunchpadStore.startBackoff
    @ObservationIgnored private var tasks: [String: Task<Void, Never>] = [:]
    @ObservationIgnored private var generation = 0

    func restart(taskId: String, pageURL: String, sessionId: String?, reload: @escaping @MainActor () -> Void) {
        guard !restarting.contains(taskId) else { return }
        error = nil
        restarting.insert(taskId)
        let mine = generation
        tasks[taskId] = Task { [weak self] in
            await self?.run(taskId: taskId, pageURL: pageURL, sessionId: sessionId, generation: mine, reload: reload)
        }
    }

    /// A chat switch drops every wait of the old chat.
    func reset() {
        generation += 1
        tasks.values.forEach { $0.cancel() }
        tasks = [:]
        restarting = []
        error = nil
    }

    private func run(
        taskId: String, pageURL: String, sessionId: String?, generation mine: Int,
        reload: @MainActor () -> Void
    ) async {
        defer { if mine == generation { restarting.remove(taskId); tasks[taskId] = nil } }
        guard let client else { return }
        let answer = await client.browserPaneRestartTask(taskId: taskId, sessionId: sessionId)
        guard mine == generation else { return }
        guard answer.success else {
            error = answer.error ?? String(localized: "The server could not be restarted.")
            return
        }
        for wait in backoff {
            try? await Task.sleep(for: wait)
            guard !Task.isCancelled, mine == generation else { return }
            let launchpad = await launchpadClient?.browserPaneLaunchpad(sessionId: sessionId)
            guard mine == generation else { return }
            if launchpad?.servers.contains(where: { BrowserServerBadge.sameOrigin($0.url, pageURL) }) == true { break }
        }
        reload()
    }
}
