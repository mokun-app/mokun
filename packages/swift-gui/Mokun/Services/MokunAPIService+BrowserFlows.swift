import Foundation

/// The answer of `browserPaneSaveWorkflow`: saved, refused (`error`) or the name is taken (`exists`).
struct BrowserFlowSaveResult: Equatable, Sendable {
    var success = false
    var error: String?
    var exists = false
    var name: String?
    var steps = 0

    static func parse(_ raw: Any?) -> BrowserFlowSaveResult {
        guard let dict = raw as? [String: Any] else {
            return BrowserFlowSaveResult(error: String(localized: "The runtime sent no result."))
        }
        return BrowserFlowSaveResult(
            success: dict["success"] as? Bool ?? false,
            error: (dict["error"] as? String) ?? (dict["reason"] as? String),
            exists: dict["exists"] as? Bool ?? false,
            name: dict["workflow"] as? String,
            steps: dict["steps"] as? Int ?? 0
        )
    }
}

/// Saves a finished stretch of browser calls as a flow — `MokunAPIService` conforms; tests substitute a recorder.
@MainActor
protocol BrowserFlowSaveClient: AnyObject {
    func browserPaneSaveWorkflow(stepIds: [String], name: String, replace: Bool) async -> BrowserFlowSaveResult
}

extension MokunAPIService: BrowserFlowSaveClient {
    func browserPaneSaveWorkflow(stepIds: [String], name: String, replace: Bool) async -> BrowserFlowSaveResult {
        var params: [String: Any] = ["stepIds": stepIds, "name": name]
        if replace { params["replace"] = true }
        do {
            return BrowserFlowSaveResult.parse(
                try await performActionRaw(method: "browserPaneSaveWorkflow", params: params)
            )
        } catch {
            return BrowserFlowSaveResult(error: error.localizedDescription)
        }
    }
}
