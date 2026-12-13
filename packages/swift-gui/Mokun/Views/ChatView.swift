// ChatView.swift
// Thin orchestrator — composes Chat/ submodules into the main chat experience.

import AppKit
import SwiftUI

// MARK: - Main Chat View

struct SettlingAssistantReveal: Equatable {
    let assistantMessageId: String
    let text: String
    let reasoning: String?
}

struct ChatView: View {
    @Environment(MokunAPIService.self) var apiService
    @Environment(MokunAppState.self) var appState
    @Environment(WorkspaceEditorStore.self) var editorStore
    @Environment(RuntimeManager.self) var runtimeManager
    @Environment(ChatFilesStore.self) var chatFiles: ChatFilesStore?

    @State var userHasScrolledUp = false
    @State var hasLeftBottom = false
    @State var hasObservedFollowTail = false
    /// From the raw clip metrics: the jump button's threshold is finer than the viewport grain.
    @State var isFarFromLatest = false
    @State var topSentinelVisibleInClip = false
    let topFadeHeight: CGFloat = 30
    let bottomPauseThreshold: CGFloat = 24
    let bottomResumeThreshold: CGFloat = ChatRenderState.followTailThreshold

    @State var terminalTabStore = TerminalTabStore()
    @State var composerCommands = ComposerCommandRelay()
    /// The spoken conversation of the displayed chat; the composer's Speak button starts it.
    @State var talk = TalkModeController()
    @State var voice = VoiceService.shared
    /// Bumped when the shells ended, so the open panel mounts anew with a fresh tab.
    @State var terminalGeneration = 0
    @AppStorage(MokunDefaultsKey.bottomTerminalVisible) var isTerminalVisible = MokunDefaultsKey.Default.bottomTerminalVisible
    @AppStorage(MokunDefaultsKey.workspaceEditorSplitWidth) var editorSplitWidth = MokunDefaultsKey.Default.workspaceEditorSplitWidth
    @Environment(\.shellCompanionLayout) var shellCompanionLayout
    @Environment(\.shellChatColumnWidth) var shellChatColumnWidth
    /// A design project's chat shows the design context start instead of the empty stage.
    @Environment(\.designProjectChat) var designProjectChat
    /// The conversation as the empty stage last saw it: the hand-over to the first turn is the change from it.
    @State var stageSnapshot: EmptyStageSnapshot?
    @State var stageComposerFrame = CGRect.zero
    /// Imported chats are read-only: the composer's place shows a bar that continues them as a new chat.
    @State var importedChat = ImportedChatModel()

    /// Timeline rebuild / settling / windowing — owned by the view model.
    @State var timeline = ChatTimelineViewModel()
    /// Files dragged over the transcript (dropped into the composer).
    @State var isAttachmentDropTargeted = false

    // Track session to reset scroll on session switch
    var sessionId: String { apiService.displayedSessionId ?? "" }

    func liveWorkActivityForDisplayedChat(state: AgentState, edges: ChatLiveEdges) -> WorkActivityBlock? {
        guard edges.showingLiveGeneration else { return nil }
        return buildLiveWorkActivityBlock(
            messages: state.messages,
            generating: state.generating,
            activeTool: edges.activeToolName
        )
    }

    func syncOlderPaginationArmed() {
        timeline.olderPaginationArmed = ChatRenderState.olderPaginationArmed(
            userHasScrolledUp: userHasScrolledUp,
            topSentinelVisible: topSentinelVisibleInClip,
            isLoadingOlder: timeline.isLoadingOlderTranscript,
            prefetchInFlight: timeline.isOlderPrefetchInFlight,
            atDocumentTop: ChatRenderState.isAtDocumentTop(
                documentTopOffset: timeline.clipMetrics.documentTopOffset,
                hasLeftBottom: hasLeftBottom
            )
        )
    }

