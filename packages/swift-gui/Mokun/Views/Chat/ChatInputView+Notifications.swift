// Chat/ChatInputView+Notifications.swift
// What reaches the composer from elsewhere in the app: stop / prefill / edit /
// send / drop notifications and the Code-tab hand-off, extracted from ChatInputView.swift.

import SwiftUI

extension ChatInputView {
    func handleComposerAppear() {
        showDisplayedChat()
        viewModel.applySurfaceMode(appState.surfaceMode)
        adoptComposerReferences()
        adoptCodeHandoff()
        adoptOnboardingPrefill()
        viewModel.fileSource = apiService
        viewModel.openPage = { appState.presentCustomize($0) }
        refreshComposerCommands()
        refreshComposerPlaceholder()
        loadThinkingMode()
        applySessionPinsFromRuntime()
        loadChatMcpServers()
        loadComposerSkills()
    }

    func applyChatInputNotifications<V: View>(_ view: V) -> some View {
        view
            .onReceive(NotificationCenter.default.publisher(for: .mokunStopGeneration)) { _ in
                guard isGenerating else { return }
                stopGeneration()
            }
            .onReceive(NotificationCenter.default.publisher(for: .mokunPrefillChatComposer), perform: handlePrefillComposer)
            .onReceive(NotificationCenter.default.publisher(for: .mokunBeginEditUserMessage), perform: handleBeginEditUserMessage)
            .onReceive(NotificationCenter.default.publisher(for: .mokunPickWorkingFolder)) { _ in pickWorkingFolder() }
            .onReceive(NotificationCenter.default.publisher(for: .mokunAttachDroppedContent)) { note in
                guard let imported = note.object as? AttachmentImport else { return }
                ingestAttachmentImport(imported)
            }
            .onChange(of: referenceInbox.revision) { _, _ in adoptComposerReferences() }
            .onChange(of: ComposerUnsentInbox.shared.revision) { _, _ in
                composer.takeUnsent()
                composer.dropWithdrawn()
            }
            .onChange(of: unconfirmedMessageArrived, initial: true) { _, arrived in
                if arrived { composer.confirmArrival() }
            }
    }

    /// The chat that got no answer for its first message shows that message after all. The transcript is
    /// read only while such a message waits.
    var unconfirmedMessageArrived: Bool {
        guard composer.awaitsConfirmation, let state = apiService.currentState, state.sessionId == composer.sessionId else {
            return false
        }
        return composer.holdsArrival(in: state.messages)
    }

    /// The folder a running code runtime serves (nil while it (re)starts).
    var codeRuntimeFolder: URL? {
        runtimeManager.state == .running && runtimeManager.surfaceMode == .code ? runtimeManager.currentWorkspace : nil
    }

    /// "Have it built as an app": the hand-off prompt becomes this composer's
    /// draft on the Code tab once its runtime runs in the chosen folder — the
    /// user reads it and sends.
    func adoptCodeHandoff() {
        guard let text = designStore?.takeCodeComposerPrefill(
            surface: appState.surfaceMode, codeRuntimeFolder: codeRuntimeFolder
        ) else { return }
        // A draft already in this composer stays; the prompt follows it.
        composer.endEdit()
        viewModel.inputText = DesignCodePrefill.merged(text, into: viewModel.inputText)
    }

    /// A starter prompt chosen in onboarding becomes this composer's draft once
    /// the composer exists; it is read, not sent. A first message that could not
    /// be sent comes back the same way, with its files, to its own chat only.
    func adoptOnboardingPrefill() {
        composer.takeUnsent()
        guard let text = appState.pendingComposerPrefill, !text.isEmpty else { return }
        appState.pendingComposerPrefill = nil
        composer.endEdit()
        viewModel.inputText = text
        NotificationCenter.default.post(name: .mokunFocusChatComposer, object: nil)
    }

    /// Hands this composer to the chat view's relay so views in the same chat
    /// column can send or prefill without a global broadcast.
    func registerComposerCommands() {
        guard let composerCommands else { return }
        composerCommands.sendHandler = { text in sendMessage(directText: text) }
        composerCommands.prefillHandler = { text in applyPrefill(text, append: false) }
        composerCommands.attachHandler = { urls in ingestAttachmentImport(ChatAttachmentSupport.importFileURLs(urls)) }
        composerCommands.pickFileHandler = { showingFilePicker = true }
    }

    func handlePrefillComposer(_ note: Notification) {
        guard let text = note.userInfo?["text"] as? String else { return }
        applyPrefill(text, append: note.userInfo?["append"] as? Bool == true)
    }

    func applyPrefill(_ text: String, append: Bool) {
        guard !text.isEmpty else { return }
        if append, !viewModel.inputText.isEmpty {
            // Explorer "Mention in chat" adds to the draft instead of replacing it.
            let separator = viewModel.inputText.hasSuffix(" ") || viewModel.inputText.hasSuffix("\n") ? "" : " "
            viewModel.inputText += separator + text
        } else {
            composer.endEdit()
            viewModel.inputText = text
        }
        appState.dismissModal()
    }

    func handleBeginEditUserMessage(_ note: Notification) {
        guard let messageId = note.userInfo?["messageId"] as? String,
              let text = note.userInfo?["text"] as? String else { return }
        guard !(apiService.currentState?.generating ?? false) else {
            appState.showToast(String(localized: "Stop generation before editing a message"), isError: true)
            return
        }
        composer.beginEdit(messageId, text: text)
        appState.dismissModal()
    }
}
