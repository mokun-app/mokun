// Chat/ChatInputView+Dock.swift
// What the composer dock needs from its owner: the pending approval and
// question, the notice rows, the actions that answer them, and the typing
// shortcuts of the "+" menu.

import MokunGUIKit
import SwiftUI

extension ChatInputView {
    var composerDock: some View { dock(asksOnly: false) }

    /// Talk mode shows the same dock, reduced to the approval and the question: nothing else is typed or planned there.
    func dock(asksOnly: Bool) -> some View {
        ComposerDock(
            permission: composerStart != nil ? nil : apiService.chromeState?.pendingPermission,
            userInput: composerStart != nil ? nil : apiService.chromeState?.pendingUserInput,
            queue: asksOnly ? [] : composerQueue,
            queueModel: queueModel,
            notices: asksOnly ? [] : dockNotices,
            showsPlan: composerStart == nil && !asksOnly,
            dismissedPlan: dismissedPlan,
            armsKeys: viewModel.inputText.isEmpty,
            onAllow: { withPendingPermission { resolvePermissionAllow($0) } },
            onAllowAlways: { option in withPendingPermission { resolvePermissionAllowAlways(option, $0) } },
            onAllowAlwaysPath: { folder in withPendingPermission { resolvePermissionAllow($0, rememberPathPrefix: folder) } },
            onAllowAlwaysRule: { rule in withPendingPermission { resolvePermissionAllow($0, rememberRule: rule) } },
            onAllowAlwaysMode: { mode in withPendingPermission { resolvePermissionAllow($0, rememberMode: mode) } },
            onDeny: { withPendingPermission { resolvePermissionDeny($0) } },
            onSubmitAnswer: submitUserInput,
            onBackAnswer: stepBackUserInput,
            onCancelAnswer: cancelUserInput,
            onDismissNotice: dismissNotice
        )
    }

    var dockNotices: [ComposerDockNotice] {
        ComposerDockNotice.rows(
            isConnected: composerStart != nil || apiService.isConnected,
            providerHealth: composerStart != nil ? nil : apiService.currentState?.providerHealth,
            general: viewModel.attachError,
            git: gitStrip.actionError,
            dictation: voice.dictationError,
            talk: talk?.isActive == true ? nil : talk?.failure,
            mayHaveArrived: composer.showsMayHaveArrived
        )
    }

    func dismissNotice(_ notice: ComposerDockNotice) {
        switch notice.source {
        case .offline, .provider: break
        case .general: viewModel.attachError = nil
        case .mayHaveArrived: composer.dismissMayHaveArrived()
        case .git: gitStrip.actionError = nil
        case .dictation: voice.dictationError = nil
        case .talk: talk?.dismissFailure()
        }
    }

    /// A runtime that answers `false` refused a stale request; say so instead of leaving the card unchanged.
    func showRefusalIfDeclined(_ accepted: Bool, _ message: String) {
        if !accepted { appState.showToast(message, isError: true) }
    }

    // MARK: - Question

    func submitUserInput(_ submission: UserInputSubmission, move: UserInputMove?) {
        guard let pendingInput = apiService.chromeState?.pendingUserInput else { return }
        Task {
            do {
                let accepted = try await apiService.resolveUserInput(
                    id: pendingInput.id,
                    submission: submission,
                    cancelled: false,
                    move: move
                )
                await MainActor.run {
                    showRefusalIfDeclined(accepted, String(localized: "That question no longer applied — showing the current request."))
                }
            } catch {
                await MainActor.run {
                    appState.showToast(String(localized: "Could not submit answer — \(error.localizedDescription)"), isError: true)
                }
            }
        }
    }

    /// The previous step of a walked questionnaire, its answer kept.
    func stepBackUserInput() {
        guard let pendingInput = apiService.chromeState?.pendingUserInput else { return }
        Task {
            do {
                let accepted = try await apiService.resolveUserInput(id: pendingInput.id, back: true)
                await MainActor.run {
                    showRefusalIfDeclined(accepted, String(localized: "That question no longer applied — showing the current request."))
                }
            } catch {
                await MainActor.run {
                    appState.showToast(String(localized: "Could not submit answer — \(error.localizedDescription)"), isError: true)
                }
            }
        }
    }

