import Foundation

/// Putting a chat's work back: the whole conversation to before a message, or one file of a turn. Both
/// return the runtime's refusal reason (`no_reply` when the computer never answered), or nil on success.
extension CompanionAPI {
    private struct CheckpointReply: Decodable {
        struct Result: Decodable { let success: Bool?; let reason: String?; let error: String? }
        let result: Result?
    }

    /// Restore workspace and conversation to before the user message that started this checkpoint run.
    func rewindToCheckpoint(runId: String) async -> String? {
        let reply = await rawAction("rewindTo", params: ["runId": runId])
        await refreshState()
        return Self.refusal(ofCheckpointReply: reply?.data, status: reply?.status)
    }

    /// Undo one file of a turn, keeping the rest of the turn and the conversation. `path` is the path as
    /// the files-changed card showed it (relative to the project).
    func revertCheckpointFile(runId: String, path: String) async -> String? {
        let reply = await rawAction("revertCheckpointFile", params: ["runId": runId, "path": path])
        await refreshState()
        return Self.refusal(ofCheckpointReply: reply?.data, status: reply?.status)
    }

    /// `success: false` or a failed request refuses; a reply that says nothing about success (`rewindTo`
    /// answers with a bare result) counts as done.
    nonisolated static func refusal(ofCheckpointReply data: Data?, status: Int?) -> String? {
        guard let data, let status else { return "no_reply" }
        guard status == 200 else { return "status_\(status)" }
        let result = (try? JSONDecoder().decode(CheckpointReply.self, from: data))?.result
        guard result?.success == false else { return nil }
        return result?.reason ?? result?.error ?? "refused"
    }
}