    /// One older page per run: expand the local window, else fetch a wire page.
    /// The scroll anchor plane holds the reading position across the prepend, so
    /// the next page waits for `olderPaginationTaskId` (which carries the window
    /// size) to restart this task after the layout pass — and the arming guard
    /// then reads a clip that has left the document top.
    @MainActor
    func paginateOlderTranscript() async {
        guard !Task.isCancelled, timeline.olderPaginationArmed else { return }
        let displayBlocks = ChatChromePolicy.blocksBelongToDisplayedSession(
            cachedBlocksSessionId: timeline.cachedBlocksSessionId,
            displayedSessionId: apiService.displayedSessionId
        ) ? timeline.cachedBlocks : []
        let action = ChatRenderState.olderPageAction(
            hasEarlierBlocks: ChatRenderState.hasEarlierBlocks(
                displayBlocks,
                loadedCount: timeline.loadedBlockCount
            ),
            olderAvailable: apiService.currentState?.transcriptOlderAvailable == true,
            loadedCount: timeline.loadedBlockCount,
            totalBlocks: displayBlocks.count
        )
        switch action {
        case .done:
            return
        case .expandUIWindow:
            timeline.loadedBlockCount = ChatRenderState.expandedCount(
                current: timeline.loadedBlockCount,
                increment: 60,
                total: displayBlocks.count
            )
        case .fetchOlderWire:
            await loadOlderTranscriptPage()
        }
    }

    /// Warm exactly one wire page before the reader reaches the 64-point top
    /// boundary. Already cached blocks need no prefetch; keeping the UI window
    /// unchanged prevents a background prepend from shifting visible content.
    @MainActor
    func prefetchOlderTranscriptPage() async {
        guard !Task.isCancelled,
              !timeline.isLoadingOlderTranscript,
              apiService.currentState?.transcriptOlderAvailable == true else { return }
        let displayBlocks = ChatChromePolicy.blocksBelongToDisplayedSession(
            cachedBlocksSessionId: timeline.cachedBlocksSessionId,
            displayedSessionId: apiService.displayedSessionId
        ) ? timeline.cachedBlocks : []
        guard !ChatRenderState.hasEarlierBlocks(displayBlocks, loadedCount: timeline.loadedBlockCount) else { return }
        timeline.beginOlderPrefetch()
        syncOlderPaginationArmed()
        defer {
            timeline.finishOlderPrefetch()
            syncOlderPaginationArmed()
        }
        await loadOlderTranscriptPage(prefetchOnly: true)
    }

    /// Prefetch older wire-window messages when the UI scroll window is exhausted.
    @MainActor
    func loadOlderTranscriptPage(prefetchOnly: Bool = false) async {
        guard apiService.currentState?.transcriptOlderAvailable == true,
              timeline.beginOlderTranscriptLoad() else { return }
        let sessionId = apiService.displayedSessionId
        syncOlderPaginationArmed()
        defer { releaseOlderPageGuard(session: sessionId) }

        guard await fetchAndMergeOlderPage(), await rebuildBlocksAndWait() else { return }
        if prefetchOnly { return }
        timeline.expandLoadedBlockCount(totalHint: max(timeline.cachedBlocks.count, timeline.loadedBlockCount + 60))
    }

    /// Ends this fetch's hold on the older-page guard. A session switch has
    /// already reset it, and the new chat may hold it since.
    @MainActor
    private func releaseOlderPageGuard(session: String?) {
        guard apiService.displayedSessionId == session else { return }
        timeline.endOlderTranscriptLoad()
        syncOlderPaginationArmed()
    }

    /// One wire page before the oldest loaded row, folded into the live state.
    /// The caller holds the older-page guard. False when nothing was merged:
    /// the store has no older rows, the fetch failed (a wire/decode miss is not
    /// "no older rows", so `transcriptOlderAvailable` stays set and a later
    /// attempt can retry) or the chat changed meanwhile.
    @MainActor
    private func fetchAndMergeOlderPage() async -> Bool {
        guard let state = apiService.currentState,
              state.transcriptOlderAvailable,
              let sessionId = apiService.displayedSessionId,
              let oldest = state.messages.min(by: { $0.order < $1.order })?.order else { return false }
        let page: (messages: [StoreMessage], olderAvailable: Bool)
        do {
            page = try await apiService.fetchOlderMessages(sessionId: sessionId, beforeOrder: oldest)
        } catch {
            return false
        }
        guard !Task.isCancelled, apiService.displayedSessionId == sessionId else { return false }
        if page.messages.isEmpty {
            markTranscriptOlderUnavailable()
            return false
        }
        mergeOlderPage(page)
        return true
    }

