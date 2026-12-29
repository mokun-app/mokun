import MokunGUIKit
import Foundation

private struct OlderMessagesActionEnvelope: Decodable {
    struct Page: Decodable {
        let success: Bool
        let messages: [StoreMessage]
        let olderAvailable: Bool
    }

    let result: Page?
    let error: IpcError?
}

/// Owned by the detached decoder until it returns them to the main actor; nothing mutable is shared.
private struct DecodedOlderMessagesPage: @unchecked Sendable {
    let messages: [StoreMessage]
    let olderAvailable: Bool
}

/// The `/api/action` body for the sidebar list: `{ id, result: { sessions }, error? }`.
private struct SessionsActionEnvelope: Decodable {
    struct Payload: Decodable {
        let sessions: [SessionSummary]
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: Keys.self)
            sessions = c.decodeLossy(SessionSummary.self, forKey: .sessions)
        }
        private enum Keys: String, CodingKey { case sessions }
    }
    let result: Payload?
    let error: IpcError?
}

extension MokunAPIService {
    /// Decode a typed result off the main actor straight from the raw action
    /// body — no `IpcResponse`/`AnyCodable` pass and no main-thread
    /// re-serialization. `nonisolated async` runs on the cooperative pool.
    nonisolated func decodeSessionsResult(_ data: Data) async throws -> [SessionSummary] {
        let envelope = try JSONDecoder().decode(SessionsActionEnvelope.self, from: data)
        if let error = envelope.error { throw APIError.rejected(error.message, reason: error.reason) }
        return envelope.result?.sessions ?? []
    }

    nonisolated static func listSessionsParams(allProjects: Bool, includeDesigns: Bool = false) -> [String: Any] {
        allProjects ? ["scope": "all", "includeDesigns": includeDesigns] : [:]
    }

    /// `allProjects` lists the chats of every chat project in one call (the Chat tab's tree); without it the
    /// runtime lists the focused project's. Design chats are listed only with `includeDesigns`.
    func listSessions(allProjects: Bool = false, includeDesigns: Bool = false) async throws -> [SessionSummary] {
        let data = try await performActionData(method: "listSessions", params: Self.listSessionsParams(allProjects: allProjects, includeDesigns: includeDesigns))
        return try await decodeSessionsResult(data)
    }

    struct CreateSessionResult {
        let sessionId: String
        /// Branch of the session's own git worktree (worktree sessions only).
        var gitBranch: String? = nil
        /// The session exists but its worktree could not be created.
        var worktreeError: String? = nil
    }

    nonisolated static func createSessionParams(
        worktreeBranch: String?,
        incognito: Bool,
        chatProjectId: String?
    ) -> [String: Any] {
        var params: [String: Any] = [:]
        if incognito { params["incognito"] = true }
        if let chatProjectId { params["chatProjectId"] = chatProjectId }
        if let worktreeBranch {
            params["useWorktree"] = true
            let branch = worktreeBranch.trimmingCharacters(in: .whitespacesAndNewlines)
            if !branch.isEmpty { params["branchName"] = branch }
        }
        return params
    }

    /// `worktreeBranch` non-nil asks the runtime to bind the new session to its
    /// own git worktree (`provisionSessionWorktree`); empty = runtime-proposed branch.
    /// `incognito` (chat mode) starts a chat the runtime never saves and deletes
    /// when it is left. `chatProjectId` (chat mode) creates the chat in that project, `default-chat` being the
    /// shared space; without it the chat starts in the focused project.
    func createSession(
        worktreeBranch: String? = nil,
        incognito: Bool = false,
        chatProjectId: String? = nil
    ) async throws -> CreateSessionResult {
        let params = Self.createSessionParams(worktreeBranch: worktreeBranch, incognito: incognito, chatProjectId: chatProjectId)
        guard let result = try await performActionRaw(method: "createSession", params: params) as? [String: Any],
              let sessionId = result["sessionId"] as? String else {
            throw APIError.decodingError
        }
        return CreateSessionResult(
            sessionId: sessionId,
            gitBranch: result["gitBranch"] as? String,
            worktreeError: result["worktreeError"] as? String
        )
    }

    /// Remove the chat's own git worktree and unbind it: the chat stays and
    /// continues in the project folder. Not session-scoped (acts on `sessionId`
    /// whether or not it is shown). `forceDirty` / `forceUnmerged` are each sent only
    /// after the user accepted that loss (`worktree_dirty` / `branch_unmerged`).
    func discardSessionWorktree(
        sessionId: String,
        deleteBranch: Bool,
        forceDirty: Bool,
        forceUnmerged: Bool
    ) async throws -> SessionWorktreeDiscardOutcome {
        var params: [String: Any] = ["sessionId": sessionId]
        if deleteBranch { params["deleteBranch"] = true }
        if forceDirty { params["forceDirty"] = true }
        if forceUnmerged { params["forceUnmerged"] = true }
        guard let result = try await performActionRaw(method: "discardSessionWorktree", params: params) as? [String: Any] else {
            throw APIError.decodingError
        }
        return SessionWorktreeDiscardOutcome(wire: result)
    }

