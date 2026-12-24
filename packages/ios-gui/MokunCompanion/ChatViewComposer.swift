import MokunGUIKit
import SwiftUI

extension ChatView {
    // MARK: - Composer

    /// What floats above the keyboard: queued messages and the composer row.
    var composerStack: some View {
        VStack(spacing: CompanionSpace.s0) {
            if let runState, !runState.composerQueue.isEmpty {
                ComposerQueueList(items: runState.composerQueue)
            }
            if PlanVisibility.isShown(sessionId: session.id, todos: planTodos, dismissed: dismissedPlan) {
                PlanStrip(todos: planTodos) { showPlan = true }
                    .padding(.horizontal, CompanionSpace.s12)
                    .padding(.top, CompanionSpace.s8)
            }
            // Said once: the notice of a refused attachment says the same.
            if chatFolderUnavailable,
               composerNotice != SessionSummary.folderUnavailableText(host: HostKind.current.name) {
                Text(SessionSummary.folderUnavailableText(host: HostKind.current.name))
                    .companionFont(CompanionTheme.chrome(CompanionType.caption))
                    .foregroundStyle(CompanionTheme.inkMuted)
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity)
                    .padding(.horizontal, CompanionSpace.s12)
                    .padding(.top, CompanionSpace.s8)
            }
            OutboxList(
                outbox: Outbox.shared, sessionId: session.id,
                // A removed refused message frees the ones behind it; "Try again" sends now, and like any
                // other waiting message when that gets no answer.
                onQueueChange: {
                    Task {
                        await api.flushOutbox()
                        api.retryOutboxWhileConnected()
                    }
                }
            ) { text in
                composerText = composerText.isEmpty ? text : composerText + "\n" + text
            }
            composer
                .modifier(KeepsTypedText(text: $composerText, sessionId: session.id))
        }
    }

    /// One row, docked at the bottom: the "+" circle and the capsule field. Notices, the edit banner and
    /// attachment chips sit above that row; nothing else is bottom chrome.
    var composer: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s8) {
            if editingMessageId != nil { editingBanner }
            composerNoticeRow
            SpeechDownloadRow()
            // Only this client's own pending attachments — `state.attachments`
            // also holds other clients' chips, which this phone never sends.
            let attachments = ownAttachments
            if !attachments.isEmpty {
                CompanionHorizontalStrip {
                    HStack(spacing: CompanionSpace.s6) {
                        ForEach(attachments) { attachment in
                            attachmentChip(attachment)
                        }
                    }
                }
            }
            HStack(alignment: .bottom, spacing: CompanionSpace.s8) {
                plusButton
                inputCapsule
            }
        }
        .padding(.horizontal, CompanionSpace.s12)
        .padding(.bottom, CompanionSpace.s8)
        .padding(.top, CompanionSpace.s16)
        .background(composerDockFade)
    }

    /// The transcript fades out behind the row instead of running under it: clear at the top, the
    /// window colour from the row down.
    private var composerDockFade: some View {
        LinearGradient(
            colors: [CompanionTheme.windowBackground.opacity(0), CompanionTheme.windowBackground],
            startPoint: .top, endPoint: .init(x: 0.5, y: 0.45)
        )
        .ignoresSafeArea(edges: .bottom)
        .allowsHitTesting(false)
    }

    private var editingBanner: some View {
        HStack(spacing: CompanionSpace.s6) {
            Image(systemName: "pencil").companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
            Text("Editing message")
                .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .medium))
            Spacer()
            Button("Cancel") {
                Haptics.tap()
                editingMessageId = nil
                composerText = ""
            }
            .companionFont(CompanionTheme.chrome(CompanionType.caption))
        }
        .foregroundStyle(CompanionTheme.inkSecondary)
    }

    private var plusButton: some View {
        Button {
            Haptics.tap()
            showPlus = true
        } label: {
            Group {
                if isUploadingAttachment {
                    ProgressView().controlSize(.small)
                } else {
                    Image(systemName: "plus").companionFont(CompanionTheme.chrome(CompanionType.heading, weight: .medium))
                }
            }
            .foregroundStyle(CompanionTheme.ink)
            .frame(width: composerPlusSide, height: composerPlusSide)
            .background(
                Circle()
                    .fill(CompanionTheme.panelBackground)
                    .overlay(Circle().stroke(CompanionTheme.borderSoft, lineWidth: 1))
            )
        }
        .buttonStyle(.plain)
        .hitTarget()
        // The 44 pt hit target overflows the circle's own box, so the circle sits on the capsule's line.
        .frame(height: composerPlusSide)
        .accessibilityLabel("Add")
    }

    /// Top and bottom inset that make one line exactly `composerPlusSide` tall, so a single line sits
    /// on the capsule's centre and the last line of a taller field on the trailing control's.
    private var textInset: CGFloat {
        let line = Self.composerFont.lineHeight(at: dynamicTypeSize)
        return max(CompanionSpace.s8, (composerPlusSide - line) / 2)
    }

    private static let composerFont = CompanionTheme.chrome(CompanionType.sectionTitle)

    private var inputCapsule: some View {
        HStack(alignment: .bottom, spacing: CompanionSpace.s6) {
            ComposerTextField(
                text: $composerText, prompt: composerPromptText, font: Self.composerFont, onPasteFiles: attachPasted)
                .padding(.vertical, textInset)
            composerTrailing
                .frame(height: composerPlusSide)
        }
        .padding(.leading, CompanionSpace.s16)
        .padding(.trailing, CompanionSpace.s6)
        .frame(minHeight: composerPlusSide)
        // Half the one-line height: a pill on one line, evenly rounded as the field grows.
        .background(
            RoundedRectangle(cornerRadius: composerPlusSide / 2, style: .continuous)
                .fill(CompanionTheme.panelBackground)
                .overlay(
                    RoundedRectangle(cornerRadius: composerPlusSide / 2, style: .continuous)
                        .stroke(CompanionTheme.borderSoft, lineWidth: 1)
                )
        )
        // Dictation reports why it could not start; without this the mic tap looked dead.
        .onChange(of: voice.errorText) { _, text in
            if let text { composerNotice = text }
        }
        // The recognizer's last words arrive after the mic is released, so finishing counts too.
        .onChange(of: voice.transcript) { _, transcript in
            guard voice.isRecording || voice.isFinishing else { return }
            composerText = dictation.apply(transcript: transcript, currentText: composerText)
        }
    }

    /// The mic while empty or dictating, the send circle once there is something to send (a running turn
    /// takes it as a steer, with stop beside it), else stop while a turn runs.
    @ViewBuilder
    private var composerTrailing: some View {
        if voice.isRecording {
            micButton
        } else if canSubmitComposer {
            HStack(spacing: CompanionSpace.s0) {
                if isGenerating { stopButton(prominent: false) }
                sendButton
            }
        } else if isGenerating {
            stopButton(prominent: true)
        } else if voice.isAvailable {
            HStack(spacing: CompanionSpace.s0) {
                micButton
                if canTalk { talkButton }
            }
        }
    }

    /// Whether the Mac serves a voice and this phone can recognize speech, with the Mac connected.
    private var canTalk: Bool {
        !sendingDraft && TalkAvailability.canTalk(status: speech.status, connected: api.status == .connected)
    }

    private var talkButton: some View {
        ComposerTalkButton(side: composerButtonSide) {
            Haptics.tap()
            voice.stop()
            if let draft { talkInDraft(draft) } else { startTalk() }
        }
    }

    func startTalk() {
        Task { await talk.start(api: api, speech: speech, sessionId: session.id) }
    }

    // MARK: - Approval mode (per chat; runtime `approvalMode`)

    func selectApprovalMode(_ mode: CompanionApprovalMode) {
        guard mode != runState?.approvalMode, !approvalModeBusy else { return }
        if FullAutoConsent.needsConfirmation(picking: mode, current: runState?.approvalMode, acknowledged: fullAutoAcknowledged) {
            Haptics.warning()
            if showPlus {
                pendingPlusAction = .confirmFullAuto
                showPlus = false
            } else {
                confirmingFullAuto = true
            }
            return
        }
        applyApprovalMode(mode)
    }

    func applyApprovalMode(_ mode: CompanionApprovalMode) {
        Haptics.selection()
        approvalModeBusy = true
        Task {
            let refusal = await api.setApprovalMode(mode)
            approvalModeBusy = false
            if let refusal {
                Haptics.warning()
                composerNotice = Self.approvalModeRefusalText(refusal)
            }
        }
    }

    nonisolated static func approvalModeRefusalText(_ reason: String) -> String {
        reason == "no_reply"
            ? String(localized: "The \(HostKind.current.name) did not answer — the approval mode is unchanged.")
            : String(localized: "Couldn't change the approval mode (\(reason)).")
    }

    var composerPromptText: String {
        isGenerating ? String(localized: "Steer…") : composerPlaceholder
    }

    func refreshComposerPlaceholder() {
        composerPlaceholder = ComposerPlaceholders.pick(surface: api.surface.isCode ? .code : .chat)
    }

    /// Drop what the Share Extension handed over into this chat: text into the composer, files into the
    /// attachment row; the batch folder goes once its files are read. Consumed once.
    func applyPendingShareIfNeeded() {
        guard let share = api.pendingShare else { return }
        api.pendingShare = nil
        if !share.text.isEmpty {
            composerText = composerText.isEmpty ? share.text : composerText + "\n" + share.text
        }
        guard let folder = share.batchFolder else { return }
        uploadDocuments(share.files) { try? FileManager.default.removeItem(at: folder) }
    }

    /// Voice dictation — tap to toggle. The live transcript is appended to whatever was already typed.
    var micButton: some View {
        Button {
            if voice.isRecording {
                Haptics.tap()
                voice.stop()
            } else {
                Haptics.press()
                dictation = DictationMerge(base: composerText)
                voice.start()
            }
        } label: {
            Image(systemName: voice.isRecording ? "mic.fill" : "mic")
                .companionFont(CompanionTheme.chrome(CompanionType.heading))
                .frame(width: composerButtonSide, height: composerButtonSide)
                .foregroundStyle(voice.isRecording ? CompanionTheme.danger : CompanionTheme.inkSecondary)
                .symbolEffect(.pulse, isActive: voice.isRecording && !reduceMotion)
        }
        .hitTarget()
        .accessibilityLabel(voice.isRecording ? String(localized: "Stop dictation") : String(localized: "Dictate"))
    }

    private var sendButton: some View {
        Button {
            submitComposer()
        } label: {
            Image(systemName: editingMessageId != nil ? "checkmark" : "arrow.up")
                .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .bold))
                .foregroundStyle(CompanionTheme.onAccent)
                .frame(width: composerButtonSide, height: composerButtonSide)
                .background { CompanionAccentFill(shape: Circle()) }
        }
        .buttonStyle(.plain)
        .hitTarget()
        .accessibilityLabel(sendLabel)
    }

    private var sendLabel: String {
        if editingMessageId != nil { return String(localized: "Save edit") }
        return isGenerating ? String(localized: "Send as steer") : String(localized: "Send message")
    }

    /// The send button's circle with a solid square: the stop sign every chat app uses. Beside the send
    /// button it steps back to an outline, so the filled circle stays the one primary action.
    private func stopButton(prominent: Bool) -> some View {
        Button {
            Haptics.stop()
            Task { await api.stopGeneration() }
        } label: {
            RoundedRectangle(cornerRadius: CompanionRadius.glyph, style: .continuous)
                .fill(prominent ? CompanionTheme.onAccent : CompanionTheme.ink)
                .frame(width: composerButtonSide * Self.stopSquareShare, height: composerButtonSide * Self.stopSquareShare)
                .frame(width: composerButtonSide, height: composerButtonSide)
                .background {
                    if prominent {
                        CompanionAccentFill(shape: Circle())
                    } else {
                        Circle().stroke(CompanionTheme.borderSoft, lineWidth: 1)
                    }
                }
        }
        .buttonStyle(.plain)
        .hitTarget()
        .accessibilityLabel("Stop generating")
    }

    /// The stop square's side as a share of its circle. @provenance design
    private static let stopSquareShare: CGFloat = 0.34
}
