// ChatViewScrollHelpers.swift
// Scroll-following, jump-to-latest, and highlight/generating-change handlers
// extracted from ChatView.swift.

import MokunGUIKit
import SwiftUI

extension ChatView {
    /// Fades the transcript out under the top edge. A mask, not a ground-coloured overlay, so
    /// the ground behind the transcript stays visible. A mask reads only alpha, so any
    /// opaque palette colour serves as its ink.
    var chatTopFadeMask: some View {
        let ink = MokunTheme.ink
        return VStack(spacing: 0) {
            LinearGradient(
                stops: [
                    .init(color: ink.opacity(0), location: 0),
                    .init(color: ink.opacity(1 - MokunOpacity.nearSolid), location: 0.34),
                    .init(color: ink, location: 1),
                ],
                startPoint: .top,
                endPoint: .bottom
            )
            .frame(height: topFadeHeight)
            ink
        }
    }

    @ViewBuilder
    func chatJumpToLatestOverlay(proxy: ScrollViewProxy) -> some View {
        if shouldShowJumpToLatestButton {
            Button {
                jumpToLatest(proxy: proxy)
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: "arrow.down.to.line")
                        .font(MokunType.glyph(MokunIconSize.inline, weight: .bold))
                        .accessibilityHidden(true)
                    Text("Jump to latest")
                        .font(MokunTheme.chromeFont(MokunType.bodySmall, weight: .semibold))
                }
                .foregroundStyle(MokunTheme.accent)
                .padding(.horizontal, 14)
                .padding(.vertical, 8)
                .background(
                    Capsule()
                        .fill(MokunTheme.panelBackground.opacity(0.96))
                        .shadow(color: MokunTheme.shadowInk.opacity(MokunOpacity.tint), radius: 14, y: 5)
                )
                .overlay(
                    Capsule()
                        .stroke(MokunTheme.accentFill.opacity(0.32), lineWidth: 1)
                )
            }
            .buttonStyle(.plain)
            .padding(.bottom, 16)
            .transition(.move(edge: .bottom).combined(with: .opacity).combined(with: .scale(scale: 0.88)))
        }
    }

    func jumpToLatest(proxy: ScrollViewProxy) {
        resumeAutoFollow()
        scrollToEnd(proxy: proxy, animated: true)
    }

    func handleHighlightMessage(_ messageId: String?, proxy: ScrollViewProxy) {
        // A search hit in another chat: the chat it aims at takes it when it opens.
        guard let msgId = messageId, highlightIsForThisChat else { return }
        let expectedSessionId = apiService.displayedSessionId
        let jumped = timeline.jumpToMessage(
            msgId,
            in: timeline.cachedBlocks,
            proxy: proxy,
            pauseAutoFollow: { pauseAutoFollowForUserScroll() },
            isStillCurrent: { apiService.displayedSessionId == expectedSessionId }
        )
        guard jumped else {
            pageInHighlight()
            return
        }
        appState.highlightMessageId = nil
    }

    private var highlightIsForThisChat: Bool {
        appState.highlightSessionId == nil || appState.highlightSessionId == apiService.currentState?.sessionId
    }

    /// A rebuilt transcript that does not hold the message aimed at, or was not aimed at one: show its end.
    func landWithoutTarget(proxy: ScrollViewProxy) {
        scrollToEnd(proxy: proxy, animated: false)
        pageInHighlight()
    }

    /// Fetch the older pages up to a highlighted message this chat has not loaded. One that exists nowhere is
    /// dropped: it must not leave the next chat in browse mode. A chat painted from the cache while it opens does not
    /// know yet whether there are older pages.
    func pageInHighlight() {
        guard let id = appState.highlightMessageId, highlightIsForThisChat, apiService.pendingSwitchSessionId == nil,
              apiService.currentState?.messages.isEmpty == false, !isMessageLoaded(id) else { return }
        appState.highlightMessageId = nil
        if apiService.currentState?.transcriptOlderAvailable == true { revealOutlineAnchor(id) }
    }

    func handleGeneratingChange(
        wasGenerating: Bool?,
        isGenerating: Bool?,
        proxy: ScrollViewProxy
    ) {
        if isGenerating == true {
            timeline.assistantMessageIdBeforeGeneration = latestAssistantMessage(in: apiService.currentState)?.id
            timeline.settlingReveal = nil
            timeline.didRevealLiveAnswerText = false
            if !userHasScrolledUp || timeline.clipMetrics.distanceFromBottom <= bottomPauseThreshold {
                resumeAutoFollow()
                scrollToEnd(proxy: proxy, animated: true)
            } else {
                syncOlderPaginationArmed()
            }
        }
        if wasGenerating == true && isGenerating == false {
            let phase = apiService.currentState?.generationPhase
            if phase == "stopped" || phase == "failed" {
                timeline.settlingReveal = nil
            } else {
                captureSettlingReveal()
            }
            // Force a fresh build of the finished transcript. The message-revision
            // onChange can miss the final commit (its value may have already moved
            // during streaming), which left committed answers — most visibly a
            // generated image — absent until a session switch forced a rebuild.
            recomputeBlocks(scrollToBottomWith: proxy)
        }
    }


    var shouldShowJumpToLatestButton: Bool {
        userHasScrolledUp && isFarFromLatest
    }

    func scrollToEnd(
        proxy: ScrollViewProxy,
        animated: Bool,
        animation: Animation? = MokunMotion.quick
    ) {
        if animated {
            withAnimation(animation) {
                proxy.scrollTo("bottom", anchor: .bottom)
            }
        } else {
            proxy.scrollTo("bottom", anchor: .bottom)
        }
    }

    func pauseAutoFollowForUserScroll() {
        guard !userHasScrolledUp else { return }
        setUserHasScrolledUp(true)
        syncOlderPaginationArmed()
    }

    /// The person's own message comes into view. Its `onChange` stands after the revision handler, whose
    /// browsing branch builds without scrolling.
    func followOwnMessage(with proxy: ScrollViewProxy) {
        resumeAutoFollow()
        recomputeBlocks(scrollToBottomWith: proxy)
    }

    func resumeAutoFollow() {
        setUserHasScrolledUp(false, animation: MokunMotion.standard)
        hasLeftBottom = false
        syncOlderPaginationArmed()
    }

    /// Session open/switch: follow the latest turn. Do not zero
    /// the observed viewport — offset 0 mounts the *start* of the loaded
    /// window; `frozenLayoutSlice` pins the tail while following.
    func prepareTranscriptForSessionOpen() {
        appState.dropHighlightNotAimed(at: apiService.displayedSessionId)
        timeline.cancelPendingWork()
        timeline.loadedBlockCount = 80
        timeline.endOlderTranscriptLoad()
        timeline.resetLayoutViewport()
        timeline.settlingReveal = nil
        timeline.didRevealLiveAnswerText = false
        timeline.assistantMessageIdBeforeGeneration = nil
        topSentinelVisibleInClip = false
        hasLeftBottom = false
        hasObservedFollowTail = false
        if appState.highlightMessageId == nil {
            resumeAutoFollow()
        } else {
            // Search/citation landing: the jump in `recomputeBlocks` takes the clip to the row.
            setUserHasScrolledUp(true)
            syncOlderPaginationArmed()
        }
    }

    /// The one writer of `userHasScrolledUp`: the anchor registry learns the
    /// intent in the same call, so a clip that lands short of the tail is
    /// pulled to it while following and left alone while browsing.
    func setUserHasScrolledUp(_ value: Bool, animation: Animation? = nil) {
        timeline.anchors.followTail = !value
        guard userHasScrolledUp != value else { return }
        if let animation {
            withAnimation(animation) { userHasScrolledUp = value }
        } else {
            userHasScrolledUp = value
        }
    }

    func shouldAutoFollow(now: Date = Date()) -> Bool {
        !userHasScrolledUp
    }
}
