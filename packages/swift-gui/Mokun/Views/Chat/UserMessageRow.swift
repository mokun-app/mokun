import AppKit
import MokunGUIKit
import SwiftUI

struct UserRow: View {
    let presentation: UserMessagePresentation
    /// Live-only — true when this is the trailing user bubble and generation can continue.
    var showsContinueAffordance: Bool = false
    var isGenerating: Bool = false
    /// The first row of the chat; in an agent run chat it shows the trigger instead of a user bubble.
    var isFirstInChat: Bool = false
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.proseFace) private var proseFace
    @Environment(\.transcriptFindNeedle) private var findNeedle
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @State private var showFullText = false
    @State private var showRestoreConfirm = false
    @State private var rewindPreview: RewindPreview?
    @State private var isRestoring = false
    @State private var changedFiles: [String]?
    /// The whole message, trimmed, once fetched, when the wire carried only a preview (`textDeferred`).
    @State private var fullText: String? = nil
    @State private var hydratingText = false

    private var message: StoreMessage { presentation.message }
    private var showsPreviewOnly: Bool { message.textDeferred == true && fullText == nil }

    private var hasAttachments: Bool {
        !(message.attachmentPaths?.isEmpty ?? true)
            || !(message.documentAttachments?.isEmpty ?? true)
    }

    private var trimmedText: String { fullText ?? presentation.trimmedText }
    /// `utf8.count` is O(1) and never below the character count, so short texts skip the O(n) count.
    private var needsTruncation: Bool {
        showsPreviewOnly
            || (trimmedText.utf8.count > maxUserRenderedLength && trimmedText.count > maxUserRenderedLength)
    }

    private var displayText: String {
        guard needsTruncation && !showFullText else { return trimmedText }
        return String(trimmedText.prefix(maxUserRenderedLength)) + "…"
    }

    private var runOrigin: SessionRunOrigin? {
        isFirstInChat ? apiService.displayedRunOrigin : nil
    }

    var body: some View {
        if let origin = runOrigin {
            AgentTriggerBubbleView(
                origin: origin,
                messageText: trimmedText,
                startedAt: AgentTriggerBubble.date(epoch: message.createdAt)
            )
        } else {
            VStack(spacing: 14) {
                if let title = presentation.talkDivider { TalkConversationDivider(title: title) }
                if let sender = message.fromSession {
                    SessionMessageCard(
                        sender: sender,
                        fallbackBody: trimmedText,
                        timestamp: presentation.footerTimestamp
                    )
                } else {
                    messageBody
                }
            }
            .mokunArrival(fresh: MokunMotionPattern.isFreshArrival(
                createdAt: AgentTriggerBubble.date(epoch: message.createdAt)))
        }
    }

    private var messageBody: some View {
        VStack(alignment: .trailing, spacing: 6) {
            if hasAttachments {
                HStack(spacing: 8) {
                    Spacer(minLength: 80)
                    ForEach(message.attachmentPaths ?? [], id: \.self) { path in
                        AttachedImageThumbnail(path: path)
                    }
                    ForEach(message.documentAttachments ?? []) { document in
                        if let reference = document.reference {
                            ReferenceChip(reference: reference)
                        } else {
                            AttachedDocumentChip(document: document)
                        }
                    }
                }
                .padding(.horizontal, 20)
            }

            if !trimmedText.isEmpty {
                HStack(alignment: .top) {
                    Spacer(minLength: 80)
                    VStack(alignment: .trailing, spacing: 6) {
                        TranscriptFindHighlight.text(displayText, needle: findNeedle)
                            .font(MokunTheme.bodyFont(fontSize, face: proseFace))
                            .foregroundStyle(MokunTheme.ink)
                            .lineSpacing(fontSize * 0.38)
                            .padding(.horizontal, 16)
                            .padding(.vertical, 14)
                            .background(
                                RoundedRectangle(cornerRadius: MokunRadius.bubble, style: .continuous)
                                    .fill(MokunTheme.panelMuted)
                            )
                            .textSelection(.enabled)

                        if needsTruncation {
                            Button(action: toggleFullText) {
                                HStack(spacing: 6) {
                                    Text(expandLabel)
                                        .font(MokunType.chatChrome(fontSize, offset: -3, weight: .medium))
                                        .foregroundStyle(MokunTheme.accent)
                                    if hydratingText {
                                        MokunSpinner(size: .mini)
                                    }
                                }
                            }
                            .buttonStyle(.plain)
                            .disabled(hydratingText)
                            .padding(.trailing, 4)
                        }

                        userActionsFooter
                    }
                }
                .padding(.horizontal, 20)
            }
        }
        .padding(.top, 14)
        .padding(.bottom, 28)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Your message")
        .accessibilityValue(trimmedText.isEmpty ? String(localized: "Empty") : trimmedText)
        .mokunContextMenu {
            Button {
                withFullText { text in
                    ChatRichCopy.copy(item: ChatRichCopy.Item(html: nil, plainText: text))
                }
            } label: {
                Label("Copy", systemImage: "doc.on.doc")
            }
            if showsForkAffordance {
                Button {
                    forkFromThisUserMessage()
                } label: {
                    Label(MokunAction.messageFork.label, systemImage: MokunAction.messageFork.symbol)
                }
            }
        }
    }

    private var expandLabel: String {
        if showsPreviewOnly { return String(localized: "Show full message") }
        return showFullText ? String(localized: "Show less ↑") : String(localized: "Show more →")
    }

    private func toggleFullText() {
        guard showsPreviewOnly else {
            withAnimation(MokunMotion.standard) { showFullText.toggle() }
            return
        }
        withFullText { _ in withAnimation(MokunMotion.standard) { showFullText = true } }
    }

    /// Runs `body` with the whole message text, fetching it first when the wire
    /// carried only a preview. A failed fetch toasts and runs nothing.
    private func withFullText(_ body: @escaping @MainActor (String) -> Void) {
        guard showsPreviewOnly else {
            body(trimmedText)
            return
        }
        guard !hydratingText,
              let sessionId = apiService.displayedSessionId,
              !sessionId.isEmpty else { return }
        hydratingText = true
        Task { @MainActor in
            defer { hydratingText = false }
            do {
                let full = try await apiService.fetchFullMessageText(sessionId: sessionId, messageId: message.id)
                let trimmed = full.trimmingCharacters(in: .whitespacesAndNewlines)
                fullText = trimmed
                body(trimmed)
            } catch {
                appState.showToast(String(localized: "Could not load the full message — \(error.localizedDescription)"), isError: true)
            }
        }
    }

    private var showsEditAffordance: Bool { message.offers(.edit, generating: isGenerating) }

    private var showsForkAffordance: Bool { message.offers(.fork, generating: isGenerating) }

    /// Labels while the row fits one line; below that the same row as icons (each keeps its help and accessibility label).
    private var userActionsFooter: some View {
        ViewThatFits(in: .horizontal) {
            userActionsRow(compact: false)
            userActionsRow(compact: true)
        }
    }

    private func userActionsRow(compact: Bool) -> some View {
        HStack(spacing: 8) {
            Spacer(minLength: 0)

            if showsEditAffordance {
                Button {
                    // The composer resubmits this text: it must be the whole message.
                    withFullText { text in
                        NotificationCenter.default.post(
                            name: .mokunBeginEditUserMessage,
                            object: nil,
                            userInfo: [
                                "messageId": message.id,
                                "text": text
                            ]
                        )
                        NotificationCenter.default.post(name: .mokunFocusChatComposer, object: nil)
                    }
                } label: {
                    HStack(spacing: 4) {
                        MokunSymbolImage(name: MokunAction.messageEdit.symbol, pointSize: MokunIconSize.chat(fontSize, offset: -4), weight: .semibold, opticalScale: 1)
                        if !compact {
                            Text(MokunAction.messageEdit.label)
                                .font(MokunType.chatChrome(fontSize, offset: -4, min: MokunType.caption, max: MokunType.bodySmall, weight: .medium))
                                .lineLimit(1)
                                .fixedSize(horizontal: true, vertical: false)
                        }
                    }
                    .foregroundStyle(MokunTheme.inkMuted)
                    .contentShape(RoundedRectangle(cornerRadius: MokunRadius.segment, style: .continuous))
                }
                .buttonStyle(.plain)
                .help("Edit and resubmit from this message")
                .accessibilityLabel(MokunAction.messageEdit.label)
            }

            if showsForkAffordance {
                Button {
                    forkFromThisUserMessage()
                } label: {
                    HStack(spacing: 4) {
                        Image(systemName: "arrow.triangle.branch")
                            .font(MokunType.glyph(MokunIconSize.chat(fontSize, offset: -4), weight: .semibold))
                            .accessibilityHidden(true)
                        if !compact {
                            Text("Fork")
                                .font(MokunType.chatChrome(fontSize, offset: -4, min: MokunType.caption, max: MokunType.bodySmall, weight: .medium))
                                .lineLimit(1)
                                .fixedSize(horizontal: true, vertical: false)
                        }
                    }
                    .foregroundStyle(MokunTheme.inkMuted)
                    .contentShape(RoundedRectangle(cornerRadius: MokunRadius.segment, style: .continuous))
                }
                .buttonStyle(.plain)
                .help(MokunAction.messageFork.label)
                .accessibilityLabel(MokunAction.messageFork.label)
            }

            if showsContinueAffordance {
                ContinueGenerationButton()
            }

            if message.offers(.rewind, generating: isGenerating), let runId = message.checkpointRunId {
                Button {
                    askToRestore(runId: runId)
                } label: {
                    HStack(spacing: 4) {
                        Image(systemName: MokunAction.messageRestore.symbol)
                            .font(MokunType.glyph(MokunIconSize.chat(fontSize, offset: -4), weight: .semibold))
                            .accessibilityHidden(true)
                        if !compact {
                            Text(isRestoring ? String(localized: "Restoring…") : MokunAction.messageRestore.text())
                                .font(MokunType.chatChrome(fontSize, offset: -4, min: MokunType.caption, max: MokunType.bodySmall, weight: .medium))
                                .lineLimit(1)
                                .fixedSize(horizontal: true, vertical: false)
                        }
                    }
                    .foregroundStyle(MokunTheme.inkMuted)
                    .contentShape(RoundedRectangle(cornerRadius: MokunRadius.segment, style: .continuous))
                }
                .buttonStyle(.plain)
                .disabled(isRestoring)
                .help("Rewind project files and conversation to before this message")
                .accessibilityLabel(MokunAction.messageRestore.text())
                .mokunAlert(
                    "Restore checkpoint?", action: .messageRestore,
                    isPresented: $showRestoreConfirm,
                    titleVisibility: .visible
                ) {
                    Button("Restore files & conversation", role: .destructive) {
                        restore(runId: runId)
                    }
                    Button("Cancel", role: .cancel) {}
                } message: {
                    Text(RewindPreview.question(rewindPreview))
                }
                .changedFilesAlert(files: $changedFiles, offersKeep: true) { answer in
                    restore(runId: runId, onChanged: answer)
                }
            }

            Text(presentation.footerTimestamp)
                .font(MokunType.chatChrome(fontSize, offset: -4, min: MokunType.caption, max: MokunType.bodySmall, weight: .medium))
                .foregroundStyle(MokunTheme.inkMuted)
                .lineLimit(1)
                .fixedSize(horizontal: true, vertical: false)
        }
        .padding(.top, 2)
        .padding(.trailing, 4)
    }

    private func askToRestore(runId: String) {
        Task {
            rewindPreview = await apiService.previewRewind(runId: runId)
            showRestoreConfirm = true
        }
    }

    private func restore(runId: String, onChanged: ChangedFilesAnswer? = nil) {
        isRestoring = true
        Task {
            let outcome = await apiService.restoreCheckpoint(runId: runId, onChanged: onChanged)
            isRestoring = false
            switch outcome {
            case .done: break
            case .asksAbout(let files): changedFiles = files
            case .failed(let reason): appState.showToast(reason, isError: true)
            }
        }
    }

    private func forkFromThisUserMessage() {
        Task {
            do {
                let nextId = try await apiService.forkSession(
                    userMessageId: message.id,
                    sessionId: apiService.displayedSessionId
                )
                await MainActor.run {
                    appState.selectedSessionId = nextId
                    appState.dismissModal()
                }
            } catch {
                await MainActor.run {
                    appState.showToast(String(localized: "Could not fork chat — \(error.localizedDescription)"), isError: true)
                }
            }
        }
    }
}
