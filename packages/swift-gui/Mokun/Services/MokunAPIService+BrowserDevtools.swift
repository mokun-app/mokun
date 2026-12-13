import Foundation

extension MokunAPIService: BrowserDevtoolsClient {
    func browserPaneDevtools(tabId: String?, cursor: String?, sessionId: String?) async -> BrowserDevtoolsOutcome {
        var params: [String: Any] = [:]
        if let tabId { params["tabId"] = tabId }
        if let cursor { params["cursor"] = cursor }
        do {
            return BrowserDevtoolsOutcome.parse(
                try await performActionRaw(method: "browserPaneDevtools", params: params, sessionId: sessionId))
        } catch {
            return .failed(error.localizedDescription)
        }
    }

    func browserPanePickRow(_ row: BrowserDevtoolsRowRef, tabId: String?, sessionId: String?) async -> AttachActionOutcome {
        var params: [String: Any] = ["action": "row", "list": row.list.rawValue, "seq": row.seq]
        if let tabId { params["tabId"] = tabId }
        do {
            return AttachActionOutcome.parse(
                try await performActionRaw(method: "browserPanePick", params: params, sessionId: sessionId),
                decoder: decoder)
        } catch {
            return .rejected(code: nil, reason: error.localizedDescription)
        }
    }
}
