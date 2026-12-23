// RuntimePoolSizing.swift
// How many runtimes the warm pool keeps, and which of them it may let go.

import Foundation
import Darwin

enum RuntimePoolSizing {
    /// Chat plus one code runtime: the pool never shrinks below what a surface switch needs warm.
    static let floorSlots = 2
    /// @provenance cap: past it the extra warm runtimes buy no faster switch, only memory.
    static let ceilingSlots = 8
    /// The pool may cost this share of the Mac's memory, as a divisor. @provenance design
    static let memoryShareDivisor: UInt64 = 8
    /// Until a pooled runtime has been measured: the upper end of the 370 to 510 MB a runtime held on a development Mac. @provenance measured
    static let estimatedFootprint: UInt64 = 512 * 1024 * 1024
    /// The fixed choices of "Projects kept ready"; 0 is Automatic.
    static let overrideChoices = [0, 2, 3, 4, 6, 8]

    /// Slots of the pool. A user's `override` (above 0) is taken as chosen, held between the floor and the ceiling.
    /// Otherwise `physicalMemory / memoryShareDivisor` divided by the footprint of the heaviest pooled runtime
    /// (`estimatedFootprint` while none is measured), held between the floor and the ceiling.
    nonisolated static func capacity(
        physicalMemory: UInt64,
        observedFootprints: [UInt64],
        override: Int
    ) -> Int {
        if override > 0 { return min(max(override, floorSlots), ceilingSlots) }
        let footprint = max(observedFootprints.max() ?? estimatedFootprint, 1)
        let slots = Int(clamping: (physicalMemory / memoryShareDivisor) / footprint)
        return min(max(slots, floorSlots), ceilingSlots)
    }

    /// The process's own footprint in bytes (what Activity Monitor calls Memory), nil when it is gone.
    nonisolated static func footprint(ofProcess pid: pid_t) -> UInt64? {
        guard pid > 0 else { return nil }
        var info = rusage_info_current()
        let status = withUnsafeMutablePointer(to: &info) { pointer in
            pointer.withMemoryRebound(to: rusage_info_t?.self, capacity: 1) {
                proc_pid_rusage(pid, RUSAGE_INFO_CURRENT, $0)
            }
        }
        return status == 0 ? info.ri_phys_footprint : nil
    }

    /// The runtimes to evict, never one that is mid-run. `isBusy` asks a runtime itself (nil: no answer,
    /// treated as busy: a runtime that cannot answer may still be working); only runtimes that would
    /// otherwise be victims are asked, and a busy one is replaced by the next idle candidate.
    nonisolated static func idleVictims(
        entries: [(key: String, mode: MokunSurfaceMode, lastUsed: Date)],
        activeKey: String?,
        keeping: Int,
        mayEvictChat: Bool,
        protectedKeys: Set<String>,
        isBusy: @Sendable (String) async -> Bool?
    ) async -> [String] {
        var busy: Set<String> = []
        var asked: Set<String> = []
        while true {
            let victims = RuntimeManager.evictionVictims(
                entries: entries,
                activeKey: activeKey,
                keeping: keeping,
                mayEvictChat: mayEvictChat,
                protectedKeys: protectedKeys.union(busy)
            )
            let unasked = victims.filter { !asked.contains($0) }
            if unasked.isEmpty { return victims }
            for key in unasked {
                asked.insert(key)
                if await isBusy(key) != false { busy.insert(key) }
            }
        }
    }
}

/// Whether one runtime has a chat in the middle of a run, asked of the runtime itself
/// (`GET /api/activity`; the full `GET /api/state` snapshot only where the per-chat rows are needed).
enum RuntimeBusyProbe {
    /// @provenance design: a switch waits for this at most; a runtime that has not answered by then counts as busy.
    static let timeout: TimeInterval = 2

    /// A chat is generating, or is parked on the user's approval or answer: killing the runtime loses the run.
    static func isBusy(stateJSON data: Data) -> Bool? {
        guard let state = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let activity = state["sessionActivity"] as? [String: Any]
        else { return nil }
        return activity.values.contains { value in
            guard let row = value as? [String: Any] else { return false }
            return ["generating", "pendingPermission", "pendingUserInput"].contains { row[$0] as? Bool == true }
        }
    }

    /// The runtime's per-chat status map from the same snapshot; nil when the snapshot has none.
    static func activity(stateJSON data: Data) -> [String: SessionActivity]? {
        guard let state = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let raw = state["sessionActivity"],
              let rows = try? JSONSerialization.data(withJSONObject: raw)
        else { return nil }
        return try? JSONDecoder().decode([String: SessionActivity].self, from: rows)
    }

    static func fetchState(port: Int, token: String) async -> Data? {
        await get("api/state", port: port, token: token)
    }

    /// The light read (`GET /api/activity`): no snapshot is built, so it is cheap enough to poll.
    static func fetch(port: Int, token: String) async -> Bool? {
        await get("api/activity", port: port, token: token).flatMap { flag("busy", activityJSON: $0) }
    }

    /// Whether the Mac should not fall asleep: a run, or a model that is being downloaded.
    static func needsAwake(port: Int, token: String) async -> Bool {
        guard let data = await get("api/activity", port: port, token: token) else { return false }
        return needsAwake(activityJSON: data)
    }

    static func needsAwake(activityJSON data: Data) -> Bool {
        flag("busy", activityJSON: data) == true || flag("downloading", activityJSON: data) == true
    }

    private static func flag(_ name: String, activityJSON data: Data) -> Bool? {
        (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?[name] as? Bool
    }

    private static func get(_ path: String, port: Int, token: String) async -> Data? {
        guard let url = URL(string: "http://127.0.0.1:\(port)/\(path)") else { return nil }
        var request = URLRequest(url: url, timeoutInterval: timeout)
        request.setValue(token, forHTTPHeaderField: "X-Mokun-Token")
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200
        else { return nil }
        return data
    }
}
