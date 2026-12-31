import Foundation
import Observation

/// A message its new chat could not send, or that a fork begins at, waiting for the composer that holds that chat.
@MainActor
@Observable
final class ComposerUnsentInbox {
    static let shared = ComposerUnsentInbox()

    struct Message {
        var text: String
        var attachments: [PendingAttachment]
        /// The send got no answer: the runtime may hold the message already.
        var mayHaveArrived = false
        /// The worktree the chat was to start in and did not get; a second send asks for it again.
        var worktreeBranch: String?
    }

    /// Bumps whenever a message waits; a composer already on that chat takes it on change.
    private(set) var revision = 0
    @ObservationIgnored private var waiting: [String: Message] = [:]

    /// `uploaded` are the files the chat already took; those the runtime reports as gone are left out.
    func leave(
        for chat: String, text: String, uploaded: [StoreAttachment], missingIds: [String] = [],
        mayHaveArrived: Bool = false, worktreeBranch: String? = nil
    ) {
        let chips = uploaded.map { summary in
            var chip = PendingAttachment(
                sourcePath: summary.originalPath ?? "", thumbnail: nil, label: summary.label, kind: .document
            )
            chip.confirm(summary)
            return chip
        }
        waiting[chat] = Message(
            text: text,
            attachments: ChatInputDraftBuilder.restorableAttachments(chips, missingIds: missingIds),
            mayHaveArrived: mayHaveArrived,
            worktreeBranch: worktreeBranch
        )
        revision += 1
    }

    /// Handed over once.
    func take(for chat: String) -> Message? {
        waiting.removeValue(forKey: chat)
    }
}