    func cancelUserInput() {
        guard let pendingInput = apiService.chromeState?.pendingUserInput else { return }
        Task {
            do {
                let accepted = try await apiService.resolveUserInput(id: pendingInput.id, cancelled: true)
                await MainActor.run {
                    showRefusalIfDeclined(accepted, String(localized: "That question no longer applied — showing the current request."))
                }
            } catch {
                await MainActor.run {
                    appState.showToast(String(localized: "Could not cancel prompt — \(error.localizedDescription)"), isError: true)
                }
            }
        }
    }

    // MARK: - Typing shortcuts of the "+" menu

    /// "/" opens the command palette; commands lead the draft, so only an empty one takes it.
    func insertCommandTrigger() {
        guard viewModel.inputText.isEmpty else { return }
        viewModel.inputText = "/"
        focusComposer()
    }

    /// Opens the file mentions at the end of the draft. A leading `@` lists the agents first, so an
    /// empty draft takes `#`.
    func insertFileTrigger() {
        let text = viewModel.inputText
        let needsSpace = text.last?.isWhitespace == false
        viewModel.inputText = text.isEmpty ? "#" : text + (needsSpace ? " @" : "@")
        viewModel.handleAutocompleteEvent(.hashTyped(cursorUtf16Offset: viewModel.inputText.utf16.count))
        focusComposer()
    }

    private func focusComposer() {
        NotificationCenter.default.post(name: .mokunFocusChatComposer, object: nil)
    }

    // MARK: - Permission resolution

    /// The approval on screen when the button is pressed; none left means it was answered elsewhere.
    private func withPendingPermission(_ action: (PendingPermission) -> Void) {
        guard let pending = apiService.chromeState?.pendingPermission else { return }
        action(pending)
    }

    func resolvePermissionAllow(
        _ pending: PendingPermission,
        rememberPathPrefix: String? = nil,
        rememberRule: String? = nil,
        rememberMode: String? = nil
    ) {
        permissionQueue.enqueue {
            do {
                let ok = try await apiService.resolvePermission(
                    allowed: true,
                    toolCallId: pending.toolCallId,
                    rememberPathPrefix: rememberPathPrefix,
                    rememberRule: rememberRule,
                    rememberMode: rememberMode
                )
                if !ok {
                    await MainActor.run {
                        appState.showToast(String(localized: "That approval no longer applied — showing the current request."), isError: true)
                    }
                }
            } catch {
                await MainActor.run {
                    appState.showToast(String(localized: "Permission failed: \(error.localizedDescription)"), isError: true)
                }
            }
        }
    }

    func resolvePermissionAllowAlways(_ option: PermissionAlwaysOption, _ pending: PendingPermission) {
        permissionQueue.enqueue {
            do {
                if option.kind == .mcpTool {
                    _ = try await apiService.allowMcpTools(option.names)
                } else {
                    _ = try await apiService.addAllowedCommands(
                        option.names, scope: option.scope, toolCallId: pending.toolCallId)
                }
                let ok = try await apiService.resolvePermission(
                    allowed: true,
                    toolCallId: pending.toolCallId
                )
                if !ok {
                    await MainActor.run {
                        appState.showToast(String(localized: "That approval no longer applied — showing the current request."), isError: true)
                    }
                }
            } catch is CancellationError {
                return
            } catch {
                _ = try? await apiService.resolvePermission(
                    allowed: false,
                    toolCallId: pending.toolCallId
                )
                await MainActor.run {
                    appState.showToast(String(localized: "Permission update failed: \(error.localizedDescription)"), isError: true)
                }
            }
        }
    }

    func resolvePermissionDeny(_ pending: PendingPermission) {
        permissionQueue.enqueue {
            do {
                let ok = try await apiService.resolvePermission(allowed: false, toolCallId: pending.toolCallId)
                showRefusalIfDeclined(ok, String(localized: "That approval no longer applied — showing the current request."))
            } catch {
                appState.showToast(String(localized: "Permission failed: \(error.localizedDescription)"), isError: true)
            }
        }
    }
}
