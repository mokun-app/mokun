import Foundation

/// The runtime call behind the browser pane's before / after (`MokunAPIService` is the one implementation).
@MainActor
protocol BrowserBeforeAfterClient: AnyObject {
    /// The answer of `browserPaneCompareBefore`; nil for a call that got none.
    func browserPaneCompareBefore(sessionId: String?) async -> Any?
}

extension MokunAPIService: BrowserBeforeAfterClient {
    func browserPaneCompareBefore(sessionId: String?) async -> Any? {
        try? await performActionRaw(method: "browserPaneCompareBefore", params: [:], sessionId: sessionId)
    }
}
