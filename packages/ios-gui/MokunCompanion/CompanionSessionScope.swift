import SwiftUI

// One runtime hosts several live chats. Focus (`switchSession`) only picks
// which chat the `state` stream carries; it never stops a running one. Two
// consequences live here: actions name the chat they act on, and the list
// reads every live chat's status from the runtime's `sessionActivity` map.

/// One live chat's status (`agent/session/session-activity.ts` `SessionActivity`).
/// A chat absent from the map is idle and not loaded.
struct CompanionSessionActivity: Codable, Equatable {
    /// The runtime's one status word (`ActivityStatus`); it ranks asks over the spinner over a failure.
    enum Status: String, Codable {
        case waitingPermission = "waiting_permission"
        case waitingInput = "waiting_input"
        case running, failed, idle
    }

    var status: Status
    var generating: Bool
    var phase: String
    var pendingPermission: Bool
    var pendingUserInput: Bool
    /// The failure notice when the chat's last run failed.
    var error: String?
    /// How the last run ended (`completed`, `failed`, `blocked`, `cancelled`); nil while unknown.
    var outcome: String?

    init(
        status: Status = .idle,
        generating: Bool = false, phase: String = "idle",
        pendingPermission: Bool = false, pendingUserInput: Bool = false, error: String? = nil,
        outcome: String? = nil
    ) {
        self.outcome = outcome
        self.status = status
        self.generating = generating
        self.phase = phase
        self.pendingPermission = pendingPermission
        self.pendingUserInput = pendingUserInput
        self.error = error
    }

    private enum CodingKeys: String, CodingKey {
        case status, generating, phase, pendingPermission, pendingUserInput, error, outcome
    }

    /// A sidebar hint: a missing or reshaped field reads as "not set" rather
    /// than dropping the row (or the frame that carries it).
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        status = (try? c.decodeIfPresent(Status.self, forKey: .status)) ?? .idle
        generating = (try? c.decodeIfPresent(Bool.self, forKey: .generating)) ?? false
        phase = (try? c.decodeIfPresent(String.self, forKey: .phase)) ?? "idle"
        pendingPermission = (try? c.decodeIfPresent(Bool.self, forKey: .pendingPermission)) ?? false
        pendingUserInput = (try? c.decodeIfPresent(Bool.self, forKey: .pendingUserInput)) ?? false
        error = try? c.decodeIfPresent(String.self, forKey: .error)
        outcome = try? c.decodeIfPresent(String.self, forKey: .outcome)
    }

    /// What one row shows: the presentation of the runtime's `status` word.
    enum Indicator: Equatable {
        case needsApproval, needsInput, running, failed
    }

    var indicator: Indicator? {
        switch status {
        case .waitingPermission: return .needsApproval
        case .waitingInput: return .needsInput
        case .running: return .running
        case .failed: return .failed
        case .idle: return nil
        }
    }

    /// A project row summarizes its chats with the most urgent indicator.
    static func indicator(
        for sessionIds: [String], in activity: [String: CompanionSessionActivity]?
    ) -> Indicator? {
        let rank: [Indicator] = [.needsApproval, .needsInput, .running, .failed]
        let present = Set(sessionIds.compactMap { activity?[$0]?.indicator })
        return rank.first(where: present.contains)
    }
}

extension CompanionState {
    func activity(for sessionId: String) -> CompanionSessionActivity? {
        sessionActivity?[sessionId]
    }

    /// Whether `sessionId` is running. The streamed state answers for the
    /// focused chat; every other chat answers from `sessionActivity` — the
    /// stream may carry another, running chat that this one must not inherit.
    func isGenerating(_ sessionId: String) -> Bool {
        if self.sessionId == sessionId { return generating == true }
        return activity(for: sessionId)?.generating == true
    }
}

