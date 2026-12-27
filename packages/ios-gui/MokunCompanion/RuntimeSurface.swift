import Foundation

/// Which runtime surface a `CompanionAPI` talks to. The chat surface is the companion runtime itself;
/// a code project's surface is that repo's own code runtime, reached through the companion runtime's
/// reverse proxy under `/code/<projectId>`. Both answer the same endpoints with the same token and the
/// same pinned certificate, so one client type serves both.
enum RuntimeSurface: Equatable, Hashable {
    case chat
    case code(projectId: String)

    var isCode: Bool {
        if case .code = self { return true }
        return false
    }

    var codeProjectId: String? {
        if case .code(let id) = self { return id }
        return nil
    }

    /// The host's base URL with this surface's path appended (`api/state`, `api/action`, the socket and
    /// the artifact routes hang off it). A project id names a folder hash, never a path; it is appended as
    /// one escaped segment either way.
    func baseURL(host: URL) -> URL {
        guard case .code(let id) = self, !id.isEmpty else { return host }
        return host.appendingPathComponent("code").appendingPathComponent(id)
    }
}

/// Why a surface refused the connection. The proxy in front of a code runtime answers 403
/// `code_chats_disabled` (the Mac's setting is off) and 503 `runtime_not_running` / `runtime_unhealthy`
/// (that repo's runtime is down or not answering its health check).
enum SurfaceRefusal: Equatable {
    case codeChatsDisabled
    case runtimeNotRunning
    case runtimeUnhealthy
    case other(status: Int)

    /// Only the two proxy answers and an ending runtime's are classified; an unknown 403 / 503 is `other`.
    static func decode(status: Int, body: Data) -> SurfaceRefusal {
        // It is about to be gone: wait for and wake its successor, as with no runtime at all.
        if CompanionAPI.isRuntimeEnding(body, status: status) { return .runtimeNotRunning }
        struct Body: Decodable { let error: String? }
        let code = (try? JSONDecoder().decode(Body.self, from: body))?.error
        switch (status, code) {
        case (403, "code_chats_disabled"): return .codeChatsDisabled
        case (503, "runtime_not_running"): return .runtimeNotRunning
        case (503, "runtime_unhealthy"): return .runtimeUnhealthy
        default: return .other(status: status)
        }
    }

    /// A runtime that can be started: the wake request is worth sending.
    var isStartable: Bool { self == .runtimeNotRunning || self == .runtimeUnhealthy }

    /// What the connection banner says while the socket cannot be opened.
    var summary: String {
        switch self {
        case .codeChatsDisabled: return String(localized: "Code chats are turned off on your \(HostKind.current.name).")
        case .runtimeNotRunning, .runtimeUnhealthy: return String(localized: "Starting on your \(HostKind.current.name)…")
        case .other(let status): return String(localized: "\(HostKind.current.name) answered with status \(status).")
        }
    }
}
