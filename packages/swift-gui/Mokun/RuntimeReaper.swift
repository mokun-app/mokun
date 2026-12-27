// RuntimeReaper.swift
// Clears what a previous app session left behind. A runtime shared with other clients is never
// signalled: a lease that says `clients` is skipped, and a runtime that answers is asked first.

import Foundation
import Darwin

/// What the reaper reads and does outside this process; tests replace each.
struct RuntimeReaperProbes: Sendable {
    var runDirectory: URL
    var isAlive: @Sendable (Int32) -> Bool
    /// Whether the process behind a pid is a Mokun runtime at all.
    var isRuntime: @Sendable (Int32) -> Bool
    /// Processes started as `gui run`.
    var guiRunPids: @Sendable () -> [Int32]
    var parentPid: @Sendable (Int32) -> Int32?
    var health: @Sendable (Int, String) async -> RuntimeHealthPayload?
    /// `releaseRuntime`: true when the runtime stays for other clients.
    var keeps: @Sendable (Int, String) async -> Bool
    /// Sends a signal; a negative pid names the process group.
    var signal: @Sendable (Int32, Int32) -> Void

    static let live = RuntimeReaperProbes(
        runDirectory: RuntimeLeases.directory,
        isAlive: { Darwin.kill($0, 0) == 0 },
        isRuntime: { RuntimeProcessTable.isRuntime(pid: $0) },
        guiRunPids: { RuntimeProcessTable.guiRunPids() },
        parentPid: { RuntimeProcessTable.parentPid(of: $0) },
        health: { await RuntimeHealthProbe.fetch(port: $0, token: $1) },
        keeps: { await RuntimeRelease.keeps(port: $0, token: $1) },
        signal: { _ = Darwin.kill($0, $1) }
    )
}

enum RuntimeReaper {
    /// Drops dead leases and terminates a runtime whose heartbeat stopped and that does not answer.
    /// Returns a protocol mismatch when yielding to an incompatible live runtime.
    @discardableResult
    static func reapStaleLeases(
        _ probes: RuntimeReaperProbes, nowMs: Double = Date().timeIntervalSince1970 * 1000
    ) async -> RuntimeIdentityMismatch? {
        let ownPid = ProcessInfo.processInfo.processIdentifier
        var surfaced: RuntimeIdentityMismatch? = nil
        for lease in RuntimeLeases.all(in: probes.runDirectory) {
            let decision = RuntimeLeaseReap.decide(
                lease: RuntimeLeaseSnapshot(
                    pid: lease.pid,
                    heartbeatAt: lease.heartbeatAt,
                    startedAt: lease.startedAt,
                    // PID-reuse uses `isRuntime` (a command-line probe), not pidStartTime.
                    pidStartTime: nil,
                    authToken: lease.token,
                    buildHash: lease.buildHash,
                    port: lease.port
                ),
                nowMs: nowMs,
                selfPid: ownPid,
                isAlive: probes.isAlive,
                readStart: { _ in nil },
                isMokunRuntime: probes.isRuntime
            )
            switch decision {
            case .skipSelf:
                continue
            case .removeStale, .pidReused:
                try? FileManager.default.removeItem(at: lease.file)
            case .yieldLive:
                // Authenticated health when possible — never kill on incompatibility.
                if let health = await answer(of: lease, probes),
                   let mismatch = RuntimeHealthProbe.evaluate(expectedBuildHash: nil, health: health),
                   mismatch.blocksConnect {
                    surfaced = mismatch
                }
            case .reap:
                // After a sleep a healthy runtime looks stale until its next beat.
                if await answer(of: lease, probes)?.ok == true { continue }
                terminate(lease.pid, probes)
                try? FileManager.default.removeItem(at: lease.file)
            }
        }
        return surfaced
    }

    /// The companion serves TLS with its pinned certificate, which the plain probe cannot speak.
    private static func answer(of lease: RuntimeLeaseRecord, _ probes: RuntimeReaperProbes) async -> RuntimeHealthPayload? {
        guard lease.mode != "companion", let token = lease.token, let port = lease.port, port > 0 else { return nil }
        return await probes.health(port, token)
    }

    /// Terminates orphaned `gui run` processes (parent 1): they survive Xcode Stop / Force-Quit and
    /// peg the CPU when their orphan handler is stuck. Two are left alone: one whose lease says it
    /// belongs to its clients, and one that answers `releaseRuntime` with `kept`, which is how a
    /// runtime says other clients are connected.
    static func killOrphans(_ probes: RuntimeReaperProbes, skipping: Set<Int32> = []) async {
        let ownPid = ProcessInfo.processInfo.processIdentifier
        for pid in probes.guiRunPids() where pid > 0 && pid != ownPid && !skipping.contains(pid) {
            guard probes.parentPid(pid) == 1 else { continue }
            let lease = RuntimeLeases.all(in: probes.runDirectory).first { $0.pid == pid }
            if lease?.isShared == true { continue }
            if let lease, lease.mode != "companion", let port = lease.port, let token = lease.token,
               await probes.keeps(port, token) {
                continue
            }
            terminate(pid, probes)
        }
    }

    private static func terminate(_ pid: Int32, _ probes: RuntimeReaperProbes) {
        probes.signal(-pid, SIGTERM)
        usleep(RuntimeReapTiming.termToKillGap)
        if probes.isAlive(pid) {
            probes.signal(-pid, SIGKILL)
            probes.signal(pid, SIGKILL)
        }
    }
}

/// `pgrep` and `ps`, for the processes no lease describes.
enum RuntimeProcessTable {
    static func guiRunPids() -> [Int32] {
        // An orphan an older app left behind still runs under the old folder name.
        ["host-dist/bin.js gui run", "cli-dist/bin.js gui run"]
            .flatMap { lines("/usr/bin/pgrep", ["-f", $0]) ?? [] }
            .compactMap { Int32($0) }
    }

    static func parentPid(of pid: Int32) -> Int32? {
        lines("/bin/ps", ["-p", String(pid), "-o", "ppid="])?.first.flatMap { Int32($0) }
    }

    static func isRuntime(pid: Int32) -> Bool {
        guard let command = lines("/bin/ps", ["-p", String(pid), "-ww", "-o", "command="])?.first else { return false }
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

    /// Trimmed stdout lines. Drains the pipe before waiting so large outputs cannot deadlock the child.
    private static func lines(_ executable: String, _ arguments: [String]) -> [String]? {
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
        return text.split(whereSeparator: \.isNewline)
            .map { String($0).trimmingCharacters(in: .whitespaces) }
            .filter { !$0.isEmpty }
    }
}