    /// Focus `id`. Never cancels: a chat still generating keeps running in the
    /// background (its status arrives through `sessionActivity`). A cached
    /// transcript paints before the RPC round-trip (`paintOptimisticSwitch`).
    func switchSession(id: String) async throws -> Bool {
        let gated = beginOptimisticSwitch(to: id)
        if gated { paintOptimisticSwitch(to: id) }
        do {
            let success = try await performAction(method: "switchSession", params: ["id": id])
            if !success && gated { rollbackOptimisticSwitch() }
            return success
        } catch {
            if gated { rollbackOptimisticSwitch() }
            throw error
        }
    }

    func renameSession(id: String, title: String) async throws -> Bool {
        return try await performAction(method: "renameSession", params: ["id": id, "title": title])
    }

    /// Archive / unarchive (non-destructive filing; a running chat keeps running).
    func setSessionArchived(id: String, archived: Bool) async throws -> Bool {
        try await performAction(method: "setSessionArchived", params: ["id": id, "archived": archived])
    }

    func setSessionPinned(id: String, pinned: Bool) async throws -> Bool {
        try await performAction(method: "setSessionPinned", params: ["id": id, "pinned": pinned])
    }

    /// Moves a chat to another chat project (`default-chat`: the shared space). A refusal is an outcome, not
    /// an error: the runtime names why nothing moved.
    func moveSessionToProject(sessionId: String, projectId: String, copyMemories: Bool) async throws -> SessionMoveOutcome {
        var params: [String: Any] = ["sessionId": sessionId, "projectId": projectId]
        if copyMemories { params["copyMemories"] = true }
        guard let result = try await performActionRaw(method: "moveSessionToProject", params: params) as? [String: Any] else {
            throw APIError.decodingError
        }
        return SessionMoveOutcome(wire: result)
    }

    func deleteSession(id: String) async throws -> Bool {
        let deleted = try await performAction(method: "deleteSession", params: ["id": id])
        if deleted {
            await MainActor.run { evictSessionMessages(sessionId: id) }
        }
        return deleted
    }

    /// Delete a chat project on the runtime: removes its folder (artifacts/uploads/docs)
    /// and every chat session whose workspaceRoot matches it.
    func deleteProject(projectId: String, workspaceRoot: String) async throws -> Bool {
        return try await performAction(
            method: "deleteProject",
            params: [
                "projectId": projectId,
                "workspaceRoot": workspaceRoot
            ]
        )
    }

    func loadSession(id: String) async throws -> Bool {
        return try await performAction(method: "loadSession", params: ["id": id])
    }

    struct SetChatWorkingFolderResult {
        let success: Bool
        let path: String?
        let error: String?
    }

    /// Attach or clear a chat's Cowork working folder. Pass `nil` to detach.
    /// `sessionId` is the chat the user chose it for, captured at click time, never whichever is on screen when the call leaves.
    func setChatWorkingFolder(path: String?, sessionId: String?) async throws -> SetChatWorkingFolderResult {
        var params: [String: Any] = [:]
        if let path {
            params["path"] = path
        } else {
            params["path"] = NSNull()
        }
        guard let result = try await performActionRaw(
            method: "setChatWorkingFolder",
            params: params,
            sessionId: sessionId
        ) as? [String: Any] else {
            throw APIError.decodingError
        }
        return SetChatWorkingFolderResult(
            success: result["success"] as? Bool ?? false,
            path: result["path"] as? String,
            error: result["error"] as? String
        )
    }

    /// Pause or resume the working-folder index (runtime owns the state; the
    /// next `folderIndexProgress` patch shows the result).
    func setFolderIndexPaused(_ paused: Bool) async throws {
        _ = try await performActionRaw(method: "setFolderIndexPaused", params: ["paused": paused])
    }

    /// Persist composer MCP pins on the **live session** (not AppSettings);
    /// nil keeps its pins. Returns the pinned server ids the runtime stored.
    @discardableResult
    func patchSessionPins(
        chatMcpServers: [String]? = nil
    ) async throws -> [String] {
        var params: [String: Any] = [:]
        if let chatMcpServers { params["chatMcpServers"] = chatMcpServers }
        guard let result = try await performActionRaw(
            method: "patchSessionPins",
            params: params
        ) as? [String: Any] else {
            throw APIError.decodingError
        }
        return result["chatMcpServers"] as? [String] ?? chatMcpServers ?? []
    }

