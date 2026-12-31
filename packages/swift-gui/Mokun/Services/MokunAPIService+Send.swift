import Foundation

extension MokunAPIService {
    /// `attachments` is the kind-agnostic id list from `attach` — send exactly
    /// the composer's own ids; the runtime no longer sweeps in pending ones.
    ///
    /// `comments` are written below `text` by the runtime.
    ///
    /// Each user send carries a fresh `clientMessageId`; the runtime admits an
    /// id once, so a transport failure (timeout, dropped connection) is retried
    /// once with the same id — never a second message.
    func sendMessage(
        _ text: String,
        attachments: [String]? = nil,
        commandHint: ComposerCommandHint? = nil,
        chatMcpServers: [String]? = nil,
        goal: Bool = false,
        comments: [ChangeComment] = [],
        sessionId: String? = nil
    ) async throws -> SendMessageResult {
        let session = sessionId ?? displayedSessionId ?? ""
        let written = ([text] + comments.map(\.text)).joined(separator: "\n")
        let clientMessageId = unknownSends.id(for: written, session: session)
        var params: [String: Any] = ["text": text, "clientMessageId": clientMessageId]
        if !comments.isEmpty { params["codeComments"] = comments.map(\.payload) }
        if let attachments, !attachments.isEmpty { params["attachments"] = attachments }
        if let commandHint {
            params["commandHint"] = commandHint.payload
        }
        if let chatMcpServers {
            params["chatMcpServers"] = chatMcpServers
        }
        if goal {
            params["goal"] = true
        }
        do {
            let result: SendMessageResult
            do {
                result = SendMessageResult.parse(
                    try await performActionRaw(method: "sendMessage", params: params, sessionId: sessionId)
                )
            } catch let error as URLError where Self.isRetryableSendFailure(error) {
                result = SendMessageResult.parse(
                    try await performActionRaw(method: "sendMessage", params: params, sessionId: sessionId)
                )
            }
            unknownSends.settle(session: session)
            return result
        } catch {
            if APIError.isOutcomeUnknown(error) {
                unknownSends.remember(id: clientMessageId, text: written, session: session)
            } else {
                unknownSends.settle(session: session)
            }
            throw error
        }
    }

    /// Bound to the chat on screen now: an edit can end because the user opens another one.
    func holdQueuedMessage(id: String) -> @MainActor () -> Void {
        let chat = displayedSessionId
        let mark = { @MainActor (editing: Bool) in
            _ = try? await self.performAction(
                method: "updateComposerQueue", params: ["id": id, "editing": editing], sessionId: chat
            )
        }
        let held = Task { await mark(true) }
        return { Task { await held.value; await mark(false) } }
    }

    /// The send may or may not have reached the runtime — safe to repeat
    /// only because the runtime dedups on `clientMessageId`.
    nonisolated static func isRetryableSendFailure(_ error: URLError) -> Bool {
        [.timedOut, .networkConnectionLost].contains(error.code)
    }
}
