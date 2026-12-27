// RuntimeRelease.swift
// Letting go of a runtime. One this app started is asked to release itself first: a runtime with
// other clients connected stays up and is not signalled. An attached one only loses this app's sockets.

import Foundation
import Darwin

/// A socket of this app to a runtime, as far as letting go needs it.
protocol RuntimeClientSocket: Sendable {
    var isClosed: Bool { get }
}

extension URLSessionWebSocketTask: RuntimeClientSocket {
    var isClosed: Bool { state == .completed }
}

enum RuntimeRelease {
    /// A healthy runtime answers over loopback at once; past this it is treated as gone.
    /// @provenance design
    static let answerTimeout: TimeInterval = 1.5
    /// How long a socket may take to close before the release is sent anyway.
    /// @provenance design
    static let socketCloseTimeout: TimeInterval = 0.5
    /// @provenance design
    static let socketPoll: useconds_t = 10_000

    /// `releaseRuntime`: true only when the runtime says it stays up for other clients.
    static func keeps(port: Int, token: String) async -> Bool {
        guard let base = URL(string: "http://127.0.0.1:\(port)") else { return false }
        let answer = await RuntimeActionCall.run(
            "releaseRuntime", params: [:], baseURL: base, token: token, timeout: answerTimeout
        )
        return (answer as? [String: Any])?["kept"] as? Bool == true
    }

    static func waitClosed(_ sockets: [any RuntimeClientSocket]) async {
        let deadline = Date().addingTimeInterval(socketCloseTimeout)
        while sockets.contains(where: { !$0.isClosed }), Date() < deadline {
            try? await Task.sleep(for: .microseconds(Int(socketPoll)))
        }
    }

    /// For `applicationWillTerminate`, which may not suspend. The socket's own queue closes it.
    static func waitClosedBlocking(_ sockets: [any RuntimeClientSocket]) {
        let deadline = Date().addingTimeInterval(socketCloseTimeout)
        while sockets.contains(where: { !$0.isClosed }), Date() < deadline {
            usleep(socketPoll)
        }
    }

    /// Asks every runtime at once and blocks until all answered or the timeout passed; the
    /// indices of those that stay.
    static func keptBlocking(
        _ targets: [(port: Int, token: String)],
        keeps: @escaping @Sendable (Int, String) async -> Bool
    ) -> Set<Int> {
        let kept = KeptIndices()
        let group = DispatchGroup()
        for (index, target) in targets.enumerated() {
            group.enter()
            Task.detached(priority: .userInitiated) {
                if await keeps(target.port, target.token) { kept.insert(index) }
                group.leave()
            }
        }
        _ = group.wait(timeout: .now() + answerTimeout + socketCloseTimeout)
        return kept.all
    }
}

private final class KeptIndices: @unchecked Sendable {
    private let lock = NSLock()
    private var values: Set<Int> = []

    func insert(_ value: Int) {
        lock.lock()
        defer { lock.unlock() }
        values.insert(value)
    }

    var all: Set<Int> {
        lock.lock()
        defer { lock.unlock() }
        return values
    }
}

extension RuntimeManager {
    /// Lets go of a runtime that has already left the pool. Until it is settled it stays in
    /// `retiring`, so a quit in between still reaches it.
    @discardableResult
    func retire(_ pooled: PooledRuntime) -> Task<Void, Never> {
        retiring.append(pooled)
        return Task { @MainActor in
            await self.letGo(pooled)
            self.retiring.removeAll { $0 === pooled }
        }
    }

    private func letGo(_ pooled: PooledRuntime) async {
        await RuntimeRelease.waitClosed(closeClientSockets(pooled.port))
        switch pooled.host {
        case .attached(let runtime):
            runtime.stopWatching()
        case .spawned(let process):
            guard process.isRunning else { return }
            if await keepsRuntime(pooled.port, pooled.token) { return }
            Self.terminate(process, grace: Self.terminationGraceSeconds, blocking: false)
        }
    }

    /// The quit path of `letGo`: blocking, every runtime at once. Returns the processes that are
    /// still to be terminated; a runtime that stays for other clients is not among them.
    func processesToTerminateOnQuit() -> [Process] {
        // The phone's gateway holds sockets to these runtimes: it leaves first, or it would count
        // as a client that keeps them.
        if let companionProcess {
            Self.terminate(companionProcess, grace: Self.terminationGraceSeconds, blocking: true)
        }
        let handles = Array(pool.values) + retiring
        RuntimeRelease.waitClosedBlocking(handles.flatMap { closeClientSockets($0.port) })
        let spawned: [(process: Process, target: (port: Int, token: String))] = handles.compactMap { pooled in
            guard case .spawned(let process) = pooled.host, process.isRunning else {
                if case .attached(let runtime) = pooled.host { runtime.stopWatching() }
                return nil
            }
            return (process, (pooled.port, pooled.token))
        }
        let kept = RuntimeRelease.keptBlocking(spawned.map(\.target), keeps: keepsRuntime)
        return spawned.enumerated().filter { !kept.contains($0.offset) }.map { $0.element.process }
    }
}
