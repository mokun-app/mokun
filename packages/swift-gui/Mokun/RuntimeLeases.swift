// RuntimeLeases.swift
// Reads `~/.mokun/run/<hash>-<mode>.json`, the lease each runtime writes about itself
// (`packages/runtime/src/platform/lockfile.ts`). Never writes one.

import Foundation

struct RuntimeLeaseRecord: Equatable, Sendable {
    let file: URL
    let pid: Int32
    var port: Int? = nil
    var token: String? = nil
    var mode: String? = nil
    var instanceId: String? = nil
    /// `owned` ends with its starter; `clients` ends itself once nothing needs it.
    var lifetime: String? = nil
    var buildHash: String? = nil
    var heartbeatAt: Double? = nil
    var startedAt: Double? = nil

    var isShared: Bool { lifetime == "clients" }
}

enum RuntimeLeases {
    static var directory: URL {
        FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".mokun/run")
    }

    static func all(in directory: URL) -> [RuntimeLeaseRecord] {
        let files = (try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)) ?? []
        return files.filter { $0.pathExtension == "json" }.compactMap(read)
    }

    static func read(_ file: URL) -> RuntimeLeaseRecord? {
        guard let data = try? Data(contentsOf: file),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let pid = (json["pid"] as? Int).flatMap({ Int32(exactly: $0) }), pid > 0
        else { return nil }
        return RuntimeLeaseRecord(
            file: file,
            pid: pid,
            port: json["port"] as? Int,
            token: json["authToken"] as? String,
            mode: json["mode"] as? String,
            instanceId: json["instanceId"] as? String,
            lifetime: json["lifetime"] as? String,
            buildHash: json["buildHash"] as? String,
            heartbeatAt: json["heartbeatAt"] as? Double,
            startedAt: json["startedAt"] as? Double
        )
    }
}