    struct SessionExportResult {
        let filename: String
        let content: String
        let mimeType: String
    }

    func exportSession(id: String? = nil, format: String = "markdown") async throws -> SessionExportResult {
        var params: [String: Any] = ["format": format]
        if let id { params["id"] = id }
        guard let result = try await performActionRaw(method: "exportSession", params: params) as? [String: Any],
              let filename = result["filename"] as? String,
              let content = result["content"] as? String else {
            throw APIError.decodingError
        }
        return SessionExportResult(
            filename: filename,
            content: content,
            mimeType: result["mimeType"] as? String ?? "text/plain"
        )
    }

    func forkSession(userMessageId: String, sessionId: String? = nil) async throws -> String {
        var params: [String: Any] = ["userMessageId": userMessageId]
        if let sessionId { params["sessionId"] = sessionId }
        guard let result = try await performActionRaw(method: "forkSession", params: params) as? [String: Any],
              let nextId = result["sessionId"] as? String else {
            throw APIError.decodingError
        }
        return nextId
    }

    /// Read-only session preview: fetches another session's messages without
    /// switching to it or disturbing a running generation.
    func peekSession(id: String) async throws -> (messages: [StoreMessage], olderAvailable: Bool) {
        guard let result = try await performActionRaw(method: "peekSession", params: ["id": id]) as? [String: Any] else {
            throw APIError.decodingError
        }
        return try decodePagedMessages(from: result)
    }

    /// Full turn bodies for expand when the open snapshot set `bodiesDeferred`.
    /// Cached per session/turn so repeated expands stay local.
    func fetchTurnDetails(
        sessionId: String,
        turnId: String,
        bypassCache: Bool = false
    ) async throws -> LiveTurnPresentation {
        let cacheKey = "\(sessionId)|\(turnId)"
        if !bypassCache, let cached = turnDetailsCache[cacheKey] {
            return cached
        }
        guard let result = try await performActionRaw(
            method: "fetchTurnDetails",
            params: ["id": sessionId, "turnId": turnId],
            sessionId: sessionId
        ) as? [String: Any],
              let turn = result["turn"] as? [String: Any],
              let presentation = turn["turnPresentation"] else {
            throw APIError.decodingError
        }
        var decoded: LiveTurnPresentation = try IpcJSON.decode(presentation, decoder: decoder)
        // Hydrated payloads are never deferred — clear the wire flag.
        decoded.bodiesDeferred = false
        if !bypassCache {
            turnDetailsCache[cacheKey] = decoded
        }
        return decoded
    }

    /// Full message bodies when the open snapshot deferred reasoning and/or tool text.
    func fetchMessageDetails(sessionId: String, messageId: String) async throws -> MessageDetails {
        let cacheKey = "\(sessionId)|msg|\(messageId)"
        if let cached = messageDetailsCache[cacheKey] {
            return cached
        }
        guard let result = try await performActionRaw(
            method: "fetchMessageDetails",
            params: ["id": sessionId, "messageId": messageId],
            sessionId: sessionId
        ) as? [String: Any],
              let message = result["message"] as? [String: Any] else {
            throw APIError.decodingError
        }
        let details = MessageDetails(
            reasoning: message["reasoning"] as? String,
            text: message["text"] as? String,
            diff: message["diff"] as? String,
            output: message["output"] as? String,
            failure: message["failure"] as? String
        )
        messageDetailsCache[cacheKey] = details
        return details
    }

    /// The whole `text` of a user / assistant message the open snapshot cut short
    /// (`textDeferred`); the wire carries only a bounded preview of such a body.
    func fetchFullMessageText(sessionId: String, messageId: String) async throws -> String {
        let details = try await fetchMessageDetails(sessionId: sessionId, messageId: messageId)
        guard let text = details.text, !text.isEmpty else { throw APIError.decodingError }
        return text
    }

    /// MCP App host page for a completed tool step (runtime `mcp/mcp-app-view.ts`).
    /// The runtime builds the whole page; the tool is not re-run.
    func getMcpAppView(sessionId: String, toolCallId: String, dark: Bool) async throws -> McpAppViewPayload {
        guard let result = try await performActionRaw(
            method: "getMcpAppView",
            params: ["toolCallId": toolCallId, "theme": dark ? "dark" : "light"],
            sessionId: sessionId
        ) as? [String: Any] else {
            throw APIError.decodingError
        }
        guard result["success"] as? Bool == true, let html = result["html"] as? String else {
            throw APIError.serverError(result["error"] as? String ?? String(localized: "The view could not be loaded."))
        }
        return McpAppViewPayload(html: html, prefersBorder: result["prefersBorder"] as? Bool ?? true)
    }

