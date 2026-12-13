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

    var id: String { taskId }
    var isRunning: Bool { status == "running" }

    /// The runtime's status word in the app language; an unknown (newer) one shows as sent.
    var statusLabel: String {
        switch status {
        case "running": return String(localized: "Running", comment: "Background task status")
        case "completed": return String(localized: "Completed", comment: "Background task status")
        case "failed": return String(localized: "Failed", comment: "Background task status")
        case "killed": return String(localized: "Stopped", comment: "Background task status")
        case "error": return String(localized: "Error", comment: "Background task status")
        default: return status
        }
    }
}

extension MokunAPIService: InspectorShellTaskRunning {
    func startInspectorShellTask(cols: Int, rows: Int) async throws -> InspectorShellTaskStart {
        guard let result = try await performActionRaw(
            method: "startInspectorShellTask",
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
        guard let result = try await performActionRaw(
            method: "readInspectorShellTask",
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
        try await performActionResult(
            method: "writeInspectorShellTask",
            params: ["taskId": taskId, "input": input]
        )
    }

    func resizeInspectorShellTask(_ taskId: String, cols: Int, rows: Int) async throws -> Bool {
        try await performActionResult(
            method: "resizeInspectorShellTask",
            params: ["taskId": taskId, "cols": cols, "rows": rows]
        )
    }

    func killInspectorShellTask(_ taskId: String) async throws -> Bool {
        try await performActionResult(method: "killInspectorShellTask", params: ["taskId": taskId])
    }

    func listInspectorShellTasks() async throws -> [InspectorShellTaskItem] {
        guard let result = try await performActionRaw(
            method: "listInspectorShellTasks",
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
                pty: task["pty"] as? Bool ?? false
            )
        }
    }
}
