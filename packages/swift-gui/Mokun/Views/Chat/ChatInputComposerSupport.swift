// Chat/ChatInputComposerSupport.swift
// Working folder, approval mode, slash-command palette, autocomplete and
// placeholder helpers extracted from ChatInputView.swift.

import SwiftUI
import AppKit

/// What the message field does with keys that are not text; nil leaves the key to the system (Esc) or the focus order (Shift+Tab).
struct ComposerFieldKeys {
    var escape: (() -> Void)?
    var backTab: (() -> Void)?
    /// A question waits over the empty message: Return and the digits are its shortcuts, not text.
    var answersQuestion = false

    /// True when `event` was one of these keys. AppKit offers a plain key to the shortcuts on screen only after
    /// the field had it, so the field hands a question's key over itself.
    @MainActor
    func takes(_ event: NSEvent, in field: NSTextView) -> Bool {
        guard !field.hasMarkedText() else { return false }
        let backTabbed = event.keyCode == 48 && event.modifierFlags.contains(.shift)
        if let act = event.keyCode == 53 ? escape : backTabbed ? backTab : nil {
            act()
            return true
        }
        if let step = TranscriptScrollStep(event, fieldIsEmpty: field.string.isEmpty) {
            step.request(in: field.window)
            return true
        }
        return answersQuestion && field.string.isEmpty && Self.answers(event)
            && field.window?.performKeyEquivalent(with: event) == true
    }

    /// The keys a question over the message takes. Its letters stay text: a follow-up may start with one.
    private static func answers(_ event: NSEvent) -> Bool {
        event.modifierFlags.isDisjoint(with: [.shift, .control, .option, .command])
            && !event.isARepeat
            && (event.keyCode == 36 || UserInputOptionList.digits.contains(event.characters ?? ""))
    }
}

extension ChatInputView {
    func attachWorkingFolder(_ url: URL) {
        let accessed = url.startAccessingSecurityScopedResource()
        let path = url.path
        let sessionId = apiService.displayedSessionId
        Task {
            defer { if accessed { url.stopAccessingSecurityScopedResource() } }
            guard await folderConfirm.confirm(path: path, planner: apiService) else { return }
            // The folder belongs to the chat the user chose it for, not to whichever is on screen after the sheet.
            guard apiService.displayedSessionId == sessionId else {
                appState.showToast(String(localized: "The chat changed — choose the folder again."), isError: true)
                return
            }
            do {
                let result = try await apiService.setChatWorkingFolder(path: path, sessionId: sessionId)
                if !result.success {
                    await MainActor.run {
                        appState.showToast(
                            result.error ?? String(localized: "Could not set working folder"),
                            isError: true
                        )
                    }
                }
            } catch {
                await MainActor.run {
                    appState.showToast(
                        String(localized: "Could not set working folder — \(error.localizedDescription)"),
                        isError: true
                    )
                }
            }
        }
    }

    func pickWorkingFolder() {
        if let composerStart {
            composerStart.chooseFolder?()
            return
        }
        guard let url = MokunFolderPicker.choose(
            message: String(localized: "Choose a folder Mokun can read and write in this chat"),
            prompt: String(localized: "Open", comment: "Folder picker: confirm button")
        ) else { return }
        attachWorkingFolder(url)
    }

    // Attachment import / attach / detach: ChatInputAttachmentFlow.swift

    // MARK: - Approval mode

    var displayedApprovalMode: ApprovalMode {
        approvalModel.displayedMode(runtime: apiService.chromeState?.approvalMode ?? .runtimeDefault)
    }

    /// Where a chat may hold a working folder, the mode exists only once one is attached.
    var showsApprovalMode: Bool {
        !appState.surfaceMode.capabilities.showsWorkingFolder
            || (composerStart == nil && apiService.scope?.workingFolder?.isEmpty == false)
    }

    var fieldKeys: ComposerFieldKeys {
        let chrome = apiService.chromeState
        let asks = chrome?.pendingPermission != nil || chrome?.pendingUserInput != nil
        // A finished plan shows its approval in the transcript; without one on screen Return finds no taker.
        let mayHoldPlan = chrome?.approvalMode == .plan && chrome?.generating == false
        let waits = composerStart == nil && (asks || mayHoldPlan)
        return ComposerFieldKeys(
            escape: escapeAction, backTab: backTabAction,
            answersQuestion: waits && viewModel.inputText.isEmpty && pendingAttachments.isEmpty && changeComments.isEmpty)
    }

    /// Shift+Tab in the field; without a mode it keeps its place in the focus order.
    var backTabAction: (() -> Void)? {
        guard showsApprovalMode else { return nil }
        return { setApprovalMode(displayedApprovalMode.next) }
    }