    /// A view's `tools/call` — the runtime admits only read-only tools of the view's server.
    /// Returns the JSON-RPC reply payload the host page expects (`result` or `error`).
    func callMcpAppTool(
        sessionId: String, toolCallId: String, name: String, arguments: [String: Any]
    ) async -> [String: Any] {
        do {
            let result = try await performActionRaw(
                method: "callMcpAppTool",
                params: ["toolCallId": toolCallId, "name": name, "arguments": arguments],
                sessionId: sessionId
            ) as? [String: Any]
            if result?["success"] as? Bool == true, let payload = result?["result"] {
                return ["result": payload]
            }
            return ["error": ["message": result?["error"] as? String ?? String(localized: "The tool call was refused.")]]
        } catch {
            return ["error": ["message": error.localizedDescription]]
        }
    }

    /// Answers an inline widget: the runtime sends the reply it stored for this
    /// target as the user's message (`chooseInlineWidgetReply`). Nil once taken,
    /// else the reason to show.
    func chooseInlineWidgetReply(
        sessionId: String, messageId: String, target: InlineWidgetChoice
    ) async -> String? {
        var params: [String: Any] = ["messageId": messageId]
        if let item = target.item { params["item"] = item }
        if let reply = target.reply { params["reply"] = reply }
        do {
            let result = try await performActionRaw(
                method: "chooseInlineWidgetReply",
                params: params,
                sessionId: sessionId
            ) as? [String: Any]
            if result?["success"] as? Bool == true { return nil }
            return result?["reason"] as? String ?? String(localized: "The reply could not be sent.")
        } catch {
            return error.localizedDescription
        }
    }

    /// Older light-projected messages before the current wire window.
    func fetchOlderMessages(sessionId: String, beforeOrder: Int, limit: Int = 80) async throws -> (messages: [StoreMessage], olderAvailable: Bool) {
        let data = try await performActionData(
            method: "fetchOlderMessages",
            params: ["id": sessionId, "beforeOrder": beforeOrder, "limit": limit],
            sessionId: sessionId
        )
        let page = try await Task.detached(priority: .userInitiated) {
            let envelope = try JSONDecoder().decode(OlderMessagesActionEnvelope.self, from: data)
            if let error = envelope.error { throw APIError.rejected(error.message, reason: error.reason) }
            guard let result = envelope.result, result.success else { throw APIError.decodingError }
            return DecodedOlderMessagesPage(
                messages: result.messages,
                olderAvailable: result.olderAvailable
            )
        }.value
        return (page.messages, page.olderAvailable)
    }

    /// `messages` on an AnyCodable IPC result is `[Any]`, not `[[String: Any]]`.
    private func decodePagedMessages(
        from result: [String: Any],
        required: Bool = false
    ) throws -> (messages: [StoreMessage], olderAvailable: Bool) {
        let olderAvailable = result["olderAvailable"] as? Bool ?? false
        guard let raw = result["messages"] else {
            if required { throw APIError.decodingError }
            return ([], olderAvailable)
        }
        // A transcript that cannot be read is an error, never an empty page: an
        // empty result would be cached as the chat's history.
        let rows: LossyArray<StoreMessage> = try IpcJSON.decode(raw, decoder: decoder)
        return (rows.elements, olderAvailable)
    }

    func cacheSessionMessages(sessionId: String, messages: [StoreMessage]) {
        sessionMessageCache[sessionId] = messages
        touchSessionCache(sessionId: sessionId)
        enforceSessionCacheLimit()
    }

    func evictSessionMessages(sessionId: String) {
        sessionMessageCache.removeValue(forKey: sessionId)
        incognitoSessionIds.remove(sessionId)
        sessionCacheAccessOrder.removeAll { $0 == sessionId }
        // Drop hydrated turn bodies for this session — open projection may change.
        let prefix = "\(sessionId)|"
        turnDetailsCache.removeAll { $0.hasPrefix(prefix) }
        messageDetailsCache.removeAll { $0.hasPrefix(prefix) }
    }

    /// LRU bookkeeping: most recently used session id moves to the back.
    private func touchSessionCache(sessionId: String) {
        sessionCacheAccessOrder.removeAll { $0 == sessionId }
        sessionCacheAccessOrder.append(sessionId)
    }

    /// The cache exists for fast session switching, not as a mirror of
    /// every session ever visited — without a cap it grows for the whole app
    /// lifetime. Oldest-accessed entries are dropped past the limit; they are
    /// re-fetched on demand via peekSession.
    private func enforceSessionCacheLimit() {
        let limit = MokunAPIService.sessionCacheLimit
        while sessionCacheAccessOrder.count > limit, let oldest = sessionCacheAccessOrder.first {
            sessionCacheAccessOrder.removeFirst()
            sessionMessageCache.removeValue(forKey: oldest)
        }
    }
}
