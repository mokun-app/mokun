// Services/RuntimeManagerReaping.swift
// Runtime termination (SIGTERM, then SIGKILL after a grace period) and the
// start of the stale / orphaned sweep (`RuntimeReaper`).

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

    /// Kill stale runtime lockfiles left from a previous app session, then sweep
    /// for orphaned `gui run` node processes that lost their lockfile (e.g. after
    /// a crash loop that never reached cleanup). Runs off the main thread.
    /// - Parameter isInert: injectable for tests (defaults to environment probe).
    func killStaleProcesses(isInert: Bool = MokunRuntimeEnvironment.isInert) {
        // Never reap under test/inert boots — a test host must not touch a live
        // session's processes (Harness 2.0 §7.3).
        guard !isInert else { return }
        let skipping = Set(pool.values.filter { $0.isRunning }.map(\.pid))
        var probes = RuntimeReaperProbes.live
        probes.runDirectory = runDirectory
        Task.detached(priority: .utility) {
            if let mismatch = await RuntimeReaper.reapStaleLeases(probes) {
                await MainActor.run { [weak self] in
                    self?.identityMismatch = mismatch
                }
            }
            await RuntimeReaper.killOrphans(probes, skipping: skipping)
        }
    }
}
