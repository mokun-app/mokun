// Chat/ChatInputView+Start.swift
// The composer on a start page (`ComposerStartTarget`): what it holds goes to the page's one new-chat path
// instead of into the displayed chat.

import SwiftUI

extension ChatInputView {
    /// A start page has no chat, so a chat's own skills and MCP pins are not offered.
    func startless<Element>(_ items: [Element]) -> [Element] {
        composerStart == nil ? items : []
    }

    /// The start page's bar: the picked model, else the app default; no chat's context window.
    var draftStatus: ComposerStatus {
        ComposerStatus(draftModel: viewModel.draftModel?.model ?? apiService.cachedSettings?.defaultModel ?? "")
    }

    /// The thinking levels of the displayed chat's model, until another model is picked (then unknown).
    var thinkingCapabilities: ChatThinkingCapabilities {
        if composerStart != nil, viewModel.draftModel != nil { return .unknown }
        return apiService.chromeState?.chatThinkingCapabilities ?? .unknown
    }

    func startCanSend(_ target: ComposerStartTarget) -> Bool {
        guard target.disabledReason == nil, !target.isBusy else { return false }
        let hasText = !viewModel.inputText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        return hasText || !pendingAttachments.isEmpty
    }

    /// Clears the composer, hands text and files to `target.start`, and puts both back when it did not start.
    func startChat(_ target: ComposerStartTarget) {
        guard canSend else { return }
        if lacksModel { return chooseModel() }
        let text = viewModel.inputText.trimmingCharacters(in: .whitespacesAndNewlines)
        let saved = (text: viewModel.inputText, attachments: pendingAttachments)
        let request = ComposerStartRequest(
            text: text,
            attachments: pendingAttachments.map {
                ComposerStagedAttachment(path: $0.sourcePath, label: $0.label, ownedTemporaryFile: $0.ownedTemporaryFile)
            },
            model: viewModel.draftModel,
            thinkingMode: viewModel.draftThinking,
            commandHint: ChatInputDraftBuilder.build(
                inputText: text, attachments: [], commands: viewModel.availableComposerCommands
            ).commandHint,
            worktreeBranch: pickedWorktreeBranch
        )
        viewModel.inputText = ""
        viewModel.attachError = nil
        dismissAutocomplete()
        dismissCommandPalette()
        pendingAttachments = []
        Task {
            if await !target.start(request) {
                let restored = ChatInputDraftBuilder.restoredComposer(
                    savedText: saved.text, currentText: viewModel.inputText,
                    savedAttachments: saved.attachments, currentAttachments: pendingAttachments
                )
                viewModel.inputText = restored.text
                pendingAttachments = restored.attachments
            }
        }
    }
}
