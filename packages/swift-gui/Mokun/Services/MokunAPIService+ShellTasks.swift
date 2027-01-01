import Foundation

// The terminal's shell lane (`ipc/inspector-shell-tasks.ts` over the runtime
// `ShellTaskManager`, origin `inspector`): one interactive login shell per
// tab — start, long-poll read by offset, raw key input, resize, kill — plus
// the background-task panel's listing.

struct InspectorShellTaskStart: Equatable, Sendable {
    let success: Bool
    let taskId: String?
    let error: String?
}

struct InspectorShellTaskRead: Equatable, Sendable {
    let success: Bool
    let status: String
    /// Raw terminal text (escape sequences intact) from the requested offset
    /// on. Offsets are UTF-16 code units (JS string indices), not Swift characters.
    let output: String
    let exitCode: Int?
    let signal: String?
    let error: String?
    /// Absolute offset for the next read. Once the runtime's bounded output
    /// window rolls, a read returns an omission note and skips the dropped
    /// middle, so `offset + output.utf16.count` is no longer the next offset.
    /// Nil on an older runtime.
    var nextOffset: Int? = nil

    var isRunning: Bool { success && status == "running" }
}

/// The terminal's runtime port. Injected so `TerminalSession` is testable without IPC.
@MainActor
protocol InspectorShellTaskRunning: AnyObject {
    func startInspectorShellTask(cols: Int, rows: Int) async throws -> InspectorShellTaskStart
    /// Holds the answer up to `waitMs` for output past `offset` or for the shell to end.
    func readInspectorShellTask(_ taskId: String, offset: Int, waitMs: Int) async throws -> InspectorShellTaskRead
    /// Raw key input; the runtime adds no newline.
    func writeInspectorShellTask(_ taskId: String, input: String) async throws -> Bool
    func killInspectorShellTask(_ taskId: String) async throws -> Bool
    func resizeInspectorShellTask(_ taskId: String, cols: Int, rows: Int) async throws -> Bool
    func listInspectorShellTasks() async throws -> [InspectorShellTaskItem]
    /// The same lane held to the runtime it reaches now: a shell lives on the runtime that started it,
    /// wherever the app's client points later.
    func pinnedToCurrentRuntime() -> InspectorShellTaskRunning
}

extension InspectorShellTaskRunning {
    func pinnedToCurrentRuntime() -> InspectorShellTaskRunning { self }
}

/// A shell lane that reaches the runtime through `/api/action`; the calls themselves are written once.
@MainActor
protocol InspectorShellActionSending: InspectorShellTaskRunning {
    /// The `result` of one action; an IPC error throws.
    func shellAction(_ method: String, params: [String: Any]) async throws -> Any?
}

/// One runtime's shell lane, by the address it had when the shell started.
@MainActor
final class PinnedShellRuntime: InspectorShellActionSending {
    let port: Int
    private let token: String
    private let session: URLSession

    init(port: Int, token: String, session: URLSession) {
        self.port = port
        self.token = token
        self.session = session
    }

    func request(_ method: String, params: [String: Any]) -> URLRequest? {
        AgentStatusProbe.request(
            port: port, token: token, method: method, params: params, sessionId: nil,
            timeout: IpcActionLane.terminalConfiguration().timeoutIntervalForRequest
        )
    }

    func shellAction(_ method: String, params: [String: Any]) async throws -> Any? {
        guard let request = request(method, params: params) else { throw APIError.invalidURL }
        let (data, response) = try await session.data(for: request)
        if let http = response as? HTTPURLResponse,
           let failure = APIError.fromHTTP(status: http.statusCode, body: data) {
            throw failure
        }
        let decoded = try JSONDecoder().decode(IpcResponse.self, from: data)
        if let error = decoded.error { throw APIError.rejected(error.message, reason: error.reason) }
        return decoded.result?.value
    }
}

extension MokunAPIService: InspectorShellActionSending {
    func shellAction(_ method: String, params: [String: Any]) async throws -> Any? {
        try await performActionRaw(method: method, params: params)
    }

    func pinnedToCurrentRuntime() -> InspectorShellTaskRunning {
        guard let port = URL(string: baseURL)?.port else { return self }
        return PinnedShellRuntime(port: port, token: authToken, session: terminalSession)
    }
}

