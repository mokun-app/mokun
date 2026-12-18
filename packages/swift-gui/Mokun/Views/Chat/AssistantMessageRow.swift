import AppKit
import MokunGUIKit
import SwiftUI

struct AssistantRow: View {
    let presentation: AssistantMessagePresentation
    var showsActionsFooter: Bool = true
    /// When the turn chrome already paints thinking steps, hide the nested Thinking block.
    var hidesReasoningChrome: Bool = false
    /// Mid-loop progress prose (between tools) — muted, no footer chrome.
    var progressMuted: Bool = false
    /// Live-only flags — passed from parent so this row need not observe AgentState.
    var isGenerating: Bool = false
    var harnessInlineNotice: String? = nil
    /// Cards the turn hands to its footer-bearing row (`OutlineRowPresentation.isAnswerCard`).
    var answerCards: [OutlineRowPresentation] = []
    @State private var voice = VoiceService.shared
    @Environment(MokunAppState.self) private var appState
    @Environment(MokunAPIService.self) private var apiService
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.proseFace) private var proseFace
    @State private var reasoningExpandedChoice: Bool?
    @State private var showFullText = false
    @State private var copied = false
    @State private var isRegenerating = false
    @State private var hydratedReasoning: String? = nil
    @State private var copyResetTask: Task<Void, Never>?
    /// The whole answer once fetched, when the wire carried only a preview (`textDeferred`).
    @State private var fullTextPresentation: AssistantMessagePresentation? = nil
    @State private var hydratingText = false

    private var message: StoreMessage { presentation.message }
    private var precedingUserMessage: StoreMessage? { presentation.precedingUserMessage }
    private var citations: [MessageCitation] { presentation.citations }

    /// Presentation of the text this row works from: the whole answer, else the wire text.
    private var textSource: AssistantMessagePresentation { fullTextPresentation ?? presentation }
    private var showsPreviewOnly: Bool { message.textDeferred == true && fullTextPresentation == nil }
    private var responseMarkdown: String { textSource.markdownText }
    private var responseCopyText: String { textSource.copyText }

    private var trimmedReasoning: String {
        displayableReasoningText(hydratedReasoning ?? message.reasoning)
    }

    private var needsTruncation: Bool {
        showsPreviewOnly || responseMarkdown.count > maxAssistantRenderedLength
    }

    private var displayText: String {
        guard needsTruncation && !showFullText else { return responseMarkdown }
        return String(responseMarkdown.prefix(maxAssistantRenderedLength)) + "…"
    }

    private var displayReasoning: String {
        // Reasoning is the complete visible thinking stream. The transport
        // projection may hydrate it on appear, but the renderer must not add a
        // second silent cap after hydration.
        return trimmedReasoning
    }

    private var reasoningExpanded: Binding<Bool> {
        Binding(
            get: {
                reasoningExpandedChoice ?? thinkingStartsExpanded(
                    message.reasoning ?? "",
                    deferred: message.reasoningDeferred == true
                )
            },
            set: { reasoningExpandedChoice = $0 }
        )
    }

    private var canRegenerate: Bool {
        message.offers(.regenerate, generating: isGenerating)
            && precedingUserMessage != nil
            && !isRegenerating
    }

    private var canFork: Bool {
        message.offers(.fork, generating: isGenerating) && precedingUserMessage != nil
    }

    private var turnCreatedFiles: [ChatCreatedFile] {
        guard appState.surfaceMode == .chat else { return [] }
        return presentation.createdFiles
    }

    /// Cursor-style “N Files Changed” under the final answer (code edits this turn).
    private var turnFilesChanged: TurnFilesChangedSummary? {
        guard !progressMuted, showsActionsFooter else { return nil }
        return presentation.filesChanged
    }

    private var turnDiffPreviews: [ToolDiffPreviewData] {
        presentation.diffPreviews
    }

    private var turnDiffHydrationSources: [DiffStatsPlane.HydrationSource] {
        presentation.diffHydrationSources
    }

    private var isLatestAssistantResponse: Bool {
        presentation.isLatestInSession
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if !trimmedReasoning.isEmpty && !hidesReasoningChrome {
                reasoningBlock
            }

            if !responseMarkdown.isEmpty {
                // `markdownText` was stripped when the timeline item was built.
                MarkdownText(displayText, stripXml: false)
                    .markdownCitationSources(citations)
                    .font(MokunTheme.bodyFont(fontSize, face: progressMuted ? .sans : proseFace))
                    .foregroundStyle(progressMuted ? MokunTheme.railInk : MokunTheme.ink)
                    .environment(\.markdownProseForeground, progressMuted ? MokunTheme.railInk : MokunTheme.ink)
                    .markdownPreferUiFont(progressMuted)
                    .fixedSize(horizontal: false, vertical: true)
                    .textSelection(.enabled)
                if needsTruncation && !progressMuted {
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
                }
            }

            if let openWork = message.openWorkCard, !progressMuted {
                OpenWorkCardView(card: openWork)
            }

            if !responseMarkdown.isEmpty && !citations.isEmpty && !progressMuted {
                CitationChipsView(citations: citations, showLabel: true)
                    .padding(.top, 2)
            }

            let createdFiles = turnCreatedFiles
            if !createdFiles.isEmpty && !progressMuted {
                ChatCreatedFileCards(files: createdFiles)
            }

            if presentation.message.planApproval == true && !progressMuted {
                PlanApprovalCard(messageId: presentation.message.id)
                    .padding(.top, 4)
            }

            if !progressMuted {
                ForEach(answerCards) { OutlineTimelineRow(row: $0, embeddedInAnswer: true) }
            }

            if !responseMarkdown.isEmpty && showsActionsFooter && !progressMuted {
                if isLatestAssistantResponse,
                   let notice = harnessInlineNotice?
                    .trimmingCharacters(in: .whitespacesAndNewlines),
                   !notice.isEmpty {
                    Text(notice)
                        .font(MokunType.glyph(max(10, fontSize - 3), weight: .regular))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.top, 4)
                }
                assistantActionsFooter
            }

            // Code-mode only — chat mode creates artifacts, not a reviewable working tree.
            if appState.surfaceMode == .code, let filesChanged = turnFilesChanged {
                TurnFilesChangedCard(
                    summary: filesChanged,
                    diffPreviews: turnDiffPreviews,
                    diffHydrationSources: turnDiffHydrationSources,
                    // Per-file undo targets the checkpoint run opened by the
                    // user message that started this turn.
                    checkpointRunId: presentation.precedingUserMessage?.checkpointRunId
                )
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, ChatGutter.rowHorizontal)
        .padding(.top, 4)
        .padding(.bottom, showsActionsFooter ? 12 : 4)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(progressMuted ? String(localized: "Assistant progress") : String(localized: "Assistant message"))
        .accessibilityValue(responseMarkdown.isEmpty ? String(localized: "No text yet") : String(responseMarkdown.prefix(280)))
        .mokunContextMenu {
            Button {
                withFullText { ChatRichCopy.copyMessage(markdown: $0.markdownText, citations: citations) }
            } label: {
                Label(MokunAction.messageCopy.label, systemImage: MokunAction.messageCopy.symbol)
            }
            Button {
                withFullText { ChatRichCopy.copyMarkdown(markdown: $0.markdownText, citations: citations) }
            } label: {
                Label("Copy as Markdown", systemImage: "doc.plaintext")
            }
            Button {
                readAloud()
            } label: {
                Label(voice.speakingMessageId == message.id ? String(localized: "Stop reading") : String(localized: "Read aloud"), systemImage: "speaker.wave.2")
            }
            if canRegenerate {
                Divider()
                Button(action: regenerateResponse) {
                    Label(MokunAction.messageRegenerate.label, systemImage: MokunAction.messageRegenerate.symbol)
                }
            } else if canFork, let userMessageId = precedingUserMessage?.id {
                Divider()
                Button {
                    forkFromUserMessage(userMessageId)
                } label: {
                    Label(MokunAction.messageFork.label, systemImage: MokunAction.messageFork.symbol)
                }
            }
        }
    }

    private var reasoningBlock: some View {
        let reasoning = displayReasoning
        return ThinkingRowChrome(
            preview: thinkingPreviewText(reasoning),
            expanded: reasoningExpanded,
            showHoverChrome: true
        ) {
            VStack(alignment: .leading, spacing: 6) {
                MarkdownText(reasoning, stripXml: false)
                    .font(MokunType.chatUi(fontSize))
                    .environment(\.markdownProseForeground, MokunTheme.railInk)
                    .environment(\.markdownProseItalic, true)
                    .markdownPreferUiFont(true)
                    .foregroundStyle(MokunTheme.railInk)
                    .fixedSize(horizontal: false, vertical: true)
                    .textSelection(.enabled)
            }
            .transition(RailReveal())
        }
        .padding(.vertical, 2)
        .frame(maxWidth: .infinity, alignment: .leading)
        .task(id: "\(message.id)#\(needsHeavyReasoning)") { await hydrateHeavyReasoning() }
        .onDisappear { copyResetTask?.cancel() }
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

    /// Runs `body` with the presentation of the whole answer, fetching it first
    /// when the wire carried only a preview. A failed fetch toasts and runs nothing.
    private func withFullText(_ body: @escaping @MainActor (AssistantMessagePresentation) -> Void) {
        guard showsPreviewOnly else {
            body(textSource)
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
                let hydrated = presentation.hydrated(fullText: full)
                fullTextPresentation = hydrated
                body(hydrated)
            } catch {
                appState.showToast(String(localized: "Could not load the full message — \(error.localizedDescription)"), isError: true)
            }
        }
    }

    /// The lean wire row carries no reasoning body; it is fetched once the row shows or opens it.
    private var needsHeavyReasoning: Bool {
        message.reasoningDeferred == true
            && hydratedReasoning == nil
            && (!hidesReasoningChrome || reasoningExpandedChoice == true)
    }

    private func hydrateHeavyReasoning() async {
        guard needsHeavyReasoning,
              let sessionId = apiService.displayedSessionId,
              !sessionId.isEmpty else { return }
        let messageId = message.id
        guard let full = try? await apiService.fetchMessageDetails(sessionId: sessionId, messageId: messageId),
              !Task.isCancelled, messageId == message.id else { return }
        hydratedReasoning = full.reasoning
    }

    private var footerIconPoint: CGFloat { MokunIconSize.chat(fontSize, offset: -3) }
    private let footerControlSize: CGFloat = MokunControlSize.miniIcon

    private var assistantActionsFooter: some View {
        HStack(spacing: 6) {
            // The runtime offers regenerate on the newest response and fork on
            // older ones; a row it offers neither keeps copy/read-aloud only.
            if canRegenerate || isRegenerating {
                Button(action: regenerateResponse) {
                    footerIcon(isRegenerating ? "hourglass" : MokunAction.messageRegenerate.symbol)
                }
                .buttonStyle(footerButtonStyle)
                .disabled(!canRegenerate)
                .help(MokunAction.messageRegenerate.label)
            } else if canFork {
                Button {
                    if let userMessageId = precedingUserMessage?.id {
                        forkFromUserMessage(userMessageId)
                    }
                } label: {
                    footerIcon(MokunAction.messageFork.symbol)
                }
                .buttonStyle(footerButtonStyle)
                .help(MokunAction.messageFork.label)
            }

            Button(action: copyResponse) {
                Image(systemName: copied ? "checkmark" : MokunAction.messageCopy.symbol)
                    .font(MokunType.glyph(footerIconPoint, weight: .semibold))
                    .foregroundStyle(copied ? MokunTheme.success : MokunTheme.inkMuted)
                    .mokunSwap(on: copied)
                    .accessibilityHidden(true)
            }
            .buttonStyle(footerButtonStyle)
            .help(copied ? String(localized: "Copied!") : MokunAction.messageCopy.text())
            .accessibilityLabel(copied ? String(localized: "Copied!") : MokunAction.messageCopy.text())

            FirstMouseIconButton(
                systemImage: voice.speakingMessageId == message.id ? "speaker.wave.2.fill" : "speaker.wave.2",
                toolTip: voice.speakingMessageId == message.id ? String(localized: "Stop reading") : String(localized: "Read aloud"),
                isActive: voice.speakingMessageId == message.id,
                pointSize: footerIconPoint,
                action: readAloud
            )
            .frame(width: footerControlSize, height: footerControlSize)

            Text(presentation.footerTimestamp)
                .font(MokunType.chatChrome(fontSize, offset: -4, min: MokunType.caption, max: MokunType.bodySmall, weight: .medium))
                .foregroundStyle(MokunTheme.inkMuted)
                .padding(.leading, 4)

            Spacer(minLength: 0)
        }
        .padding(.top, 2)
    }

    /// Footer glyphs stay muted (quieter than toolbar chrome); the style
    /// supplies the shared hover / press fill and disabled dimming.
    private var footerButtonStyle: MokunIconButtonStyle {
        MokunIconButtonStyle(size: footerControlSize)
    }

    private func footerIcon(_ name: String) -> some View {
        Image(systemName: name)
            .font(MokunType.glyph(footerIconPoint, weight: .semibold))
            .foregroundStyle(MokunTheme.inkMuted)
            .accessibilityHidden(true)
    }

    private func readAloud() {
        if voice.speakingMessageId == message.id {
            voice.toggleReadAloud(messageId: message.id, text: responseMarkdown, api: apiService, sessionId: apiService.displayedSessionId)
            return
        }
        withFullText {
            voice.toggleReadAloud(messageId: message.id, text: $0.markdownText, api: apiService, sessionId: apiService.displayedSessionId)
        }
    }

    private func copyResponse() {
        withFullText { full in
            ChatRichCopy.copyMessage(markdown: full.markdownText, citations: citations)
            copied = true
            copyResetTask?.cancel()
            copyResetTask = Task {
                try? await Task.sleep(for: .seconds(MokunMotion.copiedSeconds))
                guard !Task.isCancelled else { return }
                copied = false
            }
        }
    }

    private func regenerateResponse() {
        guard canRegenerate,
              let userMessageId = precedingUserMessage?.id else { return }
        isRegenerating = true
        let assistantMessageId = message.id
        Task { @MainActor in
            let failure = await apiService.performUserAction(
                method: "regenerateResponse",
                params: ["userMessageId": userMessageId, "assistantMessageId": assistantMessageId],
                fallback: String(localized: "The response could not be regenerated.")
            )
            isRegenerating = false
            if let failure { appState.showToast(failure, isError: true) }
        }
    }

    private func forkFromUserMessage(_ userMessageId: String) {
        Task {
            do {
                let nextId = try await apiService.forkSession(
                    userMessageId: userMessageId,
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
