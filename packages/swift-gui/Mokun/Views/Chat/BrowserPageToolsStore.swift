import Foundation
import Observation

/// Find in page, zoom, stop and address suggestions of the browser pane. The
/// runtime owns the page; this store only asks and shows what came back.
@MainActor
@Observable
final class BrowserPageToolsStore {
    static let suggestDebounce: Duration = .milliseconds(150)

    private(set) var isFinding = false
    private(set) var findCount = 0
    private(set) var findCurrent = 0
    private(set) var suggestions: [BrowserSuggestion] = []
    var suggestionIndex = -1
    /// Bumps when the find bar should take focus (⌘F again).
    private(set) var findFocusRevision = 0

    @ObservationIgnored weak var client: BrowserPageToolsClient?
    /// Where a failed call's reason goes (the pane's caption).
    @ObservationIgnored var report: (String) -> Void = { _ in }
    @ObservationIgnored private var suggestTask: Task<Void, Never>?
    @ObservationIgnored private var findTask: Task<Void, Never>?

    func openFind() {
        isFinding = true
        findFocusRevision += 1
    }

    func find(_ query: String, direction: String, sessionId: String?) {
        guard !query.isEmpty else {
            closeFind(sessionId: sessionId)
            isFinding = true
            return
        }
        findTask?.cancel()
        findTask = Task { [weak self, client] in
            guard let result = await client?.browserPaneFind(query: query, direction: direction, sessionId: sessionId),
                  let self, !Task.isCancelled else { return }
            self.findCount = result.success ? result.count : 0
            self.findCurrent = result.success ? result.current : 0
        }
    }

    func closeFind(sessionId: String?) {
        findTask?.cancel()
        isFinding = false
        findCount = 0
        findCurrent = 0
        Task { [client] in _ = await client?.browserPaneFind(query: "", direction: "clear", sessionId: sessionId) }
    }

    func suggest(_ query: String, sessionId: String?) {
        suggestTask?.cancel()
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            clearSuggestions()
            return
        }
        suggestTask = Task { [weak self, client] in
            try? await Task.sleep(for: Self.suggestDebounce)
            guard !Task.isCancelled,
                  let list = await client?.browserPaneSuggest(query: trimmed, sessionId: sessionId),
                  let self, !Task.isCancelled else { return }
            self.suggestions = list
            self.suggestionIndex = -1
        }
    }

    func clearSuggestions() {
        suggestTask?.cancel()
        if !suggestions.isEmpty { suggestions = [] }
        suggestionIndex = -1
    }

    func moveSuggestion(by step: Int) {
        suggestionIndex = BrowserSuggestionSelection.moved(suggestionIndex, by: step, count: suggestions.count)
    }

    func setZoom(_ level: Double, sessionId: String?) {
        Task { [weak self, client] in
            guard let result = await client?.browserPaneZoom(level: level, sessionId: sessionId),
                  !result.success, let reason = result.reason else { return }
            self?.report(reason)
        }
    }

    func stop(sessionId: String?) {
        Task { [weak self, client] in
            guard let result = await client?.browserPaneStop(sessionId: sessionId),
                  !result.success, let reason = result.reason else { return }
            self?.report(reason)
        }
    }

    /// A chat switch or a closed page ends find and suggestions.
    func reset() {
        findTask?.cancel()
        isFinding = false
        findCount = 0
        findCurrent = 0
        clearSuggestions()
    }

    func cancelPendingWork() {
        suggestTask?.cancel()
        findTask?.cancel()
    }
}
