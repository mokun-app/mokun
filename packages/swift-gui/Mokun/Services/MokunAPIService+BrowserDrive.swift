import Foundation

/// "Selbst steuern" / "Weiter": who holds the page.
enum BrowserDriveAction: String, Sendable {
    /// The user drives; the agent's next page call waits.
    case take
    /// The page goes back to the agent.
    case release
}

/// `browserPaneDrive` — `MokunAPIService` conforms; tests substitute a recorder.
@MainActor
protocol BrowserPaneDriveClient: AnyObject {
    func browserPaneDrive(_ action: BrowserDriveAction, sessionId: String?) async -> WorkbenchActionResult
}

extension MokunAPIService: BrowserPaneDriveClient {
    func browserPaneDrive(_ action: BrowserDriveAction, sessionId: String?) async -> WorkbenchActionResult {
        do {
            return WorkbenchActionResult.parse(
                try await performActionRaw(
                    method: "browserPaneDrive", params: ["action": action.rawValue], sessionId: sessionId))
        } catch {
            return .failure(error)
        }
    }
}
