import Foundation

struct ChatInputDraft {
    let text: String
    /// Kind-agnostic ids, in chip order — exactly what `sendMessage` carries.
    let attachmentIds: [String]
    let commandHint: ComposerCommandHint?
    /// Image paths / document chips for the optimistic user row, so an
    /// attachment-only send never paints an empty bubble.
    let optimisticImagePaths: [String]
    let optimisticDocuments: [StoreDocumentAttachment]

    var canSend: Bool {
        !text.isEmpty || !attachmentIds.isEmpty
    }

    var attachmentsForRequest: [String]? {
        attachmentIds.isEmpty ? nil : attachmentIds
    }
}

/// The composer when no model is chosen: what the chip says, and where sending leads instead of into a runtime error.
enum ComposerNoModel {
    enum Place: Equatable { case providers, modelPicker }

    /// Derived from the model the composer shows. Nil means the status is not known yet, which is not "no model".
    static func lacksModel(activeModel: String?) -> Bool {
        guard let activeModel else { return false }
        return activeModel.trimmingCharacters(in: .whitespaces).isEmpty
    }

    /// Providers with models to pick open the picker; none at all open Settings › Providers.
    static func place(hasChoices: Bool) -> Place { hasChoices ? .modelPicker : .providers }
}

enum ChatInputDraftBuilder {
    static func build(
        inputText: String,
        attachments: [PendingAttachment],
        commands: [ComposerSlashCommand]
    ) -> ChatInputDraft {
        let text = inputText.trimmingCharacters(in: .whitespacesAndNewlines)
        let confirmed = attachments.filter { $0.ipcId != nil }
        return ChatInputDraft(
            text: text,
            attachmentIds: confirmed.compactMap(\.ipcId),
            commandHint: ComposerSlashCommand.leadingCommand(in: text, commands: commands)?.hint,
            optimisticImagePaths: confirmed.filter { $0.kind == .image }.map(\.displayPath),
            optimisticDocuments: confirmed.filter { $0.kind == .document }.compactMap { attachment in
                guard let id = attachment.ipcId else { return nil }
                return StoreDocumentAttachment(
                    id: id,
                    filename: attachment.label,
                    chars: attachment.summary?.chars,
                    originalPath: attachment.summary?.originalPath,
                    reference: attachment.summary?.reference
                )
            }
        )
    }

    static func canSend(
        inputText: String,
        attachments: [PendingAttachment],
        isConnected: Bool
    ) -> Bool {
        guard isConnected else { return false }
        let trimmed = inputText.trimmingCharacters(in: .whitespacesAndNewlines)
        let hasText = !trimmed.isEmpty
        let hasAttachments = !attachments.isEmpty
        guard hasText || hasAttachments else { return false }
        if hasAttachments {
            return attachments.allSatisfy { $0.ipcId != nil }
        }
        return true
    }

    /// What the composer holds after a failed `@` start: the saved draft goes back only into an empty composer;
    /// anything typed or attached meanwhile stays, with the saved draft ahead of it.
    static func restoredComposer(
        savedText: String,
        currentText: String,
        savedAttachments: [PendingAttachment],
        currentAttachments: [PendingAttachment]
    ) -> (text: String, attachments: [PendingAttachment]) {
        let typed = currentText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "" : currentText
        let text = typed.isEmpty ? savedText : savedText + "\n" + typed
        let kept = Set(savedAttachments.map(\.id))
        return (text, savedAttachments + currentAttachments.filter { !kept.contains($0.id) })
    }

    /// Chips to restore after a failed send. Ids the runtime reported as
    /// expired (`attachment_missing`) are dropped — resending them can only
    /// fail again; the user re-attaches those files.
    static func restorableAttachments(
        _ attachments: [PendingAttachment],
        missingIds: [String]
    ) -> [PendingAttachment] {
        guard !missingIds.isEmpty else { return attachments }
        let missing = Set(missingIds)
        return attachments.filter { attachment in
            guard let id = attachment.ipcId else { return true }
            return !missing.contains(id)
        }
    }
}
