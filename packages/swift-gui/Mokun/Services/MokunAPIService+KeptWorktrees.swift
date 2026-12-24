// Services/MokunAPIService+KeptWorktrees.swift
// The project copies sub-agents left behind (`listKeptWorktrees`, `discardKeptWorktree`). The attached
// runtime answers for its own project and the ones it knows.

import Foundation

extension MokunAPIService: KeptWorktreesPort {
    private struct KeptWorktreesReply: Decodable {
        let success: Bool
        let worktrees: [KeptWorktree]?
        let error: String?
    }

    func listKeptWorktrees() async throws -> [KeptWorktree] {
        guard let raw = try await performActionRaw(method: "listKeptWorktrees", params: [:]) as? [String: Any] else {
            throw APIError.decodingError
        }
        let reply: KeptWorktreesReply = try IpcJSON.decode(raw, decoder: decoder)
        if !reply.success { throw APIError.serverError(reply.error ?? "") }
        return reply.worktrees ?? []
    }

    func discardKeptWorktree(id: String) async throws -> KeptWorktreeDiscardReply {
        guard let raw = try await performActionRaw(method: "discardKeptWorktree", params: ["id": id]) as? [String: Any] else {
            throw APIError.decodingError
        }
        return try IpcJSON.decode(raw, decoder: decoder)
    }
}