    /// The one loop that pages older wire rows in while `wanted` holds: find
    /// and the outline jump both run it, under the same guard as scroll
    /// pagination, so no two fetches share a `beforeOrder`. Ends when `wanted`
    /// fails, the page cap is reached, the store has nothing older, a fetch
    /// fails, the chat changes or the task is cancelled. Returns the pages merged.
    @MainActor
    @discardableResult
    func loadOlderPages(
        maxPages: Int? = nil,
        while wanted: () -> Bool,
        afterEachPage: () -> Void = {}
    ) async -> Int {
        let sessionId = apiService.displayedSessionId
        var pages = 0
        while !Task.isCancelled, apiService.displayedSessionId == sessionId {
            let step = ChatRenderState.olderLoopStep(
                wanted: wanted(),
                olderAvailable: apiService.currentState?.transcriptOlderAvailable == true,
                pagesMerged: pages,
                maxPages: maxPages,
                fetchInFlight: timeline.isLoadingOlderTranscript
            )
            switch step {
            case .stop:
                return pages
            case .awaitInFlight:
                await timeline.waitForOlderTranscriptIdle()
            case .fetch:
                guard timeline.beginOlderTranscriptLoad() else { continue }
                syncOlderPaginationArmed()
                let merged = await fetchAndMergeOlderPage()
                releaseOlderPageGuard(session: sessionId)
                guard merged else { return pages }
                pages += 1
                afterEachPage()
            }
        }
        return pages
    }

    /// Builds the timeline from the current messages and waits for it, so a
    /// highlight id set next finds its block. False when superseded.
    @MainActor
    private func rebuildBlocksAndWait() async -> Bool {
        let sessionId = apiService.displayedSessionId
        let previousBuildVersion = timeline.cachedBlocksVersion
        recomputeBlocks()
        let committedVersion = await timeline.waitForBuild(after: previousBuildVersion)
        guard let committedVersion, committedVersion > previousBuildVersion,
              !Task.isCancelled,
              apiService.displayedSessionId == sessionId else { return false }
        return true
    }

    /// Folds a fetched older page into the live state, keeping already-expanded older rows.
    func mergeOlderPage(_ page: (messages: [StoreMessage], olderAvailable: Bool)) {
        guard var live = apiService.stateSnapshot else { return }
        live.messages = AgentStateMerge.messagesPreservingExpandedOlder(
            previous: live.messages,
            incoming: page.messages
        )
        live.transcriptOlderAvailable = page.olderAvailable
        apiService.currentState = live
        apiService.refreshHistoryIsolationFromCurrentState()
    }

    func markTranscriptOlderUnavailable() {
        if var live = apiService.stateSnapshot {
            live.transcriptOlderAvailable = false
            apiService.currentState = live
        }
    }

    // The service advances this epoch on every transcript wire change,
    // including edits to older messages and capped-array replacements.
    var messagesRenderRevision: String {
        guard let state = apiService.currentState else { return "disconnected" }
        return "\(state.sessionId)#\(apiService.historyEpoch)"
    }

    /// Files this chat kept in the project: its cards of earlier turns follow them there.
    var keptRedirects: [String: String] {
        chatFiles?.keptRedirects(for: apiService.displayedSessionId) ?? [:]
    }

    func recomputeBlocks(scrollToBottomWith proxy: ScrollViewProxy? = nil) {
        timeline.recomputeBlocks(
            display: apiService.currentState,
            surfaceMode: appState.surfaceMode,
            displayedSessionId: apiService.displayedSessionId,
            keptRedirects: keptRedirects,
            highlightMessageId: appState.highlightMessageId,
            refreshHistoryIsolation: { sessionId, messages in
                apiService.refreshHistoryIsolationIfNeeded(sessionId: sessionId, messages: messages)
            },
            clearHighlight: { appState.highlightMessageId = nil },
            scrollToBottomWith: proxy,
            pauseAutoFollow: { pauseAutoFollowForUserScroll() },
            scrollToEnd: { proxy in
                scrollToEnd(proxy: proxy, animated: false)
            },
            sessionStillDisplayed: { expected in
                apiService.displayedSessionId == expected
            }
        )
    }

