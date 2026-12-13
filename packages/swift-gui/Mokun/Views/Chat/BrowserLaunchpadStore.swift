import Foundation
import Observation

/// The pane's start page: what the runtime says this chat serves, what the project can start and
/// where it has been. One OS probe per ask, so it is asked when the pane appears and after a
/// start, never per state push.
@MainActor
@Observable
final class BrowserLaunchpadStore {
    /// Waits between the re-asks after a start, until its port shows; the last one ends the wait.
    nonisolated static let startBackoff: [Duration] = [
        .milliseconds(600), .milliseconds(1_200), .milliseconds(2_400), .seconds(4), .seconds(6)
    ]

    private(set) var launchpad = BrowserLaunchpad.empty
    /// The chat `launchpad` was asked for.
    private(set) var loadedSessionId: String?
    /// Scripts whose start is in flight or waiting for its port.
    private(set) var starting: Set<String> = []
    private(set) var error: String?

    @ObservationIgnored weak var client: BrowserLaunchpadClient?
    @ObservationIgnored var backoff: [Duration] = BrowserLaunchpadStore.startBackoff
    @ObservationIgnored private var refreshTask: Task<Void, Never>?
    @ObservationIgnored private var startTasks: [String: Task<Void, Never>] = [:]
    @ObservationIgnored private var generation = 0

    func launchpad(for sessionId: String?) -> BrowserLaunchpad {
        loadedSessionId == sessionId ? launchpad : .empty
    }

    /// The label of the server the page belongs to, from the last answer (no probing).
    func badge(forPage url: String?, sessionId: String?) -> String? {
        BrowserServerBadge.label(forPage: url, servers: launchpad(for: sessionId).servers)
    }

    func refresh(sessionId: String?) {
        guard sessionId != nil else { return }
        refreshTask?.cancel()
        refreshTask = Task { [weak self] in await self?.load(sessionId: sessionId) }
    }

    /// Starts a project script and re-asks until its port shows (bounded); a refusal stays inline.
    func start(script name: String, sessionId: String?) {
        guard let sessionId, !starting.contains(name) else { return }
        error = nil
        starting.insert(name)
        let mine = generation
        startTasks[name] = Task { [weak self] in
            guard let self else { return }
            await self.runStart(name: name, sessionId: sessionId, generation: mine)
        }
    }

    /// A chat switch drops the answer and every wait that belonged to the old chat.
    func reset() {
        generation += 1
        refreshTask?.cancel()
        startTasks.values.forEach { $0.cancel() }
        startTasks = [:]
        starting = []
        launchpad = .empty
        loadedSessionId = nil
        error = nil
    }

    private func load(sessionId: String?) async {
        let mine = generation
        guard let answer = await client?.browserPaneLaunchpad(sessionId: sessionId),
              !Task.isCancelled, mine == generation else { return }
        launchpad = answer
        loadedSessionId = sessionId
    }

    private func runStart(name: String, sessionId: String, generation mine: Int) async {
        defer { if mine == generation { starting.remove(name); startTasks[name] = nil } }
        guard let client else { return }
        let started = await client.browserPaneStartScript(name: name, sessionId: sessionId)
        guard mine == generation else { return }
        guard started.success else {
            error = started.error ?? String(localized: "The script could not be started.")
            return
        }
        for wait in backoff {
            try? await Task.sleep(for: wait)
            guard !Task.isCancelled, mine == generation else { return }
            await load(sessionId: sessionId)
            guard mine == generation else { return }
            if Self.portShows(for: name, in: launchpad) { return }
        }
    }

    nonisolated static func portShows(for name: String, in launchpad: BrowserLaunchpad) -> Bool {
        launchpad.servers.contains { $0.scriptName == name }
            || launchpad.scripts.contains { $0.name == name && $0.port != nil && $0.isRunning }
    }
}

/// Which launchpad server a page address belongs to, for the badge in the address field.
enum BrowserServerBadge {
    /// "<scriptName>" or ":port" of the server whose origin the page is on.
    static func label(forPage url: String?, servers: [BrowserLaunchpad.Server]) -> String? {
        guard let page = origin(of: url) else { return nil }
        guard let server = servers.first(where: { origin(of: $0.url) == page }) else { return nil }
        let name = server.scriptName.flatMap { $0.isEmpty ? nil : $0 }
        return name.map { "\($0) :\(server.port)" } ?? ":\(server.port)"
    }

    /// The part of the address the field shows next to the badge: path and query.
    static func displayPath(of url: String) -> String {
        guard let components = URLComponents(string: url) else { return url }
        let path = components.percentEncodedPath.isEmpty ? "/" : components.percentEncodedPath
        return components.percentEncodedQuery.map { "\(path)?\($0)" } ?? path
    }

    struct Origin: Equatable {
        let host: String
        let port: Int
    }

    /// Origin and path of an http(s) address, for telling whether two addresses are one page.
    static func page(of url: String?) -> [String]? {
        guard let origin = origin(of: url), let components = URLComponents(string: url ?? "") else { return nil }
        let path = components.path.isEmpty ? "/" : components.path
        return [origin.host, String(origin.port), path.count > 1 && path.hasSuffix("/") ? String(path.dropLast()) : path]
    }

    static func sameOrigin(_ a: String?, _ b: String?) -> Bool {
        guard let a = origin(of: a), let b = origin(of: b) else { return false }
        return a == b
    }

    /// Loopback names are one host; a missing port is the scheme's default.
    static func origin(of url: String?) -> Origin? {
        guard let url, let components = URLComponents(string: url), let scheme = components.scheme?.lowercased(),
              scheme == "http" || scheme == "https", var host = components.host?.lowercased() else { return nil }
        if host == "localhost" || host == "127.0.0.1" || host == "::1" || host == "[::1]" || host == "0.0.0.0" { host = "localhost" }
        return Origin(host: host, port: components.port ?? (scheme == "https" ? 443 : 80))
    }
}
