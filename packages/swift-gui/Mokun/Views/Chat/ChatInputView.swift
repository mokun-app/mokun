// Chat/ChatInputView.swift
// Chat input — the composer card (context strip, field, bar) with the dock attached above it.

import SwiftUI
import AppKit

// MARK: - Chat Input View

struct ChatInputView: View {
    @Environment(MokunAPIService.self) var apiService
    @Environment(MokunAppState.self) var appState
    @Environment(GitStripStore.self) var gitStrip
    /// Element references (browser pick, Design Ask in chat) waiting for this composer.
    @Environment(ComposerReferenceInbox.self) var referenceInbox
    @Environment(RuntimeManager.self) var runtimeManager
    @Environment(ChatProjectStore.self) var chatProjects: ChatProjectStore?
    @Environment(AgentsBackgroundModel.self) var agentsBackground: AgentsBackgroundModel?
    @Environment(\.composerProfile) var composerProfile
    /// The Design tab's hand-off prompt waits here for the Code tab.
    @Environment(DesignTabStore.self) var designStore: DesignTabStore?
    @State var voice = VoiceService.shared
    /// Talk mode of the chat this composer belongs to; absent on a start page.
    @Environment(TalkModeController.self) var talk: TalkModeController?
    /// Text, files and edit state; the chat column hands in the one that outlasts this view.
    @State var composer: ComposerDraftState
    @State var queueModel = ComposerQueueViewModel()
    @State var approvalModel = ApprovalModeViewModel()
    /// Asks before a picked working folder joins the document index.
    @State var folderConfirm = FolderIndexConfirmationModel()
    @AppStorage(MokunDefaultsKey.chatFontSize) var chatFontSize: Double = MokunDefaultsKey.Default.chatFontSize
    @AppStorage(MokunDefaultsKey.showTokenCounts) var showTokenCounts: Bool = MokunDefaultsKey.Default.showTokenCounts

    @State var showingFilePicker = false
    @State var composerPlaceholder: String = ""
    /// The Design tab's picked element is being admitted for the message that is about to go.
    @State var isAdmittingReference = false

    // Optimistic stop: set true immediately on tap so the UI responds before
    // the WebSocket round-trip from the runtime confirms generating=false.
    @State var isStoppingLocally = false
    /// The finished plan the user sent a message past; the dock hides it while the todos still match.
    @State var dismissedPlan: String?
    @State var permissionQueue = SerialTaskQueue()
    /// Pin / skill saves run in tap order; a refresh from the runtime never overlaps a newer one.
    @State var composerSaveQueue = SerialTaskQueue()
    @State var mcpRefreshSlot = LatestTaskSlot()
    @State var composerSavesInFlight = 0
    /// Width the column offers the card, and what the bar needs at each tier (`ComposerTierMeter`);
    /// the bar drops labels in tiers until it fits.
    @State var cardWidth: CGFloat = 0
    @State var barNeeds: [ComposerWidthTier: CGFloat] = [:]
    /// Room between the top of the chat column and the card; the floating panels stay inside it.
    @State var roomAbove: CGFloat = .infinity
    @Environment(\.composerRoomSpace) var roomSpace
    @State var fieldFocused = false
    @State var fieldExpanded = false
    @State var fieldContentHeight: CGFloat = 0
    @Environment(\.composerWindowHeight) var windowHeight
    @Environment(\.composerCommands) var composerCommands
    /// Set on a start page: the composer then belongs to no chat yet (`ChatInputView+Start.swift`).
    @Environment(\.composerStart) var composerStart

    init(composer: ComposerDraftState? = nil) {
        _composer = State(initialValue: composer ?? ComposerDraftState())
    }

    var viewModel: ChatInputViewModel { composer.model }
    var pendingAttachments: [PendingAttachment] {
        get { composer.pendingAttachments }
        nonmutating set { composer.pendingAttachments = newValue }
    }
    var editingMessageId: String? { composer.editingMessageId }

    var isGenerating: Bool {
        if composerStart != nil { return false }
        if isStoppingLocally { return true }   // keep Stop visible during the round-trip
        return apiService.chromeState?.generating ?? false
    }

