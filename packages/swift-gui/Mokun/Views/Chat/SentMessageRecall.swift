import Foundation
import MokunGUIKit

/// Steps through the chat's sent messages with the arrow keys, for as long as the field holds exactly
/// what the last step put there.
struct SentMessageRecall {
    struct Sent: Equatable {
        let id: String
        let text: String
        /// The chat holds only the beginning of the text.
        var isPreview = false
    }

    enum Step { case older, newer }

    /// Counted from the newest message.
    private var position: Int?
    private var shown = ""

    func holds(_ field: String) -> Bool { position != nil && field == shown }

    /// The message to show now, an empty one past the newest; nil leaves the key to the field.
    mutating func step(_ step: Step, field: String, sent: [Sent]) -> Sent? {
        let current = holds(field) ? position : nil
        guard current != nil || (field.isEmpty && step == .older), !sent.isEmpty else { return nil }
        let next = switch step {
        case .older: min((current ?? -1) + 1, sent.count - 1)
        case .newer: min(current ?? 0, sent.count) - 1
        }
        guard next >= 0 else {
            position = nil
            return Sent(id: "", text: "")
        }
        position = next
        shown = sent[next].text
        return sent[next]
    }

    /// The whole text of the message shown by its beginning.
    mutating func complete(_ text: String) { shown = text }

    /// Newest first; a message sent twice in a row counts once.
    static func sent(in messages: [StoreMessage]) -> [Sent] {
        var sent: [Sent] = []
        for message in messages.reversed() where message.role == .user && message.audience != .control && message.fromSession == nil {
            let text = message.text.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !text.isEmpty, text != sent.last?.text else { continue }
            sent.append(Sent(id: message.id, text: text, isPreview: message.textDeferred == true))
        }
        return sent
    }
}

extension ChatInputView {
    /// Whether the arrow key brought a sent message, or the empty field again.
    func recallSentMessage(_ step: SentMessageRecall.Step) -> Bool {
        guard composerStart == nil, editingMessageId == nil,
              let state = apiService.currentState, state.sessionId == composer.sessionId,
              state.pendingPermission == nil, state.pendingUserInput == nil,
              let message = viewModel.recall.step(
                step, field: viewModel.inputText, sent: SentMessageRecall.sent(in: state.messages)
              ) else { return false }
        viewModel.inputText = message.text
        if message.isPreview, let chat = composer.sessionId { completeRecalled(message, chat: chat) }
        return true
    }

    private func completeRecalled(_ message: SentMessageRecall.Sent, chat: String) {
        Task {
            guard let full = try? await apiService.fetchFullMessageText(sessionId: chat, messageId: message.id),
                  composer.sessionId == chat, viewModel.recall.holds(viewModel.inputText),
                  viewModel.inputText == message.text else { return }
            let text = full.trimmingCharacters(in: .whitespacesAndNewlines)
            viewModel.recall.complete(text)
            viewModel.inputText = text
        }
    }
}
