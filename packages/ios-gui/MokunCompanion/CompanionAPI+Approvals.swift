import Foundation

/// Answering the parked tool-permission ask. The runtime checks every remember choice against what the
/// ask offered (`companion-remember.ts`), so the phone sends back only values it was shown.
extension CompanionAPI {
    /// `{ result: { success, reason?, error? } }`; `error: "stale_ask"` means the ask is no longer the
    /// pending one (another client answered).
    private struct PermissionReply: Decodable {
        struct Result: Decodable { let success: Bool?; let reason: String?; let error: String? }
        let result: Result?
    }

    /// Params of one `resolvePermission` call. The remember fields are present only for the choice that
    /// uses them.
    nonisolated static func resolvePermissionParams(
        allowed: Bool, toolCallId: String?, rememberPathPrefix: String? = nil, rememberRule: String? = nil,
        rememberMode: String? = nil
    ) -> [String: Any] {
        var params: [String: Any] = ["allowed": allowed]
        if let toolCallId { params["toolCallId"] = toolCallId }
        if allowed, let rememberPathPrefix { params["rememberPathPrefix"] = rememberPathPrefix }
        if allowed, let rememberRule { params["rememberRule"] = rememberRule }
        if allowed, let rememberMode { params["rememberMode"] = rememberMode }
        return params
    }

    /// Answer the ask on screen. A prefix or MCP remember is saved first, then the ask is allowed; when
    /// the save is refused the command still runs once. A reply of `stale_ask` is not an error: the
    /// other answerer won and the card disappears with the next state.
    func resolve(_ decision: ApprovalDecision, for ask: PendingPermission) async -> ApprovalOutcome {
        let id = ask.toolCallId
        switch decision {
        case .deny:
            return await resolvePermission(allowed: false, toolCallId: id)
        case .allowOnce:
            return await resolvePermission(allowed: true, toolCallId: id)
        case .allow(let option):
            switch option.kind {
            case .rule:
                return await resolvePermission(allowed: true, toolCallId: id, rememberRule: option.value)
            case .path:
                return await resolvePermission(allowed: true, toolCallId: id, rememberPathPrefix: option.value)
            case .mode:
                return await resolvePermission(allowed: true, toolCallId: id, rememberMode: option.value)
            case .prefix:
                return await allowAfterSaving(
                    "addAllowedCommands", params: Self.allowCommandsParams(option, toolCallId: id), toolCallId: id)
            case .mcpTool:
                return await allowAfterSaving("allowMcpTools", params: ["toolNames": option.names], toolCallId: id)
            }
        }
    }

    /// A choice without a scope comes from a computer that knows only one list.
    nonisolated static func allowCommandsParams(_ option: PermissionAlwaysOption, toolCallId: String?) -> [String: Any] {
        var params: [String: Any] = ["prefixes": option.names]
        guard let scope = option.scope else { return params }
        params["scope"] = scope
        params["toolCallId"] = toolCallId
        return params
    }

    private func allowAfterSaving(_ method: String, params: [String: Any], toolCallId: String?) async -> ApprovalOutcome {
        let saved = await saveRemember(method, params: params)
        let outcome = await resolvePermission(allowed: true, toolCallId: toolCallId)
        return outcome == .answered && !saved ? .allowedOnlyOnce : outcome
    }

    private func resolvePermission(
        allowed: Bool, toolCallId: String?, rememberPathPrefix: String? = nil, rememberRule: String? = nil,
        rememberMode: String? = nil
    ) async -> ApprovalOutcome {
        let params = Self.resolvePermissionParams(
            allowed: allowed, toolCallId: toolCallId,
            rememberPathPrefix: rememberPathPrefix, rememberRule: rememberRule, rememberMode: rememberMode)
        let reply = await rawAction("resolvePermission", params: params)
        await refreshState()
        return Self.outcome(ofResolveReply: reply?.data, status: reply?.status)
    }

    nonisolated static func outcome(ofResolveReply data: Data?, status: Int?) -> ApprovalOutcome {
        guard let data, let status else { return .failed(reason: "no_reply") }
        let result = (try? JSONDecoder().decode(PermissionReply.self, from: data))?.result
        if result?.error == "stale_ask" { return .stale }
        if result?.success == true { return .answered }
        return .failed(reason: result?.reason ?? result?.error ?? "status_\(status)")
    }

    private func saveRemember(_ method: String, params: [String: Any]) async -> Bool {
        guard let reply = await rawAction(method, params: params), reply.status == 200 else { return false }
        return (try? JSONDecoder().decode(PermissionReply.self, from: reply.data))?.result?.success == true
    }
}
