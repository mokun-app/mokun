import MokunGUIKit
import Foundation

/// The `/api/action` body for the git changes poll: `{ id, result: { success, unchanged?, revision?, repo?, files? }, error? }`.
private struct WorkspaceGitChangesActionEnvelope: Decodable {
    struct Payload: Decodable {
        let success: Bool
        let unchanged: Bool?
        let revision: String?
        let repo: Bool?
        let files: [MokunAPIService.WorkspaceDiffFileDTO]?
        let error: String?
    }

    let result: Payload?
    let error: IpcError?
}

extension MokunAPIService {
    /// `attachments` is the kind-agnostic id list from `attach` — send exactly
    /// the composer's own ids; the runtime no longer sweeps in pending ones.
    ///
    /// Each user send carries a fresh `clientMessageId`; the runtime admits an
    /// id once, so a transport failure (timeout, dropped connection) is retried
    /// once with the same id — never a second message.
    func sendMessage(
        _ text: String,
        attachments: [String]? = nil,
        commandHint: ComposerCommandHint? = nil,
        chatMcpServers: [String]? = nil,
        goal: Bool = false,
        sessionId: String? = nil
    ) async throws -> SendMessageResult {
        let session = sessionId ?? displayedSessionId ?? ""
        let clientMessageId = unknownSends.id(for: text, session: session)
        var params: [String: Any] = ["text": text, "clientMessageId": clientMessageId]
        if let attachments, !attachments.isEmpty { params["attachments"] = attachments }
        if let commandHint {
            params["commandHint"] = commandHint.payload
        }
        if let chatMcpServers {
            params["chatMcpServers"] = chatMcpServers
        }
        if goal {
            params["goal"] = true
        }
        do {
            let result: SendMessageResult
            do {
                result = SendMessageResult.parse(
                    try await performActionRaw(method: "sendMessage", params: params, sessionId: sessionId)
                )
            } catch let error as URLError where Self.isRetryableSendFailure(error) {
                result = SendMessageResult.parse(
                    try await performActionRaw(method: "sendMessage", params: params, sessionId: sessionId)
                )
            }
            unknownSends.settle(session: session)
            return result
        } catch {
            if APIError.isOutcomeUnknown(error) {
                unknownSends.remember(id: clientMessageId, text: text, session: session)
            } else {
                unknownSends.settle(session: session)
            }
            throw error
        }
    }

    /// The send may or may not have reached the runtime — safe to repeat
    /// only because the runtime dedups on `clientMessageId`.
    nonisolated static func isRetryableSendFailure(_ error: URLError) -> Bool {
        [.timedOut, .networkConnectionLost].contains(error.code)
    }

    /// Result of `sendMessage` / `editUserMessage`. A failure carries the
    /// runtime `reason` (shown to the user) and, for `attachment_missing`,
    /// the expired ids.
    struct SendMessageResult {
        let success: Bool
        let queued: Bool
        let reason: String?
        let code: String?
        let missing: [String]
        /// Where the user fixes a refusal (`provider_unselected` → Providers); nil for a refusal without one.
        let remedy: ProviderFailureRemedy?

        init(success: Bool, queued: Bool, reason: String? = nil, code: String? = nil, missing: [String] = [], remedy: ProviderFailureRemedy? = nil) {
            self.success = success
            self.queued = queued
            self.reason = reason
            self.code = code
            self.missing = missing
            self.remedy = remedy
        }

        /// The runtime always answers a send with an object; anything else is a
        /// failure, never a silent success.
        static func parse(_ raw: Any?) -> SendMessageResult {
            guard let dict = raw as? [String: Any] else {
                return SendMessageResult(success: false, queued: false, reason: "malformed_result")
            }
            return SendMessageResult(
                success: dict["success"] as? Bool ?? true,
                queued: dict["queued"] as? Bool ?? false,
                reason: (dict["reason"] as? String) ?? (dict["error"] as? String),
                code: dict["code"] as? String,
                missing: dict["missing"] as? [String] ?? [],
                remedy: ProviderFailureRemedy(wire: dict["remedy"] as? String)
            )
        }
    }

    /// Restore the workspace + conversation to the state before the user
    /// message that started this checkpoint run (Roo-style per-message rewind).
    func rewindToCheckpoint(runId: String) async throws -> Bool {
        return try await performAction(method: "rewindTo", params: ["runId": runId])
    }

