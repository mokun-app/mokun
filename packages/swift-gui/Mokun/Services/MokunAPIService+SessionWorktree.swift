import Foundation

/// A chat's own worktree from its start to the merge. None of these calls is session-scoped: each acts on `sessionId`.
extension MokunAPIService: SessionWorktreeMerging {
    /// Gives a new chat its worktree before the first message; an empty branch name lets the runtime propose one.
    func startSessionWorktree(sessionId: String, branch: String) async throws {
        var params: [String: Any] = ["sessionId": sessionId]
        let name = branch.trimmingCharacters(in: .whitespacesAndNewlines)
        if !name.isEmpty { params["branchName"] = name }
        let result = try await worktreeAnswer("startSessionWorktree", params, timeout: 60)
        guard result["success"] as? Bool == true else {
            throw SessionWorktreeStartFailure(reason: result["error"] as? String ?? "")
        }
    }

    func loadSessionWorktree(sessionId: String) async throws -> SessionWorktreeInfo {
        let result = try await worktreeAnswer("loadSessionWorktree", ["sessionId": sessionId], timeout: 30)
        guard result["success"] as? Bool == true else { throw APIError.serverError(result["error"] as? String ?? "") }
        return try JSONDecoder().decode(SessionWorktreeInfo.self, from: JSONSerialization.data(withJSONObject: result))
    }

    func mergeSessionWorktree(sessionId: String, message: String?) async throws -> SessionWorktreeMergeOutcome {
        var params: [String: Any] = ["sessionId": sessionId]
        if let message { params["message"] = message }
        // The commit runs the project's own hooks, which may take a while.
        return SessionWorktreeMergeOutcome(wire: try await worktreeAnswer("mergeSessionWorktree", params, timeout: 180))
    }

    private func worktreeAnswer(_ method: String, _ params: [String: Any], timeout: TimeInterval) async throws -> [String: Any] {
        guard let result = try await performActionRaw(method: method, params: params, timeout: timeout) as? [String: Any] else {
            throw APIError.decodingError
        }
        return result
    }
}

/// The chat got no worktree, so nothing was sent: it must not start in the project folder instead.
struct SessionWorktreeStartFailure: LocalizedError {
    let reason: String

    var errorDescription: String? { String(localized: "Could not create the worktree: \(reason)") }
}
