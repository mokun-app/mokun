// Chat/ChatInputView+Send.swift
// Sending, queueing and stopping from the composer, extracted from ChatInputView.swift.

import SwiftUI

extension ChatInputView {
    // MARK: - Send

    /// Esc in the field ends the nearest thing it can: a palette without a match, an edit, then the run.
    /// While a question waits, Esc is the question's.
    var escapeAction: (() -> Void)? {
        if viewModel.saysNoCommandMatches { return viewModel.dismissCommandPalette }
        if editingMessageId != nil { return { composer.endEdit() } }
        let chrome = apiService.chromeState
        guard isGenerating, !isStoppingLocally, chrome?.pendingPermission == nil, chrome?.pendingUserInput == nil else { return nil }
        return stopGeneration
    }

    func stopGeneration() {
        isStoppingLocally = true
        Task {
            do {
                let stopped = try await apiService.cancelGeneration()
                if !stopped {
                    isStoppingLocally = false
                    appState.showToast(String(localized: "Nothing to stop — the run already finished."), isError: false)
                }
            } catch {
                await MainActor.run {
                    isStoppingLocally = false
                    appState.showToast(String(localized: "Could not stop generation — \(error.localizedDescription)"), isError: true)
                }
            }
        }
    }

    /// `@handle …`: the runtime starts the run chat, takes the composer's attachments along and saves the
    /// "started" notice into this chat. Only the call itself shows as "Starting…".
    func startAgent(_ call: AgentMention.Call) {
        // An upload still running has no id yet; starting now would leave that file behind.
        guard pendingAttachments.allSatisfy({ $0.ipcId != nil }) else { return }
        let saved = viewModel.inputText
        let savedAttachments = pendingAttachments
        let sessionId = apiService.displayedSessionId
        let projectId = appState.surfaceMode.capabilities.showsChatProjects ? chatProjects?.activeProjectId : nil
        viewModel.inputText = ""
        dismissAutocomplete()
        dismissCommandPalette()
        pendingAttachments = []
        refreshComposerPlaceholder()
        appState.setStartingAgent(viewModel.starting(call), in: sessionId)
        weak let background = agentsBackground
        Task {
            defer { appState.setStartingAgent(nil, in: sessionId) }
            do {
                _ = try await viewModel.startMention(
                    call,
                    projectId: projectId,
                    attachments: savedAttachments.compactMap(\.ipcId),
                    fromSessionId: sessionId,
                    api: apiService,
                    chatRuntime: { background?.agentActions() }
                )
            } catch {
                composer.giveBack(
                    to: sessionId, text: saved, attachments: savedAttachments, editingMessageId: nil, error: nil
                )
                appState.showToast(String(localized: "Could not start @\(call.name) — \(error.localizedDescription)"), isError: true)
            }
        }
    }

    func sendMessage() { sendMessage(directText: nil) }

    /// The picked element of the Design tab travels with this message: it is admitted first, then the
    /// message goes out with it as one more attachment. A refusal keeps the draft and says why.
    private func admitReferenceThenSend(_ reference: DesignChatReference) {
        guard !isAdmittingReference, let designStore else { return }
        isAdmittingReference = true
        viewModel.attachError = nil
        let sessionId = apiService.displayedSessionId
        Task {
            let outcome = await designStore.select.admitChatReference(page: reference.page, sessionId: reference.sessionId)
            isAdmittingReference = false
            // Another chat has the field by now: its draft is not the message this element was for.
            guard apiService.displayedSessionId == sessionId else {
                if case .attached(let attachment) = outcome { _ = try? await apiService.detach(id: attachment.id) }
                return
            }
            switch outcome {
            case .attached(let attachment):
                appendReference(attachment)
            case .rejected(_, let reason):
                viewModel.attachError = reason
                return
            case nil:
                break
            }
            sendMessage(directText: nil)
        }
    }