    /// Undo ONE file from a checkpoint run, keeping the rest of the turn and
    /// the conversation intact — the per-file "Undo" in the Files Changed review.
    /// `rewindToCheckpoint` is the whole-turn hammer; this is the scalpel.
    /// A refusal throws the runtime's own reason (a newer write of the path, a
    /// run still generating), so the caller shows why instead of a generic failure.
    func revertCheckpointFile(runId: String, path: String) async throws -> Bool {
        guard let result = try await performActionRaw(
            method: "revertCheckpointFile",
            params: ["runId": runId, "path": path]
        ) as? [String: Any] else { throw APIError.decodingError }
        if result["success"] as? Bool == true { return true }
        let reason = (result["reason"] as? String) ?? (result["error"] as? String)
        throw APIError.serverError(reason.flatMap { $0.isEmpty ? nil : $0 } ?? String(localized: "The change could not be undone."))
    }

    func regenerateResponse(userMessageId: String, assistantMessageId: String) async throws -> Bool {
        return try await performAction(
            method: "regenerateResponse",
            params: [
                "userMessageId": userMessageId,
                "assistantMessageId": assistantMessageId
            ]
        )
    }

    func editUserMessage(
        messageId: String,
        text: String,
        attachments: [String]? = nil,
        commandHint: ComposerCommandHint? = nil,
        chatMcpServers: [String]? = nil,
        keepOriginalAttachments: Bool = true,
        goal: Bool = false,
        sessionId: String? = nil
    ) async throws -> SendMessageResult {
        var params: [String: Any] = [
            "messageId": messageId,
            "text": text,
            "keepOriginalAttachments": keepOriginalAttachments
        ]
        if let attachments, !attachments.isEmpty { params["attachments"] = attachments }
        if let commandHint {
            params["commandHint"] = commandHint.payload
        }
        if let chatMcpServers {
            params["chatMcpServers"] = chatMcpServers
        }
        if goal {
            params["goal"] = true
        }
        return SendMessageResult.parse(
            try await performActionRaw(method: "editUserMessage", params: params, sessionId: sessionId)
        )
    }

    /// Removes one queued follow-up, or the whole queue when `id` is nil.
    func clearComposerQueue(id: String? = nil) async throws -> Bool {
        var params: [String: Any] = [:]
        if let id { params["id"] = id }
        return try await performAction(method: "clearComposerQueue", params: params)
    }

    /// Edits one queued follow-up in place (runtime default: the first).
    func updateComposerQueue(id: String? = nil, text: String) async throws -> Bool {
        var params: [String: Any] = ["text": text]
        if let id { params["id"] = id }
        return try await performAction(method: "updateComposerQueue", params: params)
    }

    /// Result of `steerComposerQueue`; `reason` is `not_found` /
    /// `attachments_after_run` / `id is required` on refusal.
    struct SteerComposerQueueResult: Equatable {
        let success: Bool
        let reason: String?

        static func parse(_ raw: Any?) -> SteerComposerQueueResult {
            guard let dict = raw as? [String: Any] else {
                return SteerComposerQueueResult(success: false, reason: nil)
            }
            return SteerComposerQueueResult(
                success: dict["success"] as? Bool ?? false,
                reason: (dict["reason"] as? String) ?? (dict["error"] as? String)
            )
        }
    }

    /// Steer: the running agent reads this queued item at its next turn
    /// boundary (sent right away when nothing is generating).
    func steerComposerQueue(id: String) async throws -> SteerComposerQueueResult {
        SteerComposerQueueResult.parse(
            try await performActionRaw(method: "steerComposerQueue", params: ["id": id])
        )
    }

    /// Result of `setApprovalMode`; `reason` explains a refusal.
    struct SetApprovalModeResult: Equatable {
        let success: Bool
        let reason: String?

        static func parse(_ raw: Any?) -> SetApprovalModeResult {
            guard let dict = raw as? [String: Any] else {
                return SetApprovalModeResult(success: false, reason: nil)
            }
            return SetApprovalModeResult(
                success: dict["success"] as? Bool ?? false,
                reason: (dict["reason"] as? String) ?? (dict["error"] as? String)
            )
        }
    }

    /// Switches the chat's approval mode (session-scoped; default target is
    /// the displayed chat). The new mode arrives with the next state push.
    func setApprovalMode(_ mode: ApprovalMode, sessionId: String? = nil) async throws -> SetApprovalModeResult {
        SetApprovalModeResult.parse(
            try await performActionRaw(
                method: "setApprovalMode",
                params: ["mode": mode.rawValue],
                sessionId: sessionId
            )
        )
    }

