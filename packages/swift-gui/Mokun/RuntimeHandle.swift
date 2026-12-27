// RuntimeHandle.swift
// One pooled runtime, and whether this app started it (`RuntimeHost`): only a started one has a
// process the app may signal.

import Foundation
import Darwin

/// A runtime another Mokun client started. The app never signals it; it only hears that it ended.
@MainActor
final class AttachedRuntime {
    let pid: Int32
    private var source: (any DispatchSourceProcess)?
    private var exited = false

    init(pid: Int32, onExit: @escaping @MainActor (AttachedRuntime) -> Void) {
        self.pid = pid
        let source = DispatchSource.makeProcessSource(identifier: pid, eventMask: .exit, queue: .main)
        source.setEventHandler { [weak self] in
            MainActor.assumeIsolated {
                guard let self, !self.exited else { return }
                self.exited = true
                onExit(self)
            }
        }
        source.resume()
        self.source = source
    }

    var isRunning: Bool { !exited && Darwin.kill(pid, 0) == 0 }

    func stopWatching() {
        source?.cancel()
        source = nil
    }
}

enum RuntimeHost {
    case spawned(Process)
    case attached(AttachedRuntime)
}

extension RuntimeManager {
    /// `@MainActor` because every field is read and written from the manager,
    /// which is main-actor isolated. Marking it makes that fact checkable
    /// instead of assumed — the spawn path hands instances across `Task`
    /// boundaries, which Swift 6 rejects for a non-Sendable type.
    @MainActor
    final class PooledRuntime {
        let key: String
        /// The process root (`--workspace`). A chat runtime runs in the Chat Workspace.
        let workspace: URL
        let mode: MokunSurfaceMode
        let host: RuntimeHost
        let port: Int
        let token: String
        /// Set for an attached runtime only: what its `/health` says it enforces.
        let sandboxFloor: String?
        var lastUsed: Date
        /// The project the runtime serves now: a chat runtime serves every chat
        /// project and switches between them by IPC (`openChatProject`), never
        /// by a relaunch. Code: the process root.
        var served: URL

        init(
            key: String, workspace: URL, mode: MokunSurfaceMode, host: RuntimeHost, port: Int, token: String,
            served: URL? = nil, sandboxFloor: String? = nil
        ) {
            self.key = key
            self.workspace = workspace
            self.mode = mode
            self.host = host
            self.port = port
            self.token = token
            self.sandboxFloor = sandboxFloor
            self.lastUsed = Date()
            self.served = served ?? workspace
        }

        convenience init(
            key: String, workspace: URL, mode: MokunSurfaceMode, process: Process, port: Int, token: String,
            served: URL? = nil
        ) {
            self.init(
                key: key, workspace: workspace, mode: mode, host: .spawned(process), port: port, token: token,
                served: served
            )
        }

        var isRunning: Bool {
            switch host {
            case .spawned(let process): process.isRunning
            case .attached(let runtime): runtime.isRunning
            }
        }

        var pid: Int32 {
            switch host {
            case .spawned(let process): process.processIdentifier
            case .attached(let runtime): runtime.pid
            }
        }

        var isAttached: Bool {
            if case .attached = host { return true }
            return false
        }
    }

    /// The window's runtime is one this app did not start.
    var servesAttachedRuntime: Bool {
        guard let activeKey, let pooled = pool[activeKey] else { return false }
        return pooled.isAttached
    }

    /// The shell sandbox floor of the window's runtime, when another client started it.
    var activeSandboxFloor: String? {
        activeKey.flatMap { pool[$0]?.sandboxFloor }
    }

    /// A runtime's process ended: it leaves the pool, and only the active one surfaces as a crash.
    func runtimeExited(status: Int32?, where matches: (PooledRuntime) -> Bool) {
        guard let entry = pool.first(where: { matches($0.value) }) else { return }
        pool.removeValue(forKey: entry.key)
        if activeKey == entry.key {
            activeKey = nil
            if state == .running || state == .launching || state == .relaunching {
                state = .crashed
                errorMessage = status.map { String(localized: "Runtime exited unexpectedly (code \($0)).") }
                    ?? String(localized: "Runtime exited unexpectedly.")
                port = nil
            }
        } else if entry.value.isAttached, keptWorkspaceKeys.contains(entry.key) {
            // Its agents' schedules need a runtime, and the one the app relied on is gone.
            let workspace = entry.value.workspace
            Task { await self.preload(workspace: workspace, mode: entry.value.mode) }
        }
    }
    /// How long an ending runtime gets to save its chats and exit before its successor is started anyway.
    /// @provenance design
    static let endingExitWait: Duration = .seconds(10)

    /// The window's runtime on `ending` refuses everything while it shuts down: let it finish and start (or
    /// attach to) its successor. Nil when the window has no runtime to replace or none came up.
    func replaceEndingRuntime(port ending: Int) async -> (port: Int, token: String)? {
        if let port, let authToken, port != ending { return (port, authToken) }
        guard let workspace = currentWorkspace else { return nil }
        let mode = surfaceMode
        if let key = activeKey, let pooled = pool.removeValue(forKey: key) {
            // Out of the pool first, so its exit is not reported as a crash.
            activeKey = nil
            port = nil
            state = .relaunching
            await Self.waitForExit(of: pooled, atMost: Self.endingExitWait)
            await retire(pooled).value
        } else if state != .crashed {
            return nil
        }
        await launch(workspace: workspace, mode: mode)
        guard let port, let authToken else { return nil }
        return (port, authToken)
    }

    private static func waitForExit(of pooled: PooledRuntime, atMost limit: Duration) async {
        let deadline = ContinuousClock.now + limit
        while pooled.isRunning, ContinuousClock.now < deadline {
            try? await Task.sleep(for: .milliseconds(100))
        }
    }
}