    func setApprovalMode(_ mode: ApprovalMode) {
        // The chat on screen at click time owns the change (Parallel Sessions L12).
        let sessionId = apiService.displayedSessionId
        let runtime = apiService.chromeState?.approvalMode ?? .runtimeDefault
        Task {
            if let error = await approvalModel.select(
                mode, runtime: runtime, client: apiService, sessionId: sessionId
            ) {
                appState.showToast(error, isError: true)
            }
        }
    }

    func applyApprovalModeObservers<V: View>(_ view: V) -> some View {
        view
            .onChange(of: apiService.chromeState?.approvalMode) { _, mode in
                approvalModel.reconcile(runtime: mode ?? .runtimeDefault)
            }
            .onChange(of: apiService.displayedSessionId) { _, _ in
                approvalModel.reset()
            }
    }

    // MARK: - Autocomplete

    func refreshComposerCommands() {
        let token = viewModel.beginComposerRefresh()
        Task {
            guard apiService.isConnected else { return }
            let commands = try? await apiService.listComposerCommands()
            let agents = try? await apiService.listAgents()
            await MainActor.run {
                viewModel.finishComposerRefresh(token, commands: commands, agents: agents, surfaceMode: appState.surfaceMode)
            }
        }
    }

    func handleTextChange(_ text: String, previous: String) {
        let animated = ComposerTextChangeMotion.animates(
            previous: previous,
            text: text,
            popupOpen: viewModel.showCommandPalette || viewModel.showAutocomplete || viewModel.showAgentPalette
        )
        if animated {
            withAnimation(MokunMotion.quick) { viewModel.handleTextChange(text) }
        } else {
            viewModel.handleTextChange(text)
        }
    }

    var activeComposerCommand: ComposerSlashCommand? {
        viewModel.activeComposerCommand
    }

    func handleCommandEvent(_ event: CommandPaletteEvent) {
        if case .slashTyped = event {
            refreshComposerCommands()
        }
        withAnimation(MokunMotion.quick) {
            viewModel.handleCommandEvent(event)
        }
    }

    func acceptCommand(_ command: ComposerSlashCommand) {
        withAnimation(MokunMotion.quick) {
            viewModel.acceptCommand(command)
        }
    }

    func acceptAgent(_ option: AgentMentionOption) {
        withAnimation(MokunMotion.quick) {
            viewModel.acceptAgent(option)
        }
    }

    func removeActiveComposerCommand(_ command: ComposerSlashCommand) {
        viewModel.removeActiveComposerCommand(command)
    }

    func dismissCommandPalette() {
        withAnimation(MokunMotion.quick) {
            viewModel.dismissCommandPalette()
        }
    }

    func handleAutocompleteEvent(_ event: AutocompleteEvent) {
        withAnimation(MokunMotion.quick) {
            viewModel.handleAutocompleteEvent(event)
        }
    }

    func acceptSuggestion(_ s: FileSuggestion) {
        withAnimation(MokunMotion.quick) {
            viewModel.acceptSuggestion(s)
        }
    }

    func dismissAutocomplete() {
        withAnimation(MokunMotion.quick) {
            viewModel.dismissAutocomplete()
        }
    }

    /// The comments on changed lines this chat's next message takes along.
    var changeComments: [ChangeComment] {
        composerStart == nil && editingMessageId == nil ? changes?.comments(in: apiService.displayedSessionId) ?? [] : []
    }

    var inputPlaceholder: String {
        if let composerStart { return composerStart.placeholder }
        if !changeComments.isEmpty { return String(localized: "Add a word, or just send the comments") }
        if isGenerating { return String(localized: "Queue a follow-up…") }
        if let profiled = composerProfile.placeholder { return profiled }
        return composerPlaceholder.isEmpty
            ? viewModel.placeholder(for: appState.surfaceMode)
            : composerPlaceholder
    }

    func refreshComposerPlaceholder() {
        composerPlaceholder = viewModel.whimsicalPlaceholder(
            for: appState.surfaceMode,
            submitTopic: apiService.chromeState?.submitTopic
        )
    }

}

/// Plain prose keystrokes change no composer structure, so they run outside an
/// animated transaction; only the palette, the file popup and the command chip
/// (all keyed on a leading `/`, in the old or the new text) move.
enum ComposerTextChangeMotion {
    static func animates(previous: String, text: String, popupOpen: Bool) -> Bool {
        popupOpen || leadsWithSlash(previous) || leadsWithSlash(text)
    }

    private static func leadsWithSlash(_ text: String) -> Bool {
        for scalar in text.unicodeScalars where !scalar.properties.isWhitespace {
            return scalar == "/"
        }
        return false
    }
}
