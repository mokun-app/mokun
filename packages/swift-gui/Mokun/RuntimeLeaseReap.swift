// RuntimeLeaseReap.swift
// Pure lease reap policy mirroring packages/runtime/src/platform/lockfile.ts `decideReap`
// (Harness 2.0 §7.3 / Phase 6). Process kill stays out of this module.

import Foundation

enum RuntimeLeaseReapDecision: String, Equatable {
    case skipSelf = "skip-self"
    case removeStale = "remove-stale"
    case reap
    case yieldLive = "yield-live"
    case pidReused = "pid-reused"
}

struct RuntimeLeaseSnapshot: Equatable {
    var pid: Int32
    var heartbeatAt: Double?
    var startedAt: Double?
    var pidStartTime: String?
    var authToken: String?
    var buildHash: String?
    var port: Int?
}

enum RuntimeLeaseReap {
    /// Three missed 15s heartbeats — same window as the CLI reaper.
    static let heartbeatStaleMs: Double = 45_000

    static func decide(
        lease: RuntimeLeaseSnapshot,
        nowMs: Double,
        selfPid: Int32,
        isAlive: (Int32) -> Bool,
        readStart: (Int32) -> String?,
        isMokunRuntime: (Int32) -> Bool = { _ in true }
    ) -> RuntimeLeaseReapDecision {
        if lease.pid <= 0 || lease.pid == selfPid { return .skipSelf }
        if !isAlive(lease.pid) { return .removeStale }

        if let expected = lease.pidStartTime {
            if let current = readStart(lease.pid), current != expected {
                return .pidReused
            }
        } else if !isMokunRuntime(lease.pid) {
            return .pidReused
        }

        let heartbeat = lease.heartbeatAt ?? lease.startedAt ?? 0
        if nowMs - heartbeat > heartbeatStaleMs { return .reap }
        return .yieldLive
    }
}