    func blockId(for messageId: String, in blocks: [ChatTimelineItem]) -> String? {
        timeline.blockId(for: messageId, in: blocks)
    }

    func applyFindQuery() {
        timeline.findPagingTask?.cancel()
        timeline.findPagingTask = nil
        let messages = apiService.currentState?.messages ?? []
        timeline.updateFindMatches(messages: messages)
        if let id = timeline.findActiveMessageId {
            appState.highlightMessageId = id
            return
        }
        let needle = timeline.findQuery.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !needle.isEmpty else { return }
        timeline.findPagingTask = Task { await expandFindIntoOlderPages() }
    }

    func stepFind(delta: Int) {
        if let id = timeline.advanceFind(delta: delta) {
            appState.highlightMessageId = id
        }
    }

    func expandFindIntoOlderPages() async {
        let pages = await loadOlderPages(
            maxPages: 20,
            while: { timeline.findPresented && timeline.findMatchIds.isEmpty },
            afterEachPage: { timeline.updateFindMatches(messages: apiService.currentState?.messages ?? []) }
        )
        if pages > 0, !(await rebuildBlocksAndWait()) { return }
        if let id = timeline.findActiveMessageId {
            appState.highlightMessageId = id
        }
    }

    func isMessageLoaded(_ messageId: String) -> Bool {
        apiService.currentState?.messages.contains { $0.id == messageId } == true
    }

    /// Outline click: highlight a built anchor at once, else page older rows in
    /// until the anchor is loaded and built, then highlight it. The highlight is
    /// set only once its block exists, since the consumer leaves an id it
    /// cannot place.
    func revealOutlineAnchor(_ anchorId: String) {
        if blockId(for: anchorId, in: timeline.cachedBlocks) != nil {
            appState.highlightMessageId = anchorId
            return
        }
        timeline.startAnchorJump(to: anchorId) { await pageInAnchor(anchorId) }
    }

    @MainActor
    private func pageInAnchor(_ anchorId: String) async {
        let sessionId = apiService.displayedSessionId
        await loadOlderPages(while: { !isMessageLoaded(anchorId) })
        guard !Task.isCancelled, apiService.displayedSessionId == sessionId, isMessageLoaded(anchorId) else { return }
        if blockId(for: anchorId, in: timeline.cachedBlocks) == nil {
            guard await rebuildBlocksAndWait() else { return }
        }
        guard blockId(for: anchorId, in: timeline.cachedBlocks) != nil else { return }
        appState.highlightMessageId = anchorId
    }

