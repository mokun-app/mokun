import MokunGUIKit
import SwiftUI
import AppKit

extension ChatView {
    @ViewBuilder
    func chatTimelineBody(proxy: ScrollViewProxy) -> some View {
        let viewport = timeline.viewport
        let chatContainerHeight = viewport.visibleHeight
        let chatDocumentTopOffset = viewport.documentTopOffset
        let distanceFromBottom = viewport.distanceFromBottom

        // Outer VStack carries .frame(maxWidth: .infinity); inner VStack is capped at
        // contentColumnWidth. Two views, one frame each — avoids the double
        // .frame(maxWidth:) recursive layout storm. Layout viewport: virtualize from the
        // clip-normalized document-top offset; pin the tail while auto-following. The
        // scroll anchor plane keeps the clip still while rows above it change height.
        VStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 0) {
                if let state = apiService.currentState {
                    // The running turn as edge values: this body is not woken per
                    // token. `LiveTurnHost` below is the only reader of the stream.
                    let liveTurn = apiService.liveTurn
                    let edges = ChatLiveEdges(
                        generating: state.generating,
                        live: liveTurn,
                        lastAssistantHasTurnPresentation: apiService.transcriptFacts.lastAssistantHasTurnPresentation
                    )
                    let isGeneratingFlag = edges.showingLiveGeneration
                    if designProjectChat && !timeline.cachedHasRealContent && !isGeneratingFlag {
                        DesignStartWithContext()
                            .padding(.top, 48)
                            .padding(.bottom, 24)
                    }

                    // Only paint blocks that belong to the currently displayed
                    // session — never the previous chat's, mid-switch (see
                    // timeline.cachedBlocksSessionId).
                    let displayBlocks = ChatChromePolicy.blocksBelongToDisplayedSession(
                        cachedBlocksSessionId: timeline.cachedBlocksSessionId,
                        displayedSessionId: apiService.displayedSessionId
                    ) ? timeline.cachedBlocks : []
                    let olderAvailable = state.transcriptOlderAvailable
                    let hasEarlierBlocks = ChatRenderState.hasEarlierBlocks(
                        displayBlocks,
                        loadedCount: timeline.loadedBlockCount
                    )
                    let hasEarlier = hasEarlierBlocks || olderAvailable
                    let transcriptRevision = messagesRenderRevision
                    let visualPlanKey = ChatVisualTimelinePlanCacheKey(
                        displayedSessionId: apiService.displayedSessionId,
                        transcriptRevision: transcriptRevision,
                        historyEpoch: apiService.historyEpoch,
                        blocksVersion: timeline.cachedBlocksVersion,
                        loadedBlockCount: timeline.loadedBlockCount,
                        isGenerating: isGeneratingFlag,
                        activeToolName: edges.activeToolName
                    )
                    let visualPlan = timeline.visualPlan(for: visualPlanKey) {
                        ChatVisualTimelinePlan.build(
                            cachedBlocks: displayBlocks,
                            loadedCount: timeline.loadedBlockCount,
                            liveWork: liveWorkActivityForDisplayedChat(state: state, edges: edges),
                            isGenerating: isGeneratingFlag
                        )
                    }

                    if hasEarlier {
                        // Chrome at the document start. Paging is armed from
                        // clip geometry (and this probe as extra confirmation)
                        // in `attachChatScrollLifecycle` — not from this
                        // row's `.task`, which unmounted when the flag was false.
                        HStack(spacing: 8) {
                            if timeline.isLoadingOlderTranscript {
                                MokunSpinner()
                            } else {
                                MokunSkeletonBar(width: 14, height: 14, cornerRadius: 4, opacity: 0.6, animated: false)
                            }
                            MokunSkeletonBar(
                                width: 148,
                                height: 10,
                                opacity: 0.65,
                                staggerIndex: 1,
                                animated: timeline.isLoadingOlderTranscript
                            )
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 14)
                        .accessibilityLabel("Loading earlier messages")
                        .background {
                            ChatClipVisibilityProbe { visible in
                                guard topSentinelVisibleInClip != visible else { return }
                                topSentinelVisibleInClip = visible
                                syncOlderPaginationArmed()
                            }
                        }
                    }

                    // The committed answer bubble must never co-render with its own
                    // settling reveal. The reveal runs AFTER generation ends, so this
                    // cannot be gated on `generating` (the "shown twice" bug).
                    let settlingIdForFilter = timeline.settlingAssistantIdForFilter(
                        generationPhase: state.generationPhase
                    )
                    let sessionFacts = ChatSessionFacts(state: state, streaming: apiService.streamingEdges)
                    // Split: frozen history vs live trailing turn (streaming patches must
                    // not re-evaluate finished rows — AGENTS.md history isolation plane).
                    let liveTrailingItem: ChatVisualTimelineItem? = {
                        guard isGeneratingFlag,
                              let last = visualPlan.visualItems.last else { return nil }
                        switch last {
                        case .conversationTurn(let turn):
                            if turnOwnsLiveWork(turn, liveWork: visualPlan.liveWork, isLastVisual: true)
                                || turnOwnsLiveThinkingOnly(isLastVisual: true, liveWork: visualPlan.liveWork, showing: isGeneratingFlag) {
                                return last
                            }
                            return nil
                        default:
                            return nil
                        }
                    }()
                    let followingLatest = shouldAutoFollow()
                    let outlineProbeRatio = ConversationOutlinePolicy.probeRatio(
                        distanceFromBottom: followingLatest ? 0 : distanceFromBottom,
                        visibleHeight: chatContainerHeight
                    )
                    let outlineActive = ConversationOutlinePolicy.isActive(
                        entryCount: state.conversationOutline?.entries.count ?? 0
                    )
                    let frozenViewportKey = ChatFrozenViewportCacheKey(
                        visualPlan: visualPlanKey,
                        liveTrailingItemId: liveTrailingItem?.id,
                        rowHeightEpoch: timeline.rowHeightEpoch,
                        containerHeight: chatContainerHeight,
                        documentTopOffset: followingLatest ? 0 : chatDocumentTopOffset,
                        distanceFromBottom: followingLatest ? 0 : distanceFromBottom,
                        trailingExtent: followingLatest ? 0 : timeline.trailingExtent,
                        followingLatest: followingLatest
                    )
                    let frozenLayout = timeline.frozenViewportLayout(for: frozenViewportKey) {
                        let frozenItems = visualPlan.visualItems.filter { $0.id != liveTrailingItem?.id }
                        let heightAtIndex: (Int) -> CGFloat = { index in
                            let item = frozenItems[index]
                            return timeline.rowHeights.height(
                                for: item.id,
                                fallback: ChatRenderState.estimatedHeight(for: item)
                            )
                        }
                        let slice = ChatRenderState.frozenLayoutSlice(
                            itemCount: frozenItems.count,
                            heightAtIndex: heightAtIndex,
                            isMeasured: { timeline.rowHeights.isMeasured(frozenItems[$0].id) },
                            visibleHeight: chatContainerHeight,
                            followingLatest: followingLatest,
                            documentTopOffset: chatDocumentTopOffset,
                            distanceFromBottom: distanceFromBottom,
                            trailingExtent: timeline.trailingExtent
                        )
                        let range = slice.range.clamped(to: frozenItems.startIndex..<frozenItems.endIndex)
                        return ChatFrozenViewportLayout(
                            visibleItems: Array(frozenItems[range]),
                            slice: slice,
                            itemCount: frozenItems.count
                        )
                    }
                    let frozenSlice = frozenLayout.slice
                    let visibleFrozenItems = frozenLayout.visibleItems
                    let sharedHistoryKey = ChatHistoryRenderKey(
                        surfaceMode: appState.surfaceMode,
                        hasRealContent: timeline.cachedHasRealContent,
                        blocksReady: timeline.cachedBlocksSessionId == apiService.displayedSessionId,
                        settlingAssistantId: settlingIdForFilter,
                        isGenerating: isGeneratingFlag,
                        session: sessionFacts
                    )

                    if frozenSlice.topSpacer > 0 {
                        Color.clear
                            .frame(height: frozenSlice.topSpacer)
                            .accessibilityHidden(true)
                    }
                    ForEach(visibleFrozenItems) { visualItem in
                        if shouldRenderVisualItem(
                            visualItem,
                            hasRealContent: timeline.cachedHasRealContent,
                            settlingAssistantId: settlingIdForFilter
                        ) {
                            let rowFlags = ChatRenderState.frozenRowFlags(
                                item: visualItem,
                                isFirst: !hasEarlier && visualItem.id == visualPlan.firstVisualItemId,
                                plan: visualPlan
                            )
                            ChatHistoryEquatableHost(
                                key: ChatRenderState.frozenRowRenderKey(
                                    item: visualItem,
                                    revisions: timeline.cachedBlockRevisions,
                                    flags: rowFlags,
                                    shared: sharedHistoryKey
                                )
                            ) {
                                visualBlockView(
                                    visualItem,
                                    isFirst: rowFlags.isFirst,
                                    liveWork: nil,
                                    latestAssistantId: visualPlan.latestAssistantId,
                                    turnFinalAssistantIds: visualPlan.turnFinalAssistantIds,
                                    canShowAssistantFooter: visualPlan.canShowAssistantFooter,
                                    settlingAssistantId: settlingIdForFilter,
                                    suppressLiveStatusFooter: true,
                                    isLastVisual: false,
                                    isGenerating: isGeneratingFlag,
                                    harnessInlineNotice: nil,
                                    session: sessionFacts
                                )
                            }
                            .equatable()
                            .id(visualItem.id)
                            .background {
                                ChatRowAnchorProbe(rowId: visualItem.id, registry: timeline.anchors)
                            }
                            .chatOutlineProbe(rowId: visualItem.id, spy: timeline.outlineSpy, probeRatio: outlineProbeRatio, active: outlineActive)
                        }
                    }
                    .transaction { $0.animation = nil }
                    .environment(\.chatToolMessageIndex, timeline.cachedToolIndex)
                    .environment(\.chatSessionFacts, sessionFacts)
                    if frozenSlice.bottomSpacer > 0 {
                        Color.clear
                            .frame(height: frozenSlice.bottomSpacer)
                            .accessibilityHidden(true)
                    }

                    // Everything below the frozen rows. Its measured height is what
                    // separates the clip's distance from the document bottom from its
                    // distance from the end of the frozen rows (`viewportDocumentOffset`).
                    LiveTurnHost(edges: edges) { live in
                        let streamingOwnsLiveStatus = liveStreamingOwnsStatus(live: live)
                        VStack(alignment: .leading, spacing: 0) {
                            // One owner: the live streaming answer flows INSIDE the turn chrome
                            // (between rail steps and the single pulse), so "Creating…" trails
                            // below new LLM text instead of sticking under the tool group.
                            let orphanHostsLive = shouldHostOrphanLiveThinkingRail(
                                visualItems: visualPlan.visualItems,
                                liveWork: visualPlan.liveWork,
                                showing: isGeneratingFlag
                            )
                            // A chrome (trailing live turn or orphan rail) hosts the stream slot.
                            let chromeHostsStream = liveTrailingItem != nil || orphanHostsLive

                            if let liveTrailingItem {
                                visualBlockView(
                                    liveTrailingItem,
                                    isFirst: !hasEarlier && liveTrailingItem.id == visualPlan.firstVisualItemId,
                                    liveWork: visualPlan.liveWork,
                                    latestAssistantId: visualPlan.latestAssistantId,
                                    turnFinalAssistantIds: visualPlan.turnFinalAssistantIds,
                                    canShowAssistantFooter: visualPlan.canShowAssistantFooter,
                                    settlingAssistantId: settlingIdForFilter,
                                    suppressLiveStatusFooter: false,
                                    isLastVisual: true,
                                    isGenerating: true,
                                    harnessInlineNotice: live?.state.harnessInlineNotice,
                                    session: sessionFacts,
                                    live: live,
                                    liveStreamingSlot: { liveStreamingSlotContent(live: live, owns: streamingOwnsLiveStatus) }
                                )
                                .environment(\.chatToolMessageIndex, timeline.cachedToolIndex)
                                .environment(\.chatSessionFacts, sessionFacts)
                                .chatOutlineProbe(rowId: liveTrailingItem.id, spy: timeline.outlineSpy, probeRatio: outlineProbeRatio, active: outlineActive)
                            }

                            if orphanHostsLive {
                                let liveSteps = liveThinkingRailSteps(liveWork: visualPlan.liveWork, live: live) ?? []
                                ConversationTurnChrome(
                                    stepCount: liveSteps.count,
                                    summary: live?.state.liveTurnPresentation?.collapseSummary ?? "",
                                    isLive: true,
                                    steps: liveSteps,
                                    groups: live?.state.liveTurnPresentation?.groups ?? [],
                                    liveStatus: live.flatMap {
                                        liveWorkActivityPulseStatus(for: $0.state)
                                    },
                                    mode: appState.surfaceMode,
                                    submitTopic: live?.state.submitTopic,
                                    streamingReasoning: live?.state.streamingReasoning,
                                    sessionId: apiService.displayedSessionId,
                                    turnId: live?.state.liveTurnPresentation?.turnId,
                                    bodiesDeferred: live?.state.liveTurnPresentation?.bodiesDeferred == true,
                                    hydrateBypassesCache: true,
                                    liveStreamingSlot: { liveStreamingSlotContent(live: live, owns: streamingOwnsLiveStatus) }
                                ) {
                                    EmptyView()
                                }
                                // Same identity as the live conversation turn chrome so
                                // thinking→tools does not remount the rail.
                                .id("active_live_turn")
                            }

                            // Safety net: a disjoint live-work edge can leave the stream with no
                            // chrome host — render it standalone so answer tokens are never lost.
                            if !chromeHostsStream {
                                liveStreamingSlotContent(live: live, owns: streamingOwnsLiveStatus)
                            }

                            if let settlingReveal = timeline.settlingReveal,
                               live?.state.generating != true,
                               live.map({ shouldShowLiveGenerationRow(live: $0) }) != true {
                                let settlingOwnsReasoning = live.map { turnChromeOwnsLiveThinking(live: $0) } == true
                                    || (live?.state.messages.last(where: { $0.role == .assistant })?
                                        .turnPresentation?.steps.contains(where: { $0.kind == .thinking }) == true)
                                StreamingRow(
                                    text: settlingReveal.text,
                                    reasoning: settlingOwnsReasoning ? nil : settlingReveal.reasoning,
                                    generationStatus: .hidden,
                                    mode: appState.surfaceMode,
                                    submitTopic: live?.state.submitTopic,
                                    hideActiveTrailingTables: false,
                                    instantReveal: instantReveal,
                                    onRevealCompleted: {
                                        timeline.clearSettlingIfMatches(settlingReveal.assistantMessageId)
                                    }
                                )
                                .id("streaming")
                            }
                        }
                        .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { height in
                            timeline.noteTrailingExtent(height)
                        }
                    }
                } else if !apiService.isConnected {
                    DisconnectedView()
                }
            }
            .padding(.top, 48)
            .padding(.bottom, 8)
            .frame(maxWidth: MokunTheme.contentColumnWidth, alignment: .leading)
            .windowAxisCentered()