extension CompanionAPI {
    /// IPC methods that act on one conversation: the envelope names the chat
    /// on screen so a focus change elsewhere (the Mac opening another chat)
    /// can never route a send, stop or answer into the wrong chat. Mirrors
    /// `contracts/ipc-session-scoped-methods.json` (asserted by
    /// `CompanionSessionScopeTests`); every other method acts on the focus.
    nonisolated static let sessionScopedMethods: Set<String> = [
        "attach",
        "sendMessage", "cancel", "resume",
        "clearComposerQueue", "updateComposerQueue", "steerComposerQueue", "setApprovalMode",
        "clearMessages",
        "editUserMessage", "regenerateResponse", "rewindTo", "revertCheckpointFile",
        "previewRewind", "undoRewind", "undoneCheckpointFiles",
        "fileChangePreview", "listWorkspaceFiles", "readWorkspaceFile", "searchWorkspaceFiles",
        "searchWorkspaceText",
        "workingFolderStatus",
        "resolvePermission", "resolvePlanApproval", "resolveUserInput", "chooseInlineWidgetReply",
        "setTaskMcpServers", "setModel", "setChatWorkingFolder",
        "patchSessionPins", "fetchTurnDetails", "fetchMessageDetails",
        "fetchSubAgentChat", "stopSubAgent", "fetchOlderMessages",
        "saveWhiteboard", "workspaceFileOperation", "writeWorkspaceFile",
        "getMcpAppView", "callMcpAppTool",
        "loadGitHistory", "loadGitHistoryCommit", "loadGitCommitFiles", "loadGitCommitHunks",
        "draftGitCommitMessage", "commitGitFiles", "revertGitCommit",
        "runGitStripAction", "setPullRequestCare", "startSideTask", "dismissSideTask",
        "updateEmailDraft", "resolvePlaces",
        "browserPaneNavigate", "browserPaneInput", "browserPaneResize",
        "browserPaneSuggest", "browserPaneStop", "browserPaneDrive", "browserPaneFindInPage", "browserPaneZoom",
        "browserPanePick", "browserPaneCookies", "browserPanePrompt",
        "browserPaneWorkflows", "browserPaneRunWorkflow", "browserPaneRecord",
        "browserPaneDevtools", "browserPaneLaunchpad", "browserPaneStartScript", "browserPaneRecentPages",
        "browserPaneDevOrigins", "browserPaneRestartTask", "browserPaneSaveWorkflow", "browserPaneCompareBefore",
        "requestDesignAction", "listAlikeDesignElements", "editDesignPage", "listDesignPageVersions", "canvasPageKind", "compareMockupWithApp", "restoreDesignPageVersion",
        "designPageHistory", "undoDesignPage", "redoDesignPage",
        "previewTakeOver", "takeOver",
        "addDesignSystemToLibrary", "admitDesignElementReference", "sendArtifactComments",
        "reportDesignTiming",
        "speechSynthesize", "talkStart", "talkStop", "talkSubmit", "talkPlayback", "talkInterrupt"
    ]

    /// Short controls the user waits on — sent over their own connection pool.
    /// Mirrors `contracts/ipc-control-lane-methods.json` (asserted by
    /// `CompanionSessionScopeTests`).
    nonisolated static let controlLaneMethods: Set<String> = [
        "cancel", "resolvePermission", "resolveUserInput", "steerComposerQueue", "clearComposerQueue"
    ]

    /// `{ id, method, params }`, plus `sessionId` for exactly the scoped methods.
    nonisolated static func actionEnvelope(
        method: String, params: [String: Any], sessionId: String? = nil
    ) -> [String: Any] {
        var envelope: [String: Any] = ["id": UUID().uuidString, "method": method, "params": params]
        if let sessionId, !sessionId.isEmpty, sessionScopedMethods.contains(method) {
            envelope["sessionId"] = sessionId
        }
        return envelope
    }

    /// The runtime answers a scoped action for a chat it released (idle and
    /// unfocused — e.g. the Mac opened another chat meanwhile) with this
    /// error. Focusing the chat loads it again; the caller retries once. The
    /// error's `reason` names it; an older Mac sends only the text.
    nonisolated static func isSessionNotOpenReply(_ data: Data, status: Int) -> Bool {
        guard status != 200 else { return false }
        struct ErrorBody: Decodable {
            let message: String?
            let reason: String?
        }
        struct Reply: Decodable { let error: ErrorBody? }
        guard let error = (try? JSONDecoder().decode(Reply.self, from: data))?.error else { return false }
        if let reason = error.reason { return reason == "session_not_open" }
        return error.message?.contains("is not open in this runtime") == true
    }

    /// Whether a not-open refusal for `target` is answered by focusing it and retrying. Only for the chat
    /// on screen: the state stream follows the focus, so focusing a chat read in the background (the
    /// offline prefetch) would take the live transcript away from the one being read.
    nonisolated static func refocusesOnNotOpen(target: String?, shown: String?) -> Bool {
        guard let target, !target.isEmpty else { return false }
        return target == shown
    }
}

/// Spinner / badge for a chat or project row. Renders the runtime's status
/// as-is; nothing is derived client-side beyond picking the icon.
struct SessionActivityBadge: View {
    let indicator: CompanionSessionActivity.Indicator?

    var body: some View {
        switch indicator {
        case .running:
            CompanionWorkingDot()
        case .needsApproval:
            badge("hand.raised.fill", CompanionTheme.accent, "Needs approval")
        case .needsInput:
            badge("questionmark.bubble.fill", CompanionTheme.accent, "Needs your answer")
        case .failed:
            badge("exclamationmark.triangle.fill", CompanionTheme.danger, "Last run failed")
        case nil:
            EmptyView()
        }
    }

    private func badge(_ symbol: String, _ tint: Color, _ label: String) -> some View {
        Image(systemName: symbol)
            .companionFont(CompanionTheme.chrome(CompanionType.body, weight: .semibold))
            .foregroundStyle(tint)
            .accessibilityLabel(label)
    }
}