    func cancelGeneration() async throws -> Bool {
        return try await performAction(method: "cancel", params: [:])
    }

    func resumeGeneration() async throws -> Bool {
        return try await performAction(method: "resume", params: [:])
    }

    func setModel(_ model: String, provider: String? = nil) async throws -> Bool {
        var params: [String: Any] = ["model": model]
        if let provider, !provider.isEmpty {
            params["provider"] = provider
        }
        return try await performAction(method: "setModel", params: params)
    }

    /// The focused chat's thinking level: the runtime drops the chat's own level and remembers the pick for its model.
    func setChatThinkingMode(_ mode: String) async throws -> Bool {
        try await performAction(method: "setChatThinkingMode", params: ["mode": mode])
    }

    func refreshWorkspaceSummary(workspaceRoot: String? = nil) async throws -> Bool {
        return try await performAction(
            method: "refreshWorkspaceSummary", params: Self.params([:], projectRoot: workspaceRoot)
        )
    }

    func clearMessages() async throws -> Bool {
        return try await performAction(method: "clearMessages", params: [:])
    }

    /// `rememberPathPrefix` turns an allow into "…and stop asking for this
    /// folder"; the runtime only honours the prefix it offered itself (B4).
    /// `rememberRule` does the same for an offered settings rule (a browser host).
    /// `rememberMode` ("accept-edits") switches the asking chat's approval mode, when the ask offered it.
    func resolvePermission(
        allowed: Bool,
        toolCallId: String? = nil,
        rememberPathPrefix: String? = nil,
        rememberRule: String? = nil,
        rememberMode: String? = nil
    ) async throws -> Bool {
        var params: [String: Any] = ["allowed": allowed]
        if let toolCallId { params["toolCallId"] = toolCallId }
        if let rememberPathPrefix { params["rememberPathPrefix"] = rememberPathPrefix }
        if let rememberRule { params["rememberRule"] = rememberRule }
        if let rememberMode { params["rememberMode"] = rememberMode }
        return try await performActionResult(method: "resolvePermission", params: params)
    }

    /// Answers the plan-approval card on a plan-mode turn (session-scoped).
    /// The runtime owns the decision: approve leaves plan mode and admits the
    /// proceed turn; request_changes stays in plan mode and sends the feedback.
    func resolvePlanApproval(
        messageId: String?,
        decision: PlanApprovalDecision,
        feedback: String?
    ) async throws -> SendMessageResult {
        var params: [String: Any] = ["decision": decision.rawValue]
        if let messageId { params["messageId"] = messageId }
        if let feedback { params["feedback"] = feedback }
        return SendMessageResult.parse(
            try await performActionRaw(method: "resolvePlanApproval", params: params)
        )
    }

    /// `id` is the `pendingUserInput.id` the user answered; the runtime rejects a stale id.
    /// Answer the visible question. In a walked questionnaire `move` says what follows the answer and
    /// `back` shows the previous step instead.
    func resolveUserInput(
        id: String? = nil, submission: UserInputSubmission? = nil, cancelled: Bool = false,
        move: UserInputMove? = nil, back: Bool = false
    ) async throws -> Bool {
        var params: [String: Any] = ["cancelled": cancelled]
        if let id { params["id"] = id }
        if let move { params["then"] = move.rawValue }
        if back { params["back"] = true }
        if let submission {
            params["answer"] = submission.answer
            if let optionId = submission.optionId { params["optionId"] = optionId }
            if let optionIds = submission.optionIds { params["optionIds"] = optionIds }
            if let customText = submission.customText { params["customText"] = customText }
        }
        return try await performAction(method: "resolveUserInput", params: params)
    }

    /// Adds a command prefix to the global allowlist and saves settings.
    func addAllowedCommand(_ prefix: String) async throws -> Bool {
        return try await performAction(method: "addAllowedCommand", params: ["prefix": prefix])
    }

    /// Adds command prefixes to the global allowlist and saves settings.
    func addAllowedCommands(_ prefixes: [String]) async throws -> Bool {
        return try await performActionResult(method: "addAllowedCommands", params: ["prefixes": prefixes])
    }

    /// Removes command prefixes from the global allowlist and saves settings.
    func removeAllowedCommands(_ prefixes: [String]) async throws -> Bool {
        return try await performActionResult(method: "removeAllowedCommands", params: ["prefixes": prefixes])
    }

    /// Adds MCP tool names to the persistent always-allow list.
    func allowMcpTools(_ toolNames: [String]) async throws -> Bool {
        return try await performActionResult(method: "allowMcpTools", params: ["toolNames": toolNames])
    }