    var composerQueue: [ComposerQueueItem] {
        if composerStart != nil { return [] }
        return apiService.chromeState?.composerQueue ?? []
    }

    /// Provider of this chat's own model pick; the settings provider only seeds new chats.
    var pickProvider: String {
        if composerStart != nil { return viewModel.draftModel?.provider ?? apiService.cachedSettings?.liveProviderId ?? "" }
        if let provider = apiService.chromeState?.activeProvider, !provider.isEmpty {
            return provider
        }
        return apiService.cachedSettings?.liveProviderId ?? ""
    }

    /// The Design tab's picked element, a provisional chip in this composer (`DesignChatReference`).
    var designChatReference: DesignChatReference? {
        composerProfile == .design ? designStore?.chatReference(forChat: apiService.displayedSessionId) : nil
    }

    /// The shown model is empty: sending would only end in the runtime's "No provider selected".
    var lacksModel: Bool {
        let status = composerStart != nil ? draftStatus : apiService.chromeState.map(ComposerStatus.init)
        return ComposerNoModel.lacksModel(activeModel: status?.activeModel)
    }

    /// Where a send with no model goes; the draft stays in the box.
    func chooseModel() {
        switch ComposerNoModel.place(hasChoices: !modelPickerGroups.isEmpty) {
        case .providers: appState.presentSettings(.providers)
        case .modelPicker: appState.modelPickerRequest += 1
        }
    }

    var canSend: Bool {
        if let composerStart { return startCanSend(composerStart) }
        return ChatInputDraftBuilder.canSend(
            inputText: viewModel.inputText,
            attachments: pendingAttachments,
            isConnected: apiService.isConnected
        )
    }

    var body: some View {
        applyChatInputNotifications(applyChatInputStateObservers(composerOrTalkRow))
            .folderIndexConfirmation(folderConfirm)
            .task(id: apiService.isConnected) {
                if apiService.isConnected, composerStart == nil { await talk?.refreshAvailability(api: apiService) }
            }
    }

    /// In talk mode the field gives way to the talk controls: the conversation is spoken.
    @ViewBuilder
    var composerOrTalkRow: some View {
        if let talk, talk.isActive, let status = apiService.chromeState.map(ComposerStatus.init) {
            VStack(spacing: 8) {
                // An approval or a question would otherwise wait unseen behind the being.
                dock(asksOnly: true)
                TalkDock(talk: talk) {
                    ComposerModelThinkingChip(
                        status: status,
                        isConnected: apiService.isConnected,
                        tier: tier,
                        showsThinking: appState.surfaceMode.capabilities.showsThinkingControls,
                        thinkingMode: effectiveThinkingMode,
                        thinkingCapabilities: thinkingCapabilities,
                        isSavingThinking: viewModel.isSavingThinkingMode,
                        onSelectThinking: setThinkingMode,
                        catalogGroups: modelPickerGroups,
                        liveProvider: pickProvider,
                        isSavingModel: viewModel.isSavingCatalogModel,
                        onSelectModel: setCatalogModel,
                        onOpenProviders: { appState.presentProviders(.allModels) }
                    )
                }
            }
        } else {
            composerShell
        }
    }

    var composerShell: some View {
        VStack(alignment: .leading, spacing: 0) {
            // A design chat's jobs for Mokun wait above the empty field.
            if composerProfile == .design, let designStore, viewModel.inputText.isEmpty {
                DesignJobSuggestions(store: designStore)
            }
            composerCard
        }
        // The width the column offers, read from a layout that reports its proposal: the card itself
        // reports what its content needs, and a tier chosen from that never lets a narrow column shrink it.
        .modifier(OfferedWidth(width: $cardWidth))
        .background(alignment: .topLeading) {
            ComposerTierMeter(needs: $barNeeds) { composerBar(tier: $0) }
        }
        // The composer draws its own focus: the field's ring, never a button's.
        .focusEffectDisabled()
        .fileImporter(
            isPresented: $showingFilePicker,
            allowedContentTypes: ChatAttachmentSupport.allowedContentTypes,
            allowsMultipleSelection: true,
            onCompletion: handleFileImporterResult
        )
        .onChange(of: viewModel.inputText) { old, v in handleTextChange(v, previous: old) }
    }

