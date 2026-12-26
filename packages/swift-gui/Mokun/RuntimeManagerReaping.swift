// Services/RuntimeManagerReaping.swift
// Runtime termination (SIGTERM, then SIGKILL after a grace period) and the
// stale / orphaned process reaper split out of RuntimeManager.swift.

import Foundation
import Darwin

/// Waits while a child process is signalled and reaped (`usleep` microseconds, deadlines in seconds).
enum RuntimeReapTiming {
    /// Poll step while a process is given its grace period to exit.
    /// @provenance design
    static let graceSlice: useconds_t = 25_000
    /// Poll step while waiting for a SIGKILLed child to be reaped.
    /// @provenance design
    static let reapSlice: useconds_t = 10_000
    /// How long SIGKILL may take to land before a quitting app gives up waiting.
    /// @provenance cap
    static let reapDeadline: TimeInterval = 0.5
    /// Pause between SIGTERM and the liveness check that decides on SIGKILL.
    /// @provenance design
    static let termToKillGap: useconds_t = 200_000
}

extension RuntimeManager {
    /// How long a runtime gets to shut down cleanly before it is killed.
    ///
    /// The runtime's SIGTERM handler (`gui-server.ts` `cleanup`) flushes the
    /// pending session auto-save, deletes its lockfile, shuts the MCP bridge down
    /// and closes the memory DB. SIGKILL skips every one of those: the last
    /// message of the turn is lost and the next boot has to reap an orphaned
    /// lease. Two seconds is generous for that work and short enough that a hung
    /// runtime never blocks quitting for long.
    nonisolated static let terminationGraceSeconds: Double = 2.0

    /// Single termination path for runtimes we own: SIGTERM the whole process
    /// group (runtime + its MCP children), then escalate to SIGKILL if it has not
    /// exited within `grace`.
    ///
    /// `blocking` is for `applicationWillTerminate` only — once that returns the
    /// app is gone, so a deferred escalation would never fire. Everywhere else the
    /// escalation runs off the main actor so the UI keeps moving.
    ///
    /// Liveness is read from `Process.isRunning`, not `kill(pid, 0)`: our own
    /// children linger as zombies until Foundation reaps them, and a zombie still
    /// answers signal 0.
    nonisolated static func terminate(_ process: Process, grace: Double, blocking: Bool) {
        let pid = process.processIdentifier
        guard pid > 0 else { return }
        Foundation.kill(-pid, SIGTERM)

        func escalate() {
            guard process.isRunning else { return }
            Foundation.kill(-pid, SIGKILL)
            Foundation.kill(pid, SIGKILL)
        }

        if blocking {
            let deadline = Date().addingTimeInterval(grace)
            while process.isRunning, Date() < deadline {
                usleep(RuntimeReapTiming.graceSlice)
            }
            escalate()
            // SIGKILL is not instantaneous — the child still has to be reaped. A
            // blocking caller is quitting the app, so "signalled" is not good
            // enough; wait for the process to actually be gone.
            let reapDeadline = Date().addingTimeInterval(RuntimeReapTiming.reapDeadline)
            while process.isRunning, Date() < reapDeadline {
                usleep(RuntimeReapTiming.reapSlice)
            }
            return
        }

        Task.detached(priority: .utility) {
            try? await Task.sleep(for: .seconds(grace))
            escalate()
        }
    }

    func kill(_ pooled: PooledRuntime, blocking: Bool = false) {
        Self.terminate(
            pooled.process,
            grace: Self.terminationGraceSeconds,
            blocking: blocking
        )
    }

    /// Kill stale runtime lockfiles left from a previous app session, then sweep
    /// for orphaned `gui run` node processes that lost their lockfile (e.g. after
    /// a crash loop that never reached cleanup). Runs off the main thread — and
    /// drains subprocess pipes before `waitUntilExit()` to avoid pipe deadlocks.
    /// - Parameter isInert: injectable for tests (defaults to environment probe).
    func killStaleProcesses(isInert: Bool = MokunRuntimeEnvironment.isInert) {
        // Never reap under test/inert boots — a test host must not touch a live
        // session's processes (Harness 2.0 §7.3).
        guard !isInert else { return }
        let skipping = Set(
            pool.values
                .filter { $0.process.isRunning }
                .map { $0.process.processIdentifier }
        )
        Task.detached(priority: .utility) {
            let mismatch = await Self.reapStaleLockfileProcesses()
            if let mismatch {
                await MainActor.run { [weak self] in
                    self?.identityMismatch = mismatch
                }
            }
            Self.killOrphanedRuntimeProcesses(skippingPids: skipping)
        }
    }

    /// A lease whose heartbeat was refreshed within this window belongs to a
    /// live incumbent — yield to it, never kill (mirrors the CLI reaper, §7.3).
    private nonisolated static let leaseHeartbeatStaleMs: Double = RuntimeLeaseReap.heartbeatStaleMs

