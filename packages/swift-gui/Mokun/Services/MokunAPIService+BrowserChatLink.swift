import Foundation

/// What `browserPaneDevOrigins` answered: this chat's dev origins, and for an asked `url` whether it is on one.
struct BrowserDevOrigins: Equatable, Sendable {
    var origins: [String] = []
    var isDevOrigin: Bool?

    static func parse(_ raw: Any?) -> BrowserDevOrigins? {
        guard let dict = raw as? [String: Any], dict["success"] as? Bool == true else { return nil }
        return BrowserDevOrigins(origins: dict["origins"] as? [String] ?? [], isDevOrigin: dict["isDevOrigin"] as? Bool)
    }
}

/// What `browserPaneRestartTask` answered.
struct BrowserTaskRestart: Equatable, Sendable {
    let success: Bool
    var taskId: String?
    var command: String?
    var error: String?

    static func parse(_ raw: Any?) -> BrowserTaskRestart {
        guard let dict = raw as? [String: Any] else { return BrowserTaskRestart(success: false) }
        return BrowserTaskRestart(
            success: dict["success"] as? Bool == true,
            taskId: dict["taskId"] as? String,
            command: dict["command"] as? String,
            error: (dict["error"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        )
    }
}

/// Chat links on a dev origin and the restart of a crashed dev server — `MokunAPIService` conforms;
/// tests substitute a recorder.
@MainActor
protocol BrowserChatLinkClient: AnyObject {
    /// Cheap and session-scoped (no port probe): `url` asks whether that address is on one of the chat's dev origins.
    func browserPaneDevOrigins(url: String?, sessionId: String?) async -> BrowserDevOrigins?
    func browserPaneRestartTask(taskId: String, sessionId: String?) async -> BrowserTaskRestart
}

extension MokunAPIService: BrowserChatLinkClient {
    func browserPaneDevOrigins(url: String?, sessionId: String?) async -> BrowserDevOrigins? {
        BrowserDevOrigins.parse(
            try? await performActionRaw(method: "browserPaneDevOrigins", params: url.map { ["url": $0] } ?? [:], sessionId: sessionId))
    }

    func browserPaneRestartTask(taskId: String, sessionId: String?) async -> BrowserTaskRestart {
        do {
            return BrowserTaskRestart.parse(
                try await performActionRaw(method: "browserPaneRestartTask", params: ["taskId": taskId], sessionId: sessionId))
        } catch {
            return BrowserTaskRestart(success: false, error: error.localizedDescription)
        }
    }
}