    var tier: ComposerWidthTier { ComposerWidthTier.widest(fitting: cardWidth, needs: barNeeds) }

    /// Everything of the message in one card — what waits on the user (the dock), what travels with
    /// the message, the field, the bar.
    var composerCard: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.composer, style: .continuous)
        return VStack(alignment: .leading, spacing: 0) {
            composerDock
            composerContextStrip
            composerField
            composerBar(tier: tier)
                .padding(.horizontal, ComposerWidthTier.barInset)
                .padding(.top, 6)
                .padding(.bottom, 8)
        }
        .background(shape.fill(MokunTheme.panelBackground))
        .overlay(shape.stroke(fieldFocused ? MokunTheme.accentFill.opacity(MokunOpacity.dimmed) : MokunTheme.border, lineWidth: 1))
        .overlay {
            if fieldFocused {
                shape.stroke(MokunTheme.accentFill.opacity(MokunOpacity.tint), lineWidth: 3).padding(-1.5)
            }
        }
        // The top surface lifts like a paper card; `popover` stays for what really floats over the page.
        .mokunElevation(.float)
        .overlay(alignment: .topLeading) { floatingSuggestions }
        .onGeometryChange(for: CGFloat.self) { [roomSpace] proxy in
            roomSpace.isEmpty ? .infinity : proxy.frame(in: .named(roomSpace)).minY
        } action: { roomAbove = $0 }
        .animation(MokunMotion.quick, value: fieldFocused)
    }

    private static let panelGap: CGFloat = 8

    /// The slash palette and the file mentions float over the transcript above
    /// the card, so the field stays where the cursor is.
    @ViewBuilder
    private var floatingSuggestions: some View {
        Group {
            if viewModel.showCommandPalette {
                ComposerCommandPalette(
                    suggestions: viewModel.commandSuggestions,
                    selectedIndex: viewModel.commandSelection,
                    onSelect: { acceptCommand($0) }
                )
            } else if viewModel.showAgentPalette {
                ComposerAgentPalette(
                    suggestions: viewModel.agentSuggestions,
                    selectedIndex: viewModel.agentSelection,
                    onSelect: { acceptAgent($0) }
                )
            } else if viewModel.showAutocomplete {
                FileAutocompletePopup(
                    suggestions: viewModel.autocompleteSuggestions,
                    selectedIndex: viewModel.autocompleteSelection,
                    isSearching: viewModel.isSearchingFiles,
                    onSelect: { acceptSuggestion($0) }
                )
                .padding(.leading, 8)
            }
        }
        // An overlay is offered the card's height; the panels take their own, up to the room above the card
        // (the gap to it and the same margin at the column's top).
        .modifier(PanelHeightCap(room: roomAbove - 2 * Self.panelGap))
        .alignmentGuide(.top) { $0[.bottom] + Self.panelGap }
        .transition(.opacity.combined(with: .offset(y: 6)))
    }

    var composerField: some View {
        let max = ComposerLayoutBudget.fieldMaxHeight(windowHeight: windowHeight, expanded: fieldExpanded)
        @Bindable var model = composer.model
        return ZStack(alignment: .topTrailing) {
            ChatTextEditor(
                text: $model.inputText,
                onSend: sendMessage,
                onAutocompleteEvent: handleAutocompleteEvent,
                isAutocompleteActive: viewModel.showAutocomplete && !viewModel.showAgentPalette,
                onCommandEvent: handleCommandEvent,
                isCommandPaletteActive: viewModel.showCommandPalette || viewModel.showAgentPalette,
                onAttachmentImport: ingestAttachmentImport,
                placeholder: inputPlaceholder,
                fontSize: chatFontSize,
                workingFolder: apiService.scope?.workingFolder,
                maxHeight: max,
                minHeight: fieldExpanded ? max : ComposerLayoutBudget.fieldMinHeight,
                onEscape: editingMessageId == nil ? nil : { composer.endEdit() },
                onFocusChange: { fieldFocused = $0 },
                onContentHeightChange: { fieldContentHeight = $0 },
                onComposingChange: { composer.setComposing($0) }
            )
            .fixedSize(horizontal: false, vertical: true)

            if ComposerLayoutBudget.showsExpandToggle(contentHeight: fieldContentHeight, expanded: fieldExpanded) {
                expandToggle
            }
        }
        .padding(.horizontal, 6)
        .padding(.top, 6)
    }

    private var expandToggle: some View {
        Button { withAnimation(MokunMotion.standard) { fieldExpanded.toggle() } } label: {
            Image(systemName: fieldExpanded
                ? "arrow.down.right.and.arrow.up.left"
                : "arrow.up.left.and.arrow.down.right")
                .font(MokunType.glyph(MokunIconSize.inline, weight: .medium))
                .accessibilityHidden(true)
        }
        .buttonStyle(MokunIconButtonStyle(size: MokunControlSize.miniIcon, cornerRadius: MokunRadius.row))
        .padding(.top, 2)
        .padding(.trailing, 2)
        .help(fieldExpanded ? String(localized: "Collapse editor") : String(localized: "Expand editor"))
        .accessibilityLabel(fieldExpanded ? String(localized: "Collapse editor") : String(localized: "Expand editor"))
    }

    var composerContextStrip: some View {
        let capabilities = appState.surfaceMode.capabilities
        let folder = composerStart != nil ? nil : apiService.scope?.workingFolder.flatMap { $0.isEmpty ? nil : $0 }
        return ComposerContextStrip(
            tier: tier,
            accessory: composerStart?.accessory,
            project: composerStart != nil ? nil : ComposerProjectContext.project(
                mode: appState.surfaceMode,
                isDesignComposer: composerProfile == .design,
                isIncognito: apiService.scope?.incognito == true,
                workspaceRoot: apiService.scope?.workspaceRoot,
                projects: chatProjects?.chatTabProjects ?? []
            ),
            folder: capabilities.showsWorkingFolder ? folder : nil,
            onShowFolder: { NotificationCenter.default.post(name: .mokunShowExplorer, object: nil) },
            onChangeFolder: pickWorkingFolder,
            skills: startless(viewModel.composerSkills),
            activeSkillNames: composerStart != nil ? [] : (apiService.chromeState?.activeSkills ?? []).map(\.name),
            showsSkillsAndMcp: composerStart == nil && capabilities.showsComposerSkillsAndMcp,
            onInvokeSkill: invokeComposerSkill,
            onOpenSkillsSettings: { appState.presentCustomize(.skills) },
            mcpServers: startless(viewModel.composerMcpServers),
            pinnedMcp: composerStart != nil ? [] : viewModel.chatMcpServers,
            isSavingMcp: viewModel.isSavingChatMcpServers,
            onToggleMcp: toggleMcpServer,
            onOpenMcpSettings: { appState.presentCustomize(.mcp) },
            attachments: pendingAttachments,
            designReference: designChatReference?.chip,
            onRemoveDesignReference: { designStore?.select.dismissChatReference() },
            onRemoveAttachment: removeAttachment,
            command: activeComposerCommand,
            onRemoveCommand: removeActiveComposerCommand,
            editingMessageId: editingMessageId,
            onCancelEdit: { composer.endEdit() }
        )
    }

    func composerBar(tier: ComposerWidthTier) -> some View {
        ChatInputToolbar(
            mode: appState.surfaceMode,
            status: composerStart != nil ? draftStatus : apiService.chromeState.map(ComposerStatus.init),
            isConnected: composerStart != nil || apiService.isConnected,
            isGenerating: isGenerating,
            isStoppingLocally: isStoppingLocally,
            canSend: canSend,
            isRecording: voice.isRecording,
            chatThinkingMode: effectiveThinkingMode,
            isSavingThinkingMode: viewModel.isSavingThinkingMode,
            showsContext: composerStart == nil,
            thinkingCapabilities: thinkingCapabilities,
            chatMcpServers: composerStart != nil ? [] : viewModel.chatMcpServers,
            isSavingChatMcpServers: viewModel.isSavingChatMcpServers,
            composerMcpServers: startless(viewModel.composerMcpServers),
            composerSkills: startless(viewModel.composerSkills),
            showTokenCounts: showTokenCounts,
            onAttach: { showingFilePicker = true },
            onPickWorkingFolder: pickWorkingFolder,
            onToggleDictation: toggleDictation,
            talkAvailability: talkAvailability,
            onStartTalk: startTalk,
            onStop: stopGeneration,
            onSend: sendMessage,
            onSetThinkingMode: setThinkingMode,
            onToggleMcpServer: toggleMcpServer,
            onInvokeSkill: invokeComposerSkill,
            onOpenMcpSettings: { appState.presentCustomize(.mcp) },
            onOpenSkillsSettings: { appState.presentCustomize(.skills) },
            tier: tier,
            inputLevel: voice.inputLevel,
            recordingStartedAt: voice.recordingStartedAt,
            canInsertCommand: viewModel.inputText.isEmpty,
            onInsertCommandTrigger: insertCommandTrigger,
            onInsertFileTrigger: insertFileTrigger,
            catalogGroups: modelPickerGroups,
            liveProvider: pickProvider,
            isSavingCatalogModel: viewModel.isSavingCatalogModel,
            onSelectCatalogModel: setCatalogModel,
            onOpenProvidersSettings: { appState.presentProviders(.allModels) },
            approvalMode: displayedApprovalMode,
            onSetApprovalMode: setApprovalMode,
            // Where a chat may hold a working folder, the mode exists only once one is attached.
            showsApprovalMode: !appState.surfaceMode.capabilities.showsWorkingFolder
                || (composerStart == nil && apiService.scope?.workingFolder?.isEmpty == false)
        )
    }

    /// Until the runtime is connected the availability cannot be read, and a start would only fail.
    var talkAvailability: TalkModeController.Availability {
        let known = talk?.availability ?? .unknown
        if known == .unknown, !apiService.isConnected {
            return .unavailable(reason: String(localized: "Mokun is not connected to its runtime yet."))
        }
        return known
    }

    func startTalk() {
        guard let talk else { return }
        let session = apiService.displayedSessionId
        Task { await talk.start(api: apiService, voice: voice, sessionId: session) }
    }

    func toggleDictation() {
        let draft = composer
        let started = voice.isRecording ? nil : draft.beginDictation()
        voice.toggleDictation { transcript in
            if let started { draft.finishDictation(transcript, of: started) }
        }
    }

    /// Brings the field to the chat on screen; a start page's composer belongs to none.
    func stopDictationUnasked() {
        composer.stopUnasked(
            isRecording: { [voice] in voice.isRecording }, stop: { voice.stopDictation() },
            clearError: { [voice] in voice.dictationError = nil }
        )
    }

    func showDisplayedChat() {
        guard composerStart == nil else { return }
        let previous = composer.sessionId
        guard let dropped = composer.show(apiService.displayedSessionId) else { return }
        detachRegisteredAttachments(dropped)
        viewModel.adoptComposerMcpPins(from: previous, to: composer.sessionId)
        if composer.dictatesElsewhere {
            if voice.isRecording {
                stopDictationUnasked()
            } else {
                composer.abandonStart { voice.cancelPendingDictationStart() }
            }
        }
    }

    func applyChatInputStateObservers<V: View>(_ view: V) -> some View {
        applyApprovalModeObservers(
            applyChatInputPinObservers(
                applyChatInputHitlObservers(
                    applyChatInputSessionObservers(view)
                )
            )
        )
    }

    func applyChatInputSessionObservers<V: View>(_ view: V) -> some View {
        view
            .onAppear { composer.viewAppeared(); registerComposerCommands(); handleComposerAppear() }
            // A dictation never runs on without the field it writes into.
            .onDisappear {
                composer.viewDisappeared(
                    isRecording: { [voice] in voice.isRecording }, stop: { [voice] in voice.stopDictation() },
                    clearError: { [voice] in voice.dictationError = nil },
                    cancelPendingStart: { voice.cancelPendingDictationStart() }
                )
            }
            // Settings / Providers may have changed the catalog or thinking mode.
            .onChange(of: appState.presentedModal) { _, modal in
                if modal == nil { loadThinkingMode() }
            }
            .onChange(of: apiService.isConnected) { _, connected in
                if connected {
                    loadThinkingMode()
                    refreshComposerCommands()
                    loadComposerSkills()
                    Task { await refreshComposerMcpServers() }
                }
            }
            .onChange(of: apiService.chromeState?.generating) { _, generating in
                if generating != nil { isStoppingLocally = false }
            }
    }

    func applyChatInputHitlObservers<V: View>(_ view: V) -> some View {
        view
            .onChange(of: apiService.chromeState?.pendingUserInput?.id) { _, _ in
                dismissCommandPalette()
                dismissAutocomplete()
            }
            .onChange(of: apiService.chromeState?.pendingPermission?.toolCallId) { _, _ in
                dismissCommandPalette()
                dismissAutocomplete()
            }
            .onChange(of: voice.partialTranscript) { _, transcript in
                guard voice.isRecording else { return }
                composer.showDictation(transcript)
            }
            // The microphone can start after its chat was left.
            .onChange(of: voice.isRecording) { _, recording in
                if !recording { composer.endDictation() }
                if recording, composer.dictatesElsewhere { stopDictationUnasked() }
            }
    }

    func applyChatInputPinObservers<V: View>(_ view: V) -> some View {
        view
            .onChange(of: apiService.skillListUpdateCount) { _, _ in
                refreshComposerCommands()
                loadComposerSkills()
            }
            .onChange(of: apiService.chromeState?.toolDiagnostics?.mcpConfiguredServerNames) { _, _ in
                Task { await refreshComposerMcpServers() }
            }
            .onChange(of: apiService.chromeState?.toolDiagnostics?.mcpConnectedServerNames) { _, _ in
                Task { await refreshComposerMcpServers() }
            }
            .onChange(of: apiService.chromeState?.sessionChatMcpServers) { _, _ in
                applySessionPinsFromRuntime()
            }
            .onChange(of: apiService.pendingSwitchSessionId == nil) { _, settled in
                if settled { applySessionPinsFromRuntime() }
            }
            // Keyed on the displayed chat: staged input belongs to the
            // conversation it was staged in, so focusing another chat (even
            // while this one keeps running) resets it.
            // Composer MCP pins are session-scoped — first live sessionId is
            // the same chat getting an identity, not a reset.
            .onChange(of: apiService.displayedSessionId) { _, _ in
                showDisplayedChat()
                isStoppingLocally = false
                applySessionPinsFromRuntime()
                refreshComposerPlaceholder()
                refreshComposerCommands()
                Task { await refreshComposerMcpServers() }
            }
            .onChange(of: appState.surfaceMode) { _, mode in
                viewModel.applySurfaceMode(mode)
                adoptCodeHandoff()
                refreshComposerPlaceholder()
                refreshComposerCommands()
            }
            .onChange(of: codeRuntimeFolder) { _, _ in adoptCodeHandoff() }
            .onChange(of: appState.pendingComposerPrefill) { _, _ in adoptOnboardingPrefill() }
            // The runtime names the submit's topic once it has read it.
            .onChange(of: apiService.chromeState?.submitTopic) { _, _ in refreshComposerPlaceholder() }
    }

    func handleComposerAppear() {
        showDisplayedChat()
        viewModel.applySurfaceMode(appState.surfaceMode)
        adoptComposerReferences()
        adoptCodeHandoff()
        adoptOnboardingPrefill()
        viewModel.fileSource = apiService
        refreshComposerCommands()
        refreshComposerPlaceholder()
        loadThinkingMode()
        applySessionPinsFromRuntime()
        loadChatMcpServers()
        loadComposerSkills()
    }
}