            Color.clear
                .frame(height: 1)
                .id("bottom")
        }
        .frame(maxWidth: .infinity, alignment: .top)
        .padding(.horizontal, 24)
        // Inside the document view (not a sibling of the NSScrollView), zero
        // sized: clip metrics and the user's live scroll reach the view from
        // the clip this content scrolls in.
        .background {
            ChatScrollIntentObserver {
                pauseAutoFollowForUserScroll()
            } onClipMetricsChanged: { metrics in
                applyClipMetrics(metrics)
                guard apiService.currentState?.transcriptOlderAvailable == true,
                      !timeline.isLoadingOlderTranscript,
                      timeline.claimOlderPrefetch(
                        documentTopOffset: metrics.documentTopOffset,
                        visibleHeight: metrics.visibleHeight,
                        hasLeftBottom: hasLeftBottom,
                        userHasScrolledUp: userHasScrolledUp
                      ) else { return }
                Task { await prefetchOlderTranscriptPage() }
            }
            .frame(width: 0, height: 0)
        }
    }

    @ViewBuilder
    var chatScrollRegion: some View {
        ScrollViewReader { proxy in
            chatScrollView(proxy: proxy)
        }
    }

    func chatScrollView(proxy: ScrollViewProxy) -> some View {
        let scrolled = ScrollView {
            ChatTranscriptHost(chat: self, proxy: proxy)
        }
        .defaultScrollAnchor(.bottom, for: .initialOffset)
        .mask(chatTopFadeMask)
        .overlay(alignment: .bottom) {
            // Same column as the composer: width cap, window-axis centering, side inset.
            VStack(spacing: 0) {
                chatJumpToLatestOverlay(proxy: proxy)
            }
            .frame(maxWidth: .infinity)
            .frame(maxWidth: MokunTheme.composerMaxWidth)
            .windowAxisCentered()
            .padding(.horizontal, 24)
            .animation(MokunMotion.standard, value: shouldShowJumpToLatestButton)
        }

        return attachChatScrollLifecycle(to: scrolled, proxy: proxy)
            .environment(\.chatTranscriptHydrator, transcriptHydrator)
    }

    private var transcriptHydrator: ChatTranscriptHydrator {
        ChatTranscriptHydrator(
            sessionId: apiService.displayedSessionId,
            fetchTurnDetails: { sessionId, turnId, bypassCache in
                try? await apiService.fetchTurnDetails(
                    sessionId: sessionId, turnId: turnId, bypassCache: bypassCache)
            },
            fetchMessageDetails: { sessionId, messageId in
                try? await apiService.fetchMessageDetails(sessionId: sessionId, messageId: messageId)
            },
            getMcpAppView: { sessionId, toolCallId, dark in
                try await apiService.getMcpAppView(sessionId: sessionId, toolCallId: toolCallId, dark: dark)
            },
            callMcpAppTool: { sessionId, toolCallId, name, arguments in
                await apiService.callMcpAppTool(
                    sessionId: sessionId, toolCallId: toolCallId, name: name, arguments: arguments)
            },
            chooseInlineWidgetReply: { sessionId, messageId, target in
                await apiService.chooseInlineWidgetReply(
                    sessionId: sessionId, messageId: messageId, target: target)
            }
        )
    }

    private func attachChatScrollLifecycle<Content: View>(
        to scrolled: Content,
        proxy: ScrollViewProxy
    ) -> some View {
        scrolled
            .task(id: ChatRenderState.olderPaginationTaskId(
                armed: timeline.olderPaginationArmed,
                olderAvailable: apiService.currentState?.transcriptOlderAvailable == true,
                fetchInFlight: timeline.isLoadingOlderTranscript,
                prefetchCompletionEpoch: timeline.olderPrefetchCompletionEpoch,
                loadedCount: timeline.loadedBlockCount
            )) {
                guard timeline.olderPaginationArmed,
                      !timeline.isOlderPrefetchInFlight else { return }
                await paginateOlderTranscript()
            }
            .onAppear { recomputeBlocks(scrollToBottomWith: proxy) }
            .onDisappear { timeline.cancelPendingWork() }
            .onChange(of: sessionId) { _, _ in
                timeline.dismissFind()
                prepareTranscriptForSessionOpen()
                recomputeBlocks(scrollToBottomWith: proxy)
            }
            .onChange(of: messagesRenderRevision) { _, _ in
                // This build replaces the one an opening chat started: a message still aimed at goes with it.
                let lands = shouldAutoFollow() || appState.highlightMessageId != nil
                recomputeBlocks(scrollToBottomWith: lands ? proxy : nil)
            }
            .onChange(of: composerDraft.sentCount) { _, _ in followOwnMessage(with: proxy) }
            .onChange(of: apiService.liveTurn.activeTool) { _, _ in
                guard apiService.chromeState?.generating == true else { return }
                guard shouldAutoFollow() else { return }
                scrollToEnd(proxy: proxy, animated: false)
            }
            .onChange(of: appState.surfaceMode) { _, _ in
                recomputeBlocks()
            }
            .onChange(of: keptRedirects) { _, _ in
                recomputeBlocks()
            }
            .onChange(of: appState.highlightMessageId) { _, messageId in
                handleHighlightMessage(messageId, proxy: proxy)
            }
            .onChange(of: apiService.pendingSwitchSessionId == nil) { _, _ in pageInHighlight() }
            .onChange(of: ChatChromePolicy.LiveGenerationKey(
                sessionId: apiService.chromeState?.sessionId,
                generating: apiService.chromeState?.generating
            )) { old, new in
                guard let change = ChatChromePolicy.generationTransition(from: old, to: new) else { return }
                handleGeneratingChange(
                    wasGenerating: change.was,
                    isGenerating: change.now,
                    proxy: proxy
                )
            }
    }
}

/// The transcript rows as a view of their own: the observed clip
/// (`timeline.viewport`), row heights and the live turn are read here, so
/// they re-evaluate the transcript and not the chat screen that holds it.
private struct ChatTranscriptHost: View {
    let chat: ChatView
    let proxy: ScrollViewProxy

    var body: some View {
        chat.chatTimelineBody(proxy: proxy)
    }
}
