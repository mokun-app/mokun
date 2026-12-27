// RuntimeStartupLine.swift
// The one line a starting runtime prints on stdout: ready, or refused because another runtime
// already serves the folder.

import Foundation

/// What a refused start says about the runtime in the way; its token stays in its lease.
struct RuntimeRefusal: Equatable, Sendable {
    let code: String
    var pid: Int32? = nil
    var port: Int? = nil
    var instanceId: String? = nil
}

enum RuntimeStartupLine: Equatable, Sendable {
    case ready(port: Int, token: String?, buildHash: String?)
    case refused(RuntimeRefusal)

    /// `{"port": N, "token": "...", "buildHash": "..."}` or `{"refused": {"code": "...", "incumbent": {...}}}`;
    /// nil for any other line.
    static func parse(_ line: String) -> RuntimeStartupLine? {
        guard let data = line.data(using: .utf8),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        else { return nil }
        if let refused = json["refused"] as? [String: Any], let code = refused["code"] as? String {
            let incumbent = refused["incumbent"] as? [String: Any]
            return .refused(RuntimeRefusal(
                code: code,
                pid: (incumbent?["pid"] as? Int).flatMap { Int32(exactly: $0) },
                port: incumbent?["port"] as? Int,
                instanceId: incumbent?["instanceId"] as? String
            ))
        }
        guard let port = json["port"] as? Int, port > 0 else { return nil }
        return .ready(port: port, token: json["token"] as? String, buildHash: json["buildHash"] as? String)
    }
}

extension RuntimeManager {
    func readStartupLine(from pipe: Pipe) async -> RuntimeStartupLine? {
        let timeout = StartupTimeoutBox()
        return await withCheckedContinuation { (continuation: CheckedContinuation<RuntimeStartupLine?, Never>) in
            let handle = pipe.fileHandleForReading
            let startup = StartupLineBuffer()

            let finish: @Sendable (RuntimeStartupLine?) -> Void = { line in
                guard startup.markFinished() else { return }
                // Stop the safety timer — otherwise every spawn leaves a task
                // sitting for the full 90s, and a few project switches stack them up.
                timeout.cancel()
                continuation.resume(returning: line)
            }

            handle.readabilityHandler = { fh in
                let chunk = fh.availableData
                guard !chunk.isEmpty else {
                    handle.readabilityHandler = nil
                    finish(nil)
                    return
                }

                // Past the ready line the handler STAYS installed and just drains.
                // Detaching it leaves the child's stdout pipe unread for the rest of
                // the process's life: anything the runtime writes there afterwards —
                // a stray console.log from an MCP reconnect, say — accumulates with no
                // reader. Nothing here is worth keeping; real logs go to stderr →
                // runtime.log.
                if startup.isFinished { return }

                if let line = startup.consume(chunk) {
                    finish(line)
                }
            }

            // Safety timeout: cold starts from a bundled .app (first launch module
            // scan + deferred init) can exceed 30s on a fresh machine.
            timeout.start {
                guard !startup.isFinished else { return }
                handle.readabilityHandler = nil
                finish(nil)
            }
        }
    }
}

/// Holds the startup safety timer so the success path can cancel it. Without
/// this every spawn left a 90-second task running to completion.
private final class StartupTimeoutBox: @unchecked Sendable {
    private let lock = NSLock()
    private var task: Task<Void, Never>?
    private var cancelled = false

    /// A `cancel()` that lands before `start` wins: no timer is armed at all.
    func start(_ fire: @escaping @Sendable () -> Void) {
        lock.lock()
        let alreadyCancelled = cancelled
        lock.unlock()
        if alreadyCancelled { return }
        let task = Task {
            try? await Task.sleep(for: .seconds(RuntimeManager.startupTimeoutSeconds))
            guard !Task.isCancelled else { return }
            fire()
        }
        lock.lock()
        if cancelled {
            lock.unlock()
            task.cancel()
            return
        }
        self.task = task
        lock.unlock()
    }

    func cancel() {
        lock.lock()
        cancelled = true
        let task = self.task
        self.task = nil
        lock.unlock()
        task?.cancel()
    }
}

private final class StartupLineBuffer: @unchecked Sendable {
    private let lock = NSLock()
    private var buffer = Data()
    private var finished = false

    var isFinished: Bool {
        lock.lock()
        defer { lock.unlock() }
        return finished
    }

    func markFinished() -> Bool {
        lock.lock()
        defer { lock.unlock() }
        guard !finished else { return false }
        finished = true
        return true
    }

    func consume(_ chunk: Data) -> RuntimeStartupLine? {
        lock.lock()
        defer { lock.unlock() }

        buffer.append(chunk)
        while let nlRange = buffer.range(of: Data([0x0A])) {
            let lineData = buffer[buffer.startIndex..<nlRange.lowerBound]
            buffer.removeSubrange(buffer.startIndex...nlRange.lowerBound)
            guard let line = String(data: lineData, encoding: .utf8)?
                .trimmingCharacters(in: .whitespacesAndNewlines),
                !line.isEmpty else { continue }
            if let parsed = RuntimeStartupLine.parse(line) {
                return parsed
            }
        }

        return nil
    }
}
