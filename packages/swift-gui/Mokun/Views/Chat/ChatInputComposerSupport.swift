// Chat/ChatInputComposerSupport.swift
// Working folder, approval mode, slash-command palette, autocomplete and
// placeholder helpers extracted from ChatInputView.swift.

import SwiftUI
import AppKit

/// What two keys of the message field do; nil leaves the key to the system (Esc) or the focus order (Shift+Tab).
struct ComposerFieldKeys {
    var escape: (() -> Void)?
    var backTab: (() -> Void)?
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
