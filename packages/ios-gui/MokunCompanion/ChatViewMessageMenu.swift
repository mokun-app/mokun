import MokunGUIKit
import SwiftUI

extension ChatView {
    /// Long-press menu on a message: copy always, then what the runtime offers on the row.
    @ViewBuilder
    func messageMenu(_ message: ChatMessage) -> some View {
        Button { copyMessage(message) } label: {
            Label("Copy", systemImage: "doc.on.doc")
        }
        if message.offers("regenerate", generating: isGenerating) {
            Button {
                Haptics.tap()
                Task { await api.regenerateLast() }
            } label: {
                Label("Regenerate response", systemImage: "arrow.clockwise")
            }
        }
        if message.offers("edit", generating: isGenerating) {
            Button {
                Task {
                    guard let text = await fullText.actionText(for: message) else {
                        Haptics.warning()
                        composerNotice = String(localized: "The full message could not be loaded.")
                        return
                    }
                    let edit = PendingMessageEdit(messageId: message.id, text: text)
                    if ComposerTextMerge.editReplacesDraft(composerText, editing: editingMessageId != nil) {
                        Haptics.warning()
                        pendingEdit = edit
                    } else {
                        beginEdit(edit)
                    }
                }
            } label: {
                Label("Edit", systemImage: "pencil")
            }
        }
        if message.offers("rewind", generating: isGenerating), let runId = message.checkpointRunId {
            Button(role: .destructive) {
                Haptics.warning()
                pendingRewind = runId
            } label: {
                Label("Restore to here", systemImage: "arrow.uturn.backward")
            }
        }
    }

    /// Per-file undo on a turn's files-changed card: needs the checkpoint run of the user message that
    /// started the turn, and an idle chat (the runtime refuses while a run writes).
    func revertAction(for message: ChatMessage, in snapshot: TranscriptSnapshot) -> ((TurnFilesChangedFile) -> Void)? {
        guard !isGenerating, let runId = snapshot.revertRunId(for: message) else { return nil }
        return { file in pendingRevert = FileRevert(runId: runId, path: file.path, displayName: file.displayName) }
    }

    func copyMessage(_ message: ChatMessage) {
        Task {
            guard let text = await fullText.actionText(for: message) else {
                Haptics.warning()
                composerNotice = String(localized: "The full message could not be loaded.")
                return
            }
            Haptics.success()
            UIPasteboard.general.string = text
        }
    }

    func beginEdit(_ edit: PendingMessageEdit) {
        Haptics.selection()
        composerText = edit.text
        editingMessageId = edit.messageId
        pendingEdit = nil
    }

    /// The icon row under a finished answer; nil on every other row.
    func messageActions(_ message: ChatMessage) -> MessageActions? {
        guard message.role == "assistant" else { return nil }
        return MessageActions(
            copy: { copyMessage(message) },
            speak: {
                Task {
                    guard let text = await fullText.actionText(for: message) else { return }
                    speech.toggleReadAloud(messageId: message.id, text: text, api: api, sessionId: session.id)
                }
            },
            isSpeaking: speech.speakingId == message.id,
            regenerate: message.offers("regenerate", generating: isGenerating) ? { Task { await api.regenerateLast() } } : nil)
    }
}
