import MokunGUIKit
import Foundation

extension MokunAPIService {
    /// Start a switch: snapshot the pre-switch state on the FIRST step of a
    /// chain (A→B→C keeps A's snapshot so a mid-chain failure can restore it),
    /// then mark `id` pending. Callers that have a cached transcript paint it
    /// right after (`paintOptimisticSwitch`); a cache miss still gates.
    ///
    /// Re-opening the focused chat opens no gate: the runtime answers it with
    /// nothing (the diff against the last frame is empty), so a gate would
    /// swallow every patch until the next unrelated full frame. A chain whose
    /// earlier step is still pending keeps gating — the last frame must settle it.
    @discardableResult
    func beginOptimisticSwitch(to id: String) -> Bool {
        if pendingSwitchSessionId == nil, currentState?.sessionId == id { return false }
        if pendingSwitchSessionId == nil {
            preSwitchState = currentState
        }
        pendingSwitchSessionId = id
        droppedPatchesWhilePending = 0
        armSwitchWatchdog(for: id)
        return true
    }

    /// How long a switch may wait for its settling frame. Past it the client
    /// asks the runtime for its state, which settles the switch (or rolls it
    /// back when that fetch fails too).
    static let switchSettleTimeout: Duration = .seconds(8)

    private func armSwitchWatchdog(for id: String) {
        switchWatchdog?.cancel()
        switchWatchdog = Task { [weak self] in
            try? await Task.sleep(for: Self.switchSettleTimeout)
            guard !Task.isCancelled, let self, self.pendingSwitchSessionId == id else { return }
            do {
                _ = try await self.getState(resolvingSwitch: true)
            } catch {
                if self.pendingSwitchSessionId == id { self.rollbackOptimisticSwitch() }
            }
        }
    }

    /// Paint the cached transcript for `id` immediately — the session switch
    /// shows its history before the RPC round-trip and the full state frame.
    /// Cache miss returns false and paints nothing (the frame still settles it).
    @discardableResult
    func paintOptimisticSwitch(to id: String) -> Bool {
        guard let template = currentState,
              let cached = sessionMessageCache[id], !cached.isEmpty else { return false }
        var painted = template
        painted.sessionId = id
        painted.messages = cached
        // Session-bound fields of the old chat are not the target's: what the
        // client knows stays, the rest is neutral until the settling frame.
        painted.incognito = knownIncognito(sessionId: id)
        painted.transcriptOlderAvailable = false
        painted.approvalMode = .runtimeDefault
        painted.attachments = []
        painted.submitTopic = nil
        painted.contextTokens = 0
        painted.contextUsageLevel = nil
        painted.taskBudget = nil
        painted.usageLedger = nil
        // Live/run fields belong to the old session — the new one starts idle.
        painted.generating = false
        painted.generationPhase = nil
        painted.generationNotice = nil
        painted.generationFailureKind = nil
        painted.streamingText = nil
        painted.streamingReasoning = nil
        painted.liveTurnPresentation = nil
        painted.toolCallRecords = []
        painted.pendingUserInput = nil
        painted.pendingPermission = nil
        painted.isLoading = false
        painted.activeTool = nil
        painted.activeToolCallId = nil
        painted.isPaused = false
        painted.canResumeGeneration = nil
        painted.resumeUnavailableReason = nil
        painted.promptProgress = nil
        painted.tokensPerSecond = nil
        painted.cacheHitRatio = nil
        painted.completionTokens = 0
        painted.todos = []
        painted.activeSubAgents = []
        painted.composerQueue = []
        // Composer pins, folder and workbench scalars belong to the old chat; a send in the gap must not carry them.
        painted.sessionChatMcpServers = []
        painted.workingFolder = nil
        painted.gitStrip = nil
        painted.browserPane = nil
        painted.conversationOutline = nil
        let listed = cachedSessions?.first(where: { $0.id == id })
        painted.workingCopyRoot = listed?.worktreePath
        if let root = listed?.workspaceRoot { painted.workspaceRoot = root }
        currentState = painted
        refreshHistoryIsolationFromCurrentState(force: true)
        return true
    }

    /// The incognito flag a full frame stated for its session. The saved list
    /// never holds an incognito chat, so a listed target is not one; otherwise
    /// the last frame for it is all the client knows.
    func rememberIncognito(_ state: AgentState) {
        if state.incognito {
            incognitoSessionIds.insert(state.sessionId)
        } else {
            incognitoSessionIds.remove(state.sessionId)
        }
    }

    func knownIncognito(sessionId: String) -> Bool {
        if cachedSessions?.contains(where: { $0.id == sessionId }) == true { return false }
        return incognitoSessionIds.contains(sessionId)
    }

    /// WebSocket `statePatch` entry: an optimistic switch owns the screen, so
    /// patches for the old session are dropped (append deltas are
    /// server-relative — not replayable onto the painted transcript).
    ///
    /// Outside a switch the frame's stamp decides: a patch that does not name
    /// the revision and chat held here is dropped and the baseline requested,
    /// since applying it would land its diff on the wrong base.
    func receiveStatePatch(_ patch: [String: Any], stamp: StatePatchStamp = StatePatchStamp()) {
        if pendingSwitchSessionId != nil {
            droppedPatchesWhilePending += 1
            return
        }
        switch stateRevision.judge(stamp, currentSessionId: currentState?.sessionId) {
        case .apply: applyStatePatch(patch)
        case .dropAndResync: requestStateResync()
        case .drop: break
        }
    }

    /// What a full `state` frame means for the switch gate.
    enum FullStateGate: Equatable {
        /// Stale mid-switch (frame for another session than the pending one).
        case drop
        /// No switch pending — merge into the live transcript as usual.
        case apply
        /// The frame for the pending session: authoritative, replaces the
        /// painted cache outright (rows a dropped patch deleted must not return).
        case settle
    }

    /// WebSocket full `state` entry: while a switch is pending, only the frame
    /// for the pending session settles it and may apply — frames for the old
    /// session are stale mid-switch.
    func gateFullState(sessionId: String) -> FullStateGate {
        guard let pending = pendingSwitchSessionId else { return .apply }
        guard sessionId == pending else {
            // The refetch a rollback does covers a dropped frame as well as a dropped patch.
            droppedPatchesWhilePending += 1
            return .drop
        }
        settleOptimisticSwitch()
        return .settle
    }

    /// The matching full `state` frame settled the switch.
    func settleOptimisticSwitch() {
        switchWatchdog?.cancel()
        switchWatchdog = nil
        pendingSwitchSessionId = nil
        preSwitchState = nil
        droppedPatchesWhilePending = 0
    }

    /// The switchSession RPC failed. A frame for the pending id that already
    /// arrived wins (the runtime did switch); otherwise restore the snapshot,
    /// and refetch once when patches were dropped — append deltas are
    /// server-relative to the old transcript and cannot be replayed locally.
    func rollbackOptimisticSwitch() {
        guard pendingSwitchSessionId != nil else { return }
        let needsRefetch = droppedPatchesWhilePending > 0
        if let snapshot = preSwitchState, currentState?.sessionId != snapshot.sessionId {
            currentState = snapshot
            refreshHistoryIsolationFromCurrentState(force: true)
        }
        settleOptimisticSwitch()
        if needsRefetch {
            Task { [weak self] in
                _ = try? await self?.getState()
            }
        }
    }
}
