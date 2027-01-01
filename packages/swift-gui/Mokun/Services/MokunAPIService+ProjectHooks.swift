// Services/MokunAPIService+ProjectHooks.swift
// The hooks of the open project and the skills whose hooks may run there: reading, allowing, switching.

import Foundation

extension MokunAPIService {
    func getProjectHooks() async throws -> ProjectHooksPayload {
        try await projectHooks("getProjectHooks")
    }

    /// What the open project brings along: hooks that wait for a decision, and counts of the rest.
    func getProjectExtras() async throws -> ProjectExtras {
        guard let result = try await performActionRaw(method: "getProjectExtras", params: [:]) as? [String: Any] else {
            throw APIError.decodingError
        }
        return try IpcJSON.decode(result, decoder: decoder) as ProjectExtras
    }

    func updateProjectHooks(json: String) async throws -> ProjectHooksPayload {
        try await projectHooks("updateProjectHooks", ["json": json])
    }

    /// Allow exactly the hooks the user was shown. Throws when their files changed since: load and show them again.
    /// With `hookIds` only these run; the others of the source are switched off.
    func trustHookSource(_ sourceId: String, hash: String, hookIds: [String]? = nil) async throws -> ProjectHooksPayload {
        var params: [String: Any] = ["sourceId": sourceId, "hash": hash]
        if let hookIds { params["hookIds"] = hookIds }
        return try await projectHooks("trustHookSource", params)
    }

    /// Switch one hook or, without an id, every hook of the project.
    func switchProjectHook(_ hookId: String?, on: Bool) async throws -> ProjectHooksPayload {
        var params: [String: Any] = ["on": on]
        if let hookId { params["hookId"] = hookId }
        return try await projectHooks("switchProjectHook", params)
    }

    private func projectHooks(_ method: String, _ params: [String: Any] = [:]) async throws -> ProjectHooksPayload {
        guard let result = try await performActionRaw(method: method, params: params) as? [String: Any] else {
            throw APIError.decodingError
        }
        return try IpcJSON.decode(result, decoder: decoder) as ProjectHooksPayload
    }

    /// Skill-hook approvals the user gave for the open project.
    func listSkillHookTrust() async throws -> [SkillHookApproval] {
        try SkillHookApproval.decodeList(
            from: try await performActionRaw(method: "listSkillHookTrust", params: [:])
        )
    }

    /// Withdraw one skill's hook approval (local clients only); the next activation asks again.
    func revokeSkillHookTrust(skillId: String) async throws -> Bool {
        guard let result = try await performActionRaw(
            method: "revokeSkillHookTrust",
            params: ["skillId": skillId]
        ) as? [String: Any] else {
            throw APIError.decodingError
        }
        return result["revoked"] as? Bool ?? false
    }
}