    func performAction(
        method: String,
        params: [String: Any],
        sessionId: String? = nil
    ) async throws -> Bool {
        try await performActionResult(method: method, params: params, sessionId: sessionId)
    }

    /// `ifRevisionNot` is the `revision` of the last full answer; the runtime
    /// then answers `unchanged` without the per-file patches when nothing moved.
    func loadWorkspaceGitChanges(ifRevisionNot: String? = nil) async throws -> WorkspaceGitChangesPoll {
        var params: [String: Any] = [:]
        if let ifRevisionNot { params["ifRevisionNot"] = ifRevisionNot }
        let data = try await performActionData(method: "loadWorkspaceGitChanges", params: params)
        return try await decodeWorkspaceGitChangesResult(data)
    }

    /// Decoded off the main actor straight from the raw action body (the patches
    /// of a large working tree are big), like `decodeSessionsResult`.
    nonisolated func decodeWorkspaceGitChangesResult(_ data: Data) async throws -> WorkspaceGitChangesPoll {
        let envelope = try JSONDecoder().decode(WorkspaceGitChangesActionEnvelope.self, from: data)
        if let error = envelope.error { throw APIError.serverError(error.message) }
        guard let payload = envelope.result else { throw APIError.decodingError }
        guard payload.success else {
            throw APIError.serverError(payload.error ?? String(localized: "Failed to load git changes"))
        }
        if payload.unchanged == true { return .unchanged }
        return .changed(files: payload.files ?? [], revision: payload.revision, repo: payload.repo)
    }

    func discardWorkspaceGitFile(path: String, isUntracked: Bool) async throws -> Bool {
        try await performActionResult(
            method: "discardWorkspaceGitFile",
            params: ["path": path, "isUntracked": isUntracked]
        )
    }

    func discardWorkspaceGitHunk(path: String, patchBody: String) async throws -> Bool {
        try await performActionResult(
            method: "discardWorkspaceGitHunk",
            params: ["path": path, "patchBody": patchBody]
        )
    }

    enum WorkspaceGitChangesPoll {
        case unchanged
        /// `repo` is nil when the runtime predates the field.
        case changed(files: [WorkspaceDiffFileDTO], revision: String?, repo: Bool?)
    }

    struct WorkspaceDiffFileDTO: Decodable {
        let id: String
        let path: String
        let status: String
        let patch: String
        let hunks: [WorkspaceDiffHunkDTO]
        let insertions: Int
        let deletions: Int
        let isUntracked: Bool
    }

    struct WorkspaceDiffHunkDTO: Decodable {
        let id: String
        let header: String
        let lines: [WorkspaceDiffLineDTO]
    }

    struct WorkspaceDiffLineDTO: Decodable {
        let raw: String
        let kind: String
    }

    func performActionResult(
        method: String,
        params: [String: Any],
        sessionId: String? = nil
    ) async throws -> Bool {
        guard let result = try await performActionRaw(
            method: method,
            params: params,
            sessionId: sessionId
        ) as? [String: Any],
              let success = result["success"] as? Bool else {
            // A malformed envelope is not a success: callers take success-path
            // branches (evicting caches, clearing UI state) that would corrupt
            // state against a call that may have failed.
            return false
        }
        return success
    }

    /// A runaway bound for actions that answer only once archive, download or install
    /// work is done; the lane's 120 s would fail them while the runtime still runs.
    /// @provenance cap
    static let longRunningActionTimeout: TimeInterval = 15 * 60

    func performActionRaw(
        method: String,
        params: [String: Any],
        sessionId: String? = nil,
        timeout: TimeInterval? = nil
    ) async throws -> Any? {
        let data = try await performActionData(method: method, params: params, sessionId: sessionId, timeout: timeout)
        let response = try decoder.decode(IpcResponse.self, from: data)

        if let error = response.error {
            throw APIError.serverError(error.message)
        }

        return response.result?.value
    }

