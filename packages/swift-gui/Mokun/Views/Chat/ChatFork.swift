import SwiftUI

/// Opens a copy of the shown chat that ends at one of its messages.
@MainActor
enum ChatFork {
    static func start(at messageId: String, apiService: MokunAPIService, appState: MokunAppState) {
        Task {
            do {
                let fork = try await apiService.forkSession(messageId: messageId, sessionId: apiService.displayedSessionId)
                if let draft = fork.draft {
                    ComposerUnsentInbox.shared.leave(for: fork.sessionId, text: draft, uploaded: [])
                }
                appState.selectedSessionId = fork.sessionId
                appState.dismissModal()
                if fork.leavesFilesOut {
                    appState.showToast(String(localized: "The message\u{2019}s files stay in the old chat. Attach them again if you need them."), isError: false)
                }
            } catch {
                appState.showToast(String(localized: "Could not fork chat \u{2014} \(error.localizedDescription)"), isError: true)
            }
        }
    }
}

extension MokunAPIService {
    struct ForkedChat {
        let sessionId: String
        /// The text of the message the fork begins at, to change and send.
        let draft: String?
        let leavesFilesOut: Bool
    }

    /// From an answer: a copy through it. From a user message: a copy up to it.
    func forkSession(messageId: String, sessionId: String? = nil) async throws -> ForkedChat {
        var params: [String: Any] = ["messageId": messageId]
        if let sessionId { params["sessionId"] = sessionId }
        guard let result = try await performActionRaw(method: "forkSession", params: params) as? [String: Any],
              let nextId = result["sessionId"] as? String else {
            throw APIError.decodingError
        }
        return ForkedChat(
            sessionId: nextId,
            draft: result["draft"] as? String,
            leavesFilesOut: (result["filesLeftOut"] as? Int ?? 0) > 0
        )
    }
}