    /// Returns a protocol/build mismatch when yielding to an incompatible incumbent.
    @discardableResult
    private nonisolated static func reapStaleLockfileProcesses() async -> RuntimeIdentityMismatch? {
        let runDir = FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent(".mokun/run")
        guard let files = try? FileManager.default.contentsOfDirectory(
            at: runDir, includingPropertiesForKeys: nil
        ) else { return nil }

        let ownPid = ProcessInfo.processInfo.processIdentifier
        let nowMs = Date().timeIntervalSince1970 * 1000
        var surfaced: RuntimeIdentityMismatch? = nil

        for file in files where file.pathExtension == "json" {
            guard let data = try? Data(contentsOf: file),
                  let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let pid = json["pid"] as? Int32,
                  pid > 0 else {
                continue
            }

            let lease = RuntimeLeaseSnapshot(
                pid: pid,
                heartbeatAt: json["heartbeatAt"] as? Double,
                startedAt: json["startedAt"] as? Double,
                // PID-reuse uses isMokunRuntime below (Swift cmdline probe), not
                // pidStartTime — matching the pre-extraction reaper behavior.
                pidStartTime: nil,
                authToken: json["authToken"] as? String,
                buildHash: json["buildHash"] as? String,
                port: json["port"] as? Int
            )

            let decision = RuntimeLeaseReap.decide(
                lease: lease,
                nowMs: nowMs,
                selfPid: ownPid,
                isAlive: { Self.isProcessAlive($0) },
                readStart: { _ in nil },
                isMokunRuntime: { Self.isMokunRuntimeProcess(pid: $0) }
            )

            switch decision {
            case .skipSelf:
                continue
            case .removeStale, .pidReused:
                try? FileManager.default.removeItem(at: file)
            case .yieldLive:
                // Authenticated health when possible — never kill on incompatibility.
                if let token = lease.authToken, let port = lease.port, port > 0,
                   let health = await RuntimeHealthProbe.fetch(port: port, token: token),
                   let mismatch = RuntimeHealthProbe.evaluate(
                    expectedBuildHash: nil,
                    health: health
                   ),
                   mismatch.blocksConnect {
                    surfaced = mismatch
                }
                continue
            case .reap:
                Darwin.kill(-pid, SIGTERM)
                usleep(RuntimeReapTiming.termToKillGap)
                if Self.isProcessAlive(pid) {
                    Darwin.kill(-pid, SIGKILL)
                    Darwin.kill(pid, SIGKILL)
                }
                try? FileManager.default.removeItem(at: file)
            }
        }
        return surfaced
    }

    /// Terminate orphaned Mokun runtimes reparented to launchd (ppid 1). These
    /// survive Xcode Stop / Force-Quit and peg CPU when their orphan handler
    /// gets stuck in a fatal error loop.
    private nonisolated static func killOrphanedRuntimeProcesses(skippingPids: Set<Int32>) {
        let ownPid = ProcessInfo.processInfo.processIdentifier

        // An orphan an older app left behind still runs under the old folder name.
        let candidatePids = ["host-dist/bin.js gui run", "cli-dist/bin.js gui run"]
            .flatMap { runPgrep(arguments: ["-f", $0]) ?? [] }

        for pid in candidatePids where pid > 0 && pid != ownPid && !skippingPids.contains(pid) {
            guard processPpid(pid) == 1 else { continue }
            Darwin.kill(-pid, SIGTERM)
            usleep(RuntimeReapTiming.termToKillGap)
            if isProcessAlive(pid) {
                Darwin.kill(-pid, SIGKILL)
                Darwin.kill(pid, SIGKILL)
            }
        }
    }

    /// Run a subprocess and return trimmed stdout lines. Drains the pipe before
    /// waiting so large outputs (e.g. `ps -A`) cannot deadlock the child.
    private nonisolated static func runCommandLines(executable: String, arguments: [String]) -> [String]? {
        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: executable)
        proc.arguments = arguments
        let pipe = Pipe()
        proc.standardOutput = pipe
        proc.standardError = Pipe()
        do {
            try proc.run()
        } catch {
            return nil
        }
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        proc.waitUntilExit()
        guard proc.terminationStatus == 0 else { return nil }
        let text = String(data: data, encoding: .utf8) ?? ""
        return text.split(whereSeparator: \.isNewline).map {
            String($0).trimmingCharacters(in: .whitespaces)
        }.filter { !$0.isEmpty }
    }

    private nonisolated static func runPgrep(arguments: [String]) -> [Int32]? {
        guard let lines = runCommandLines(executable: "/usr/bin/pgrep", arguments: arguments) else {
            return nil
        }
        return lines.compactMap { Int32($0) }
    }

    private nonisolated static func processPpid(_ pid: Int32) -> Int32? {
        guard let lines = runCommandLines(
            executable: "/bin/ps",
            arguments: ["-p", String(pid), "-o", "ppid="]
        ), let line = lines.first else {
            return nil
        }
        return Int32(line)
    }

    private nonisolated static func isMokunRuntimeCommand(_ command: String) -> Bool {
        guard !command.isEmpty else { return false }
        let markers = [
            "host/dist/bin.js",
            "host-dist/bin.js",
            // A runtime an older app started is still running under its old folder name.
            "cli/dist/bin.js",
            "cli-dist/bin.js",
            " gui run",
            "Resources/runtime"
        ]
        return markers.contains { command.localizedCaseInsensitiveContains($0) }
    }

    private nonisolated static func isProcessAlive(_ pid: pid_t) -> Bool {
        Darwin.kill(pid, 0) == 0
    }

    private nonisolated static func isMokunRuntimeProcess(pid: pid_t) -> Bool {
        guard let lines = runCommandLines(
            executable: "/bin/ps",
            arguments: ["-p", String(pid), "-ww", "-o", "command="]
        ), let command = lines.first else {
            return false
        }
        return isMokunRuntimeCommand(command)
    }
}