/// One background shell task the workspace manager still holds (running +
/// settled within its retention window), as shown in the task panel.
struct InspectorShellTaskItem: Equatable, Identifiable, Sendable {
    let taskId: String
    let command: String
    let status: String
    /// `exec`/`start` are model-started background work; `inspector` is the
    /// GUI terminal's own lane.
    let origin: String
    let startedAtMs: Double
    let endedAtMs: Double?
    let pid: Int?
    let exitCode: Int?
    let signal: String?
    let pty: Bool
    /// The user pressed stop; a stop without it came from the agent or the system.
    var stoppedByUser = false
    /// The chat whose agent started it.
    var sessionId: String?

    var id: String { taskId }
    var isRunning: Bool { status == "running" }

    /// The runtime's status word in the app language; an unknown (newer) one shows as sent.
    var statusLabel: String {
        switch status {
        case "running": return String(localized: "Running", comment: "Background task status")
        case "completed": return String(localized: "Completed", comment: "Background task status")
        case "failed": return String(localized: "Failed", comment: "Background task status")
        case "killed" where stoppedByUser:
            return String(localized: "Stopped by you", comment: "Background task status")
        case "killed": return String(localized: "Stopped", comment: "Background task status")
        case "error": return String(localized: "Error", comment: "Background task status")
        default: return status
        }
    }
}

extension InspectorShellActionSending {
    func startInspectorShellTask(cols: Int, rows: Int) async throws -> InspectorShellTaskStart {
        guard let result = try await shellAction(
            "startInspectorShellTask",
            params: ["cols": cols, "rows": rows]
        ) as? [String: Any] else {
            throw APIError.decodingError
        }
        return InspectorShellTaskStart(
            success: result["success"] as? Bool ?? false,
            taskId: result["taskId"] as? String,
            error: result["error"] as? String
        )
    }

    func readInspectorShellTask(_ taskId: String, offset: Int, waitMs: Int) async throws -> InspectorShellTaskRead {
        guard let result = try await shellAction(
            "readInspectorShellTask",
            params: ["taskId": taskId, "offset": offset, "waitMs": waitMs]
        ) as? [String: Any] else {
            throw APIError.decodingError
        }
        return InspectorShellTaskRead(
            success: result["success"] as? Bool ?? false,
            status: result["status"] as? String ?? "",
            output: result["output"] as? String ?? "",
            exitCode: result["exitCode"] as? Int,
            signal: result["signal"] as? String,
            error: result["error"] as? String,
            nextOffset: result["nextOffset"] as? Int
        )
    }

    func writeInspectorShellTask(_ taskId: String, input: String) async throws -> Bool {
        try await shellResult("writeInspectorShellTask", params: ["taskId": taskId, "input": input])
    }

    func resizeInspectorShellTask(_ taskId: String, cols: Int, rows: Int) async throws -> Bool {
        try await shellResult("resizeInspectorShellTask", params: ["taskId": taskId, "cols": cols, "rows": rows])
    }

    func killInspectorShellTask(_ taskId: String) async throws -> Bool {
        try await shellResult("killInspectorShellTask", params: ["taskId": taskId])
    }

    /// The `success` of an action; a malformed answer is not a success.
    private func shellResult(_ method: String, params: [String: Any]) async throws -> Bool {
        let result = try await shellAction(method, params: params) as? [String: Any]
        return result?["success"] as? Bool ?? false
    }

    func listInspectorShellTasks() async throws -> [InspectorShellTaskItem] {
        guard let result = try await shellAction(
            "listInspectorShellTasks",
            params: [:]
        ) as? [String: Any] else {
            throw APIError.decodingError
        }
        guard result["success"] as? Bool == true else {
            throw APIError.serverError(result["error"] as? String ?? String(localized: "The background tasks could not be listed."))
        }
        let raw = result["tasks"] as? [[String: Any]] ?? []
        return raw.map { task in
            InspectorShellTaskItem(
                taskId: task["taskId"] as? String ?? "",
                command: task["command"] as? String ?? "",
                status: task["status"] as? String ?? "",
                origin: task["origin"] as? String ?? "",
                startedAtMs: task["startedAtMs"] as? Double ?? 0,
                endedAtMs: task["endedAtMs"] as? Double,
                pid: task["pid"] as? Int,
                exitCode: task["exitCode"] as? Int,
                signal: task["signal"] as? String,
                pty: task["pty"] as? Bool ?? false,
                stoppedByUser: task["stoppedByUser"] as? Bool ?? false,
                sessionId: task["sessionId"] as? String
            )
        }
    }
}