    /// Keep transport separate from response decoding so large typed results can
    /// be decoded off the main actor without routing through `AnyCodable`.
    ///
    /// `sessionId` overrides the envelope's conversation for a session-scoped
    /// method (e.g. a parked ask resolved for the chat that asked); the default
    /// is the displayed chat. `timeout` replaces the lane's wait for an action
    /// that answers only once its long work is done.
    func performActionData(
        method: String,
        params: [String: Any],
        sessionId: String? = nil,
        timeout: TimeInterval? = nil
    ) async throws -> Data {
        guard !baseURL.isEmpty, let url = URL(string: "\(baseURL)/api/action") else {
            throw APIError.invalidURL
        }

        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(authToken, forHTTPHeaderField: "X-Mokun-Token")
        HostTimeZoneHeader.apply(to: &request)
        if let timeout { request.timeoutInterval = timeout }

        let body = IpcActionEnvelope.body(
            id: UUID().uuidString,
            method: method,
            params: params,
            sessionId: sessionId ?? displayedSessionId
        )

        request.httpBody = try JSONSerialization.data(withJSONObject: body)

        // The write may have landed even when the answer is an error, and a list
        // fetched before it is stale either way.
        defer { invalidatePanelFlights(afterWrite: method) }
        let (data, response) = try await actionSession(for: method).data(for: request)
        if let http = response as? HTTPURLResponse,
           let failure = APIError.fromHTTP(status: http.statusCode, body: data) {
            throw failure
        }
        return data
    }
}

/// The `/api/action` envelope `{ id, method, params, sessionId? }`.
///
/// One runtime hosts several live chats (Parallel Sessions L5/L12). A
/// session-scoped method names the chat it acts on, so a focus switch in
/// flight can never route a send, cancel or approval into another chat. Every
/// other method stays unscoped — the runtime rejects nothing for an absent id,
/// but a scoped id on an app-level method would be meaningless.
enum IpcActionEnvelope {
    /// Mirrors `contracts/ipc-session-scoped-methods.json` (runtime
    /// `IPC_SESSION_SCOPED_METHODS`); `IpcSessionScopedMethodsContractTests`
    /// asserts the two are equal.
    static let sessionScopedMethods: Set<String> = [
        "attach",
        "sendMessage",
        "cancel",
        "resume",
        "clearComposerQueue",
        "updateComposerQueue",
        "steerComposerQueue",
        "setApprovalMode",
        "clearMessages",
        "editUserMessage",
        "regenerateResponse",
        "rewindTo",
        "revertCheckpointFile",
        "fileChangePreview",
        "listWorkspaceFiles",
        "readWorkspaceFile",
        "searchWorkspaceFiles",
        "workingFolderStatus",
        "resolvePermission",
        "resolvePlanApproval",
        "resolveUserInput",
        "chooseInlineWidgetReply",
        "setTaskMcpServers",
        "setModel",
        "setChatWorkingFolder",
        "patchSessionPins",
        "fetchTurnDetails",
        "fetchMessageDetails",
        "fetchOlderMessages",
        "saveWhiteboard",
        "workspaceFileOperation",
        "writeWorkspaceFile",
        "getMcpAppView",
        "callMcpAppTool",
        "runGitStripAction",
        "startSideTask",
        "dismissSideTask",
        "updateEmailDraft",
        "resolvePlaces",
        "browserPaneNavigate",
        "browserPaneInput",
        "browserPaneResize",
        "browserPanePick",
        "browserPaneCookies",
        "browserPanePrompt",
        "browserPaneWorkflows",
        "browserPaneRunWorkflow",
        "browserPaneSaveWorkflow",
        "browserPaneRecord",
        "browserPaneStop",
        "browserPaneFindInPage",
        "browserPaneZoom",
        "browserPaneSuggest",
        "browserPaneLaunchpad",
        "browserPaneStartScript",
        "browserPaneRecentPages",
        "browserPaneDevtools",
        "browserPaneDrive",
        "browserPaneDevOrigins",
        "browserPaneRestartTask",
        "browserPaneCompareBefore",
        "requestDesignAction",
        "admitDesignElementReference",
        "reportDesignTiming",
        "editDesignPage",
        "listDesignPageVersions",
        "canvasPageKind",
        "compareMockupWithApp",
        "restoreDesignPageVersion",
        "designPageHistory",
        "undoDesignPage",
        "redoDesignPage",
        "previewTakeOver",
        "takeOver",
        "addDesignSystemToLibrary",
        "sendArtifactComments",
        "speechSynthesize",
        "talkStart",
        "talkStop",
        "talkSubmit",
        "talkPlayback",
        "talkInterrupt"
    ]

    static func body(
        id: String,
        method: String,
        params: [String: Any],
        sessionId: String?
    ) -> [String: Any] {
        var body: [String: Any] = ["id": id, "method": method, "params": params]
        if sessionScopedMethods.contains(method), let sessionId, !sessionId.isEmpty {
            body["sessionId"] = sessionId
        }
        return body
    }
}