    var body: some View {
        GeometryReader { proxy in
            // Widths come from the shell's `MainShellLayout` so an open editor
            // collapses columns before it squeezes the transcript.
            let split = shellCompanionLayout
            let showsEditor = appState.surfaceMode == .code && editorStore.isPanelVisible
                && split.presentation != .none
            let chatVisible = !showsEditor || split.showsChat
            let editorVisible = showsEditor && split.showsCompanion
            let isSplit = showsEditor && split.presentation == .split
            let chatColumnWidth = showsEditor ? split.chatLayoutWidth : (shellChatColumnWidth ?? proxy.size.width)
            // Overlaid, not stacked: a hidden exclusive pane keeps its layout width.
            ZStack(alignment: .topLeading) {
                chatColumn(availableHeight: proxy.size.height)
                    .frame(width: chatColumnWidth)
                    // A column change (sidebar, inspector, Canvas, browser, editor)
                    // arrives in the shell's animated transaction. The column lays
                    // out once at its final width instead: animated, the composer's
                    // `ViewThatFits` swapped layouts mid-flight and its buttons sat
                    // scattered until the (main-thread bound) animation caught up,
                    // and the transcript re-wrapped at every width in between,
                    // wider than its column for the whole catch-up. `proxy` is
                    // already the animated width, so the final one comes from the
                    // shell (editor split, or `shellChatColumnWidth` beside a
                    // Canvas / the Design preview).
                    .animation(nil, value: chatColumnWidth)
                    .frame(maxHeight: .infinity)
                    .opacity(chatVisible ? 1 : 0)
                    .allowsHitTesting(chatVisible)
                    .accessibilityHidden(!chatVisible)
                    .frame(maxWidth: .infinity, alignment: .leading)

                if showsEditor {
                    // The editor is an inset card beside the chat, inside the sheet.
                    WorkspaceEditorPanel()
                        .shellFloatingCard(.inset)
                        .padding(.horizontal, ShellCardMetrics.inset)
                        .padding(.bottom, ShellCardMetrics.inset + ShellCardMetrics.backDepthInset)
                        .shellCompanionColumn(
                            width: split.companionLayoutWidth,
                            height: proxy.size.height,
                            isShown: editorVisible,
                            handle: isSplit
                                ? ShellColumnResizeHandle(
                                    width: $editorSplitWidth,
                                    minimum: ShellCompanion.editor.minimumWidth,
                                    maximum: split.chatWidth + split.companionWidth - MainShellLayout.companionChatMinWidth,
                                    standard: ShellCompanion.editor.standardWidth,
                                    growth: .leading,
                                    accessibilityLabel: String(localized: "Resize editor")
                                ) : nil
                        )
                }
            }
            .frame(width: proxy.size.width, height: proxy.size.height)
        }
        .environment(\.composerCommands, composerCommands)
        .environment(talk)
        .mokunSheet(item: Binding(get: { voice.consentRequest }, set: { if $0 == nil { voice.declineConsent() } })) { request in
            SpeechConsentSheet(
                request: request,
                onAccept: { Task { await voice.resolveConsent(accepted: true, api: apiService) } },
                onCancel: { voice.declineConsent() }
            )
        }
        .onChange(of: apiService.displayedSessionId) { _, _ in talk.stop() }
        .onChange(of: voice.readAloudFailure) { _, failure in
            guard let failure else { return }
            appState.showToast(failure, isError: true)
            voice.dismissReadAloudFailure()
        }
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.willTerminateNotification)) { _ in talk.stop() }
        .environment(\.chatEscapeClaimed, timeline.findPresented)
        .onChange(of: runtimeManager.port) { _, _ in endTerminalShells() }
        .onDisappear {
            talk.stop()
            endTerminalShells()
        }
        .onAppear {
            NotificationCenter.default.post(name: .mokunFocusChatComposer, object: nil)
        }
        .onReceive(NotificationCenter.default.publisher(for: .mokunFindInThread)) { _ in
            guard appState.presentedModal == nil else { return }
            // ⌘F while typing in the workspace editor searches the file, not the thread.
            if let editor = NSApp.keyWindow?.firstResponder as? WorkspaceCodeTextView {
                let item = NSMenuItem()
                item.tag = Int(NSTextFinder.Action.showFindInterface.rawValue)
                editor.performTextFinderAction(item)
                return
            }
            timeline.presentFind()
            applyFindQuery()
        }
    }

    @ViewBuilder
    func chatColumn(availableHeight: CGFloat) -> some View {
        let snapshot = emptyStageSnapshot
        // Talk mode has its own stage: no greeting, no starters, no lifted composer.
        let showsStage = snapshot.isEmpty && !designProjectChat && !talk.isActive
        let stagePlays = EmptyStageTransition.plays(from: stageSnapshot, to: snapshot)
        VStack(spacing: 0) {
            ConnectionLossNotice(
                isLost: ChatChromePolicy.connectionLost(
                    hasLiveState: apiService.scope != nil,
                    isConnected: apiService.isConnected,
                    runtimeState: runtimeManager.state
                )
            ) {
                Task { @MainActor in
                    _ = try? await apiService.getState()
                }
            }

            if talk.isActive {
                TalkModeView(
                    talk: talk,
                    state: apiService.turnState,
                    awaitsAnswer: apiService.chromeState?.pendingPermission != nil || apiService.chromeState?.pendingUserInput != nil
                )
            } else {
                transcriptRegion(showsStage: showsStage, stagePlays: stagePlays)
            }

            AgentStartingDock()

            VStack(spacing: 0) {
                // Stands on the composer's top-trailing edge in its own strip;
                // off unless enabled in Appearance.
                CompanionPetPerch(talking: talk.isActive)
                    .zIndex(1)
                if let starting = appState.startingWorkspaceName {
                    StartingWorkspaceBar(name: starting)
                } else if let imported = importedChat.imported(for: apiService.displayedSessionId, cached: apiService.cachedSessions) {
                    ImportedChatBar(session: imported)
                } else {
                    ComposerGitStrip()
                    ChatInputView()
                        .environment(\.composerWindowHeight, availableHeight)
                        .environment(\.composerRoomSpace, EmptyStageSpace.name)
                        .fixedSize(horizontal: false, vertical: true)
                        .emptyStageComposer(frame: $stageComposerFrame)
                }
            }
            .coordinateSpace(.named(EmptyStageGroupSpace.name))
            .emptyStageSlot(
                mode: appState.surfaceMode,
                incognito: apiService.currentState?.incognito == true,
                isEmpty: showsStage,
                plays: stagePlays,
                composer: stageComposerFrame
            )
            .frame(maxWidth: MokunTheme.composerMaxWidth)
            .windowAxisCentered()
            .padding(.horizontal, 24)
            .padding(.top, 8)
            .padding(.bottom, EmptyStagePlacement.columnBottomInset)
            // In talk mode the composer slot holds the talk controls (ChatInputView.composerOrTalkRow).

            VStack(spacing: 0) {
                if isTerminalVisible && appState.surfaceMode.capabilities.showsTerminal {
                    // Back shell card, inset like the editor card beside it.
                    BottomTerminalPanel(
                        store: terminalTabStore,
                        isVisible: $isTerminalVisible,
                        workspaceRoot: apiService.scope?.workspaceRoot,
                        maximumHeight: max(
                            0,
                            MainShellLayout.terminalMaximumHeight(availableHeight: availableHeight)
                                - terminalCardVerticalInset
                        )
                    )
                    .id(terminalGeneration)
                    .shellFloatingCard(.inset)
                    .padding(.horizontal, ShellCardMetrics.inset)
                    .padding(.bottom, ShellCardMetrics.inset + ShellCardMetrics.backDepthInset)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                }
            }
            .animation(MokunMotion.standard, value: isTerminalVisible)
        }
        .coordinateSpace(.named(EmptyStageSpace.name))
        .onChange(of: snapshot, initial: true) { _, next in stageSnapshot = next }
        .task(id: apiService.displayedSessionId) {
            await importedChat.load(sessionId: apiService.displayedSessionId, cached: apiService.cachedSessions, apiService: apiService)
        }
    }

    func transcriptRegion(showsStage: Bool, stagePlays: Bool) -> some View {
        chatScrollRegion
            .emptyStageReveal(isEmpty: showsStage, plays: stagePlays)
            .chatAttachmentDropTarget(isTargeted: $isAttachmentDropTargeted)
            .overlay {
                ChatOutlineOverlay(
                    timeline: timeline,
                    hasLeftBottom: hasLeftBottom,
                    onRevealAnchor: { revealOutlineAnchor($0) }
                )
            }
            .overlay(alignment: .topTrailing) {
                // Floating find card over the transcript's top edge.
                ZStack(alignment: .topTrailing) {
                    if timeline.findPresented {
                        ChatTranscriptFindBar(
                            timeline: timeline,
                            onQueryChange: { applyFindQuery() },
                            onNext: { stepFind(delta: 1) },
                            onPrevious: { stepFind(delta: -1) },
                            onDismiss: { timeline.dismissFind() }
                        )
                        .padding(.top, 10)
                        .padding(.horizontal, 16)
                        .transition(.opacity.combined(with: .offset(y: -6)))
                    }
                }
                .animation(MokunMotion.standard, value: timeline.findPresented)
            }
    }

    /// The shells run on the runtime that was active when they started. When the
    /// port changes (switch, stop, crash) or the chat leaves the screen they end
    /// while that runtime's address is still the shell client's; the panel then
    /// opens a fresh tab on whatever runtime comes next.
    func endTerminalShells() {
        terminalTabStore.stopAll()
        terminalTabStore.tabs.removeAll()
        terminalTabStore.activeTabId = nil
        if runtimeManager.port != nil { terminalGeneration += 1 }
    }

    /// Outer inset of the floating terminal card, kept out of its height cap.
    var terminalCardVerticalInset: CGFloat { ShellCardMetrics.inset + ShellCardMetrics.backDepthInset }
}
