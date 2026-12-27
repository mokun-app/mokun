// RuntimeIdentity.swift
// Connect-time buildHash / protocolVersion handshake (Harness 2.0 §7.3).

import Foundation

/// Must match `IPC_PROTOCOL_VERSION` in packages/runtime/src/ipc/ipc-server.ts.
enum RuntimeProtocol {
    static let expectedVersion = 1
}

enum RuntimeIdentityMismatch: Equatable {
    /// Soft: app and runtime JS hashes differ — warn, still allow connect.
    case buildHash(app: String, runtime: String)
    /// Hard: IPC contract changed — block configure/WS until rebuilt.
    case protocolVersion(expected: Int, actual: Int)

    var bannerMessage: String {
        switch self {
        case .buildHash(let app, let runtime):
            return String(localized: "Runtime build mismatch (app \(app) vs runtime \(runtime)). Run ./scripts/bundle-runtime.sh then rebuild.")
        case .protocolVersion(let expected, let actual):
            return String(localized: "Runtime protocol mismatch (app expects \(expected), runtime \(actual)). Rebuild the app and runtime together.")
        }
    }

    var blocksConnect: Bool {
        if case .protocolVersion = self { return true }
        return false
    }
}

struct RuntimeHealthPayload: Equatable {
    let ok: Bool
    let buildHash: String?
    let protocolVersion: Int?
    var instanceId: String? = nil
    /// The least strict shell sandbox mode the runtime allows; nil = none.
    var sandboxFloor: String? = nil
}

enum RuntimeHealthProbe {
    /// Authenticated GET /health (token in the header only). Returns nil on transport failure.
    static func fetch(port: Int, token: String, timeout: TimeInterval = 2.0) async -> RuntimeHealthPayload? {
        guard let url = URL(string: "http://127.0.0.1:\(port)/health") else { return nil }
        var request = URLRequest(url: url, timeoutInterval: timeout)
        request.httpMethod = "GET"
        request.setValue(token, forHTTPHeaderField: "X-Mokun-Token")
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200,
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return nil
        }
        return RuntimeHealthPayload(
            ok: json["ok"] as? Bool ?? false,
            buildHash: json["buildHash"] as? String,
            protocolVersion: json["protocolVersion"] as? Int,
            instanceId: json["instanceId"] as? String,
            sandboxFloor: json["sandboxFloor"] as? String
        )
    }

    /// Compare app expectations against a health (or ready-line) payload.
    static func evaluate(
        expectedBuildHash: String?,
        expectedProtocol: Int = RuntimeProtocol.expectedVersion,
        health: RuntimeHealthPayload
    ) -> RuntimeIdentityMismatch? {
        if let actual = health.protocolVersion, actual != expectedProtocol {
            return .protocolVersion(expected: expectedProtocol, actual: actual)
        }
        if let expected = expectedBuildHash?.trimmingCharacters(in: .whitespacesAndNewlines),
           !expected.isEmpty,
           expected != "unknown",
           let actual = health.buildHash?.trimmingCharacters(in: .whitespacesAndNewlines),
           !actual.isEmpty,
           actual != expected {
            return .buildHash(app: expected, runtime: actual)
        }
        return nil
    }
}