    /// `directText` sends that text as its own message (a follow-up chip); the draft, attachments and edit state stay.
    func sendMessage(directText: String?) {
        if directText == nil, viewModel.openTypedPage() { return }
        if let composerStart {
            // A follow-up chip belongs to an open chat; a start page has none.
            if directText == nil { startChat(composerStart) }
            return
        }
        let isDirect = directText != nil
        if !isDirect, canSend, !isAdmittingReference, editingMessageId == nil, let reference = designChatReference {
            return admitReferenceThenSend(reference)
        }
        let draft = ChatInputDraftBuilder.build(
            inputText: directText ?? viewModel.inputText,
            attachments: isDirect ? [] : pendingAttachments,
            commands: viewModel.availableComposerCommands
        )
        guard isDirect ? (draft.canSend && apiService.isConnected) : canSend else { return }
        if lacksModel { return chooseModel() }
        // `@handle …` calls an agent instead of writing to this chat.
        if !isDirect, editingMessageId == nil, let call = viewModel.agentCall {
            startAgent(call)
            return
        }
        if !isDirect { composer.forgetUnconfirmed() }
        // Snapshot state before clearing so we can restore on failure.
        let savedText = viewModel.inputText
        let savedAttachments = pendingAttachments
        let savedState = apiService.currentState
        if let snapshot = apiService.stateSnapshot,
           let finished = ComposerPlanVisibility.dismissalOnSend(
               sessionId: snapshot.sessionId, todos: snapshot.todos
           ) {
            dismissedPlan = finished
        }
        // The chat on screen at click time owns the send, even if focus moves
        // before the request leaves (Parallel Sessions L12).
        let sessionId = apiService.displayedSessionId
        let keptEditingId = editingMessageId
        let editingId = isDirect ? nil : keptEditingId
        let willQueue = isGenerating && editingId == nil
        composer.noteSend(queued: willQueue)
        // Snapshot composer MCP pins before any session-id / diagnostics
        // onChange can run. The displayed chat getting its first live id used
        // to wipe pins, then this Task sent `[]` and the runtime unloaded them.
        let mcpServers: [String]? = appState.surfaceMode.capabilities.showsComposerSkillsAndMcp
            ? Array(viewModel.chatMcpServers).sorted()
            : nil
        viewModel.rememberComposerMcpPins(for: apiService.displayedSessionId)
        let worktreeBranch = pickedWorktreeBranch
        let comments = isDirect || changeComments.isEmpty ? [] : changes?.takeComments(in: sessionId) ?? []

        if !isDirect {
            withAnimation(MokunMotion.send) {
                // Sending an edit gives the field back to the draft it was borrowed from.
                if editingId != nil { composer.endEdit() } else { viewModel.inputText = "" }
                dismissAutocomplete()
                dismissCommandPalette()
                pendingAttachments = []
            }
        }
        viewModel.attachError = nil

        // Don't optimistically mutate when queueing a follow-up or editing mid-thread —
        // the runtime owns those transcript rewrites, and writes the comments into the message.
        if !willQueue, editingId == nil, comments.isEmpty, apiService.currentState != nil {
            viewModel.applyOptimisticUserMessage(draft, to: apiService)
        }
        refreshComposerPlaceholder()

        Task {
            do {
                if let worktreeBranch, let sessionId {
                    try await apiService.startSessionWorktree(sessionId: sessionId, branch: worktreeBranch)
                }
                let result: MokunAPIService.SendMessageResult
                if let editingId {
                    result = try await apiService.editUserMessage(
                        messageId: editingId,
                        text: draft.text,
                        attachments: draft.attachmentsForRequest,
                        commandHint: draft.commandHint,
                        chatMcpServers: mcpServers,
                        sessionId: sessionId
                    )
                } else {
                    result = try await apiService.sendMessage(
                        draft.text,
                        attachments: draft.attachmentsForRequest,
                        commandHint: draft.commandHint,
                        chatMcpServers: mcpServers,
                        comments: comments,
                        sessionId: sessionId
                    )
                }
                if !result.success { changes?.giveBack(comments, to: sessionId) }
                if !result.success, let remedy = result.remedy {
                    // No model or provider: the draft stays and the place that fixes it opens, no error.
                    await MainActor.run {
                        // A follow-up chip never took the draft, so there is none to put back.
                        if isDirect {
                            rollbackOptimisticRow(to: savedState, sessionId: sessionId)
                        } else {
                            restoreFailedSend(
                                text: savedText, attachments: savedAttachments, editingId: keptEditingId,
                                savedState: savedState, sessionId: sessionId, message: nil
                            )
                        }
                        remedy.perform(in: appState)
                    }
                } else if !result.success {
                    // attachment_missing / attachment_message_limit / busy edit:
                    // restore the draft and show the runtime's own reason.
                    await MainActor.run {
                        let message = result.reason ?? String(localized: "Send failed")
                        toastIfElsewhere(message, sessionId: sessionId)
                        if isDirect {
                            showSendError(message, sessionId: sessionId)
                            rollbackOptimisticRow(to: savedState, sessionId: sessionId)
                        } else {
                            restoreFailedSend(
                                text: savedText, attachments: savedAttachments, editingId: keptEditingId,
                                savedState: savedState, sessionId: sessionId, missingIds: result.missing, message: message
                            )
                        }
                    }
                }
            } catch {
                await MainActor.run {
                    if ChatSendFailure.classify(error) == .outcomeUnknown {
                        // The runtime may have admitted the message: keep the optimistic row and the cleared composer
                        // instead of offering a second send of the same text; the next state push settles it.
                        let message = String(localized: "No answer from the runtime. The message may still arrive; check the chat before sending it again.")
                        toastIfElsewhere(message, sessionId: sessionId)
                        showSendError(message, sessionId: sessionId)
                        return
                    }
                    changes?.giveBack(comments, to: sessionId)
                    let message = String(localized: "Failed to send — \(error.localizedDescription)")
                    toastIfElsewhere(message, sessionId: sessionId)
                    if isDirect {
                        showSendError(message, sessionId: sessionId)
                        rollbackOptimisticRow(to: savedState, sessionId: sessionId)
                    } else {
                        restoreFailedSend(
                            text: savedText, attachments: savedAttachments, editingId: keptEditingId,
                            savedState: savedState, sessionId: sessionId, message: message
                        )
                    }
                }
            }
        }
    }

    /// A failure waits in its own chat's composer; while another chat is shown, a toast says it happened.
    private func toastIfElsewhere(_ message: String, sessionId: String?) {
        guard !composer.holds(sessionId) else { return }
        appState.showToast(message, isError: true)
    }
}
