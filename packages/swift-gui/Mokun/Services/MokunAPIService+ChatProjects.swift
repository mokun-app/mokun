import Foundation

// Chat project IPC (`chat-project-admin.ts` / `chat-project-index.ts`) — the
// runtime is the single writer of the project index and manifests.

extension MokunAPIService: ChatProjectAdministering {
    func listChatProjectRecords() async throws -> [ChatProject] {
        try await listChatProjectIndex().projects
    }

    func listChatProjectIndex() async throws -> ChatProjectIndexRecords {
        guard let result = try await performActionRaw(
            method: "listProjects",
            params: ["detail": true, "includeArchivedProjects": true]
        ) as? [String: Any] else {
            throw APIError.decodingError
        }
        let records = result["records"] as? [[String: Any]] ?? []
        let projects = records.compactMap { record -> ChatProject? in
            do {
                return try IpcJSON.decode(record, decoder: decoder) as ChatProject
            } catch {
                NSLog("[MokunAPIService] dropped an undecodable project record: \(error)")
                return nil
            }
        }
        return ChatProjectIndexRecords(projects: projects, designFolders: DesignFolder.lossyList(result["designFolders"]))
    }

    func reorderChatProjects(ids: [String]) async throws {
        guard let result = try await performActionRaw(method: "reorderChatProjects", params: ["ids": ids]) as? [String: Any] else {
            throw APIError.decodingError
        }
        guard result["success"] as? Bool == true else {
            throw APIError.serverError(result["error"] as? String ?? String(localized: "The order could not be saved."))
        }
    }

    func duplicateChatProject(id: String) async throws -> String {
        let raw = try await performActionRaw(method: "duplicateChatProject", params: ["id": id])
        guard let result = raw as? [String: Any] else { throw APIError.decodingError }
        guard result["success"] as? Bool == true,
              let copy = (result["project"] as? [String: Any])?["id"] as? String else {
            throw APIError.serverError(result["error"] as? String ?? String(localized: "The project could not be duplicated."))
        }
        return copy
    }

    func createChatProject(
        name: String, summary: String, icon: String?, color: String?, design: ChatProjectDesign?, brief: String?
    ) async throws -> String {
        var params: [String: Any] = ["name": name]
        if let design { params["design"] = design.wireValue }
        if let brief, !brief.isEmpty { params["brief"] = brief }
        if !summary.isEmpty { params["summary"] = summary }
        if let icon { params["icon"] = icon }
        if let color { params["color"] = color }
        guard let result = try await performActionRaw(method: "createChatProject", params: params) as? [String: Any],
              let project = result["project"] as? [String: Any],
              let id = project["id"] as? String else {
            throw APIError.decodingError
        }
        return id
    }

    func updateChatProject(id: String, fields: [String: Any]) async throws {
        var params = fields
        params["id"] = id
        guard let result = try await performActionRaw(method: "updateChatProject", params: params) as? [String: Any],
              result["project"] is [String: Any] else {
            throw APIError.serverError(String(localized: "Project not found"))
        }
    }

    func attachChatProjectDocument(id: String, path: String) async throws {
        try await requireSuccess(
            method: "attachChatProjectDocument",
            params: ["id": id, "path": path],
            failure: String(localized: "Could not add the document")
        )
    }

    func removeChatProjectDocument(id: String, storedPath: String) async throws {
        try await requireSuccess(
            method: "removeChatProjectDocument",
            params: ["id": id, "storedPath": storedPath],
            failure: String(localized: "Could not remove the document")
        )
    }

    func attachChatProjectReadOnlyPath(id: String, path: String) async throws {
        try await requireSuccess(
            method: "attachChatProjectReadOnlyPath",
            params: ["id": id, "path": path],
            failure: String(localized: "Could not add the path")
        )
    }

    /// Names (or, with `nil`, clears) the folder every chat of the project may read and write. A refusal comes
    /// back as the runtime's own `error` text, not as a throw.
    func setChatProjectWorkingFolder(id: String, path: String?) async throws -> SetChatWorkingFolderResult {
        guard let result = try await performActionRaw(
            method: "setChatProjectWorkingFolder",
            params: ["id": id, "path": path as Any? ?? NSNull()]
        ) as? [String: Any] else {
            throw APIError.decodingError
        }
        return SetChatWorkingFolderResult(
            success: result["success"] as? Bool ?? false,
            path: result["path"] as? String,
            error: result["error"] as? String
        )
    }

    func rebuildChatProjectIndex() async throws -> Int {
        guard let result = try await performActionRaw(method: "rebuildChatProjectIndex", params: [:]) as? [String: Any],
              result["success"] as? Bool == true else {
            throw APIError.serverError(String(localized: "Index rebuild failed"))
        }
        return result["count"] as? Int ?? 0
    }

    func openChatProject(id: String, sessionId: String?) async throws -> String {
        var params: [String: Any] = ["projectId": id]
        if let sessionId { params["sessionId"] = sessionId }
        guard let result = try await performActionRaw(method: "openChatProject", params: params) as? [String: Any] else {
            throw APIError.decodingError
        }
        guard result["success"] as? Bool == true, let focused = result["sessionId"] as? String else {
            throw APIError.serverError(result["error"] as? String ?? String(localized: "The project could not be opened."))
        }
        return focused
    }

    func markChatProjectViewed(id: String) async throws {
        try await requireSuccess(
            method: "markChatProjectViewed",
            params: ["projectId": id],
            failure: String(localized: "Could not mark the project as viewed")
        )
    }

    // MARK: Design folders

    func createDesignFolder(name: String, icon: String?, color: String?) async throws -> String {
        var params: [String: Any] = ["name": name]
        if let icon { params["icon"] = icon }
        if let color { params["color"] = color }
        guard let result = try await performActionRaw(method: "createDesignFolder", params: params) as? [String: Any] else {
            throw APIError.decodingError
        }
        guard result["success"] as? Bool == true, let id = (result["folder"] as? [String: Any])?["id"] as? String else {
            throw APIError.serverError(result["error"] as? String ?? String(localized: "The project could not be created."))
        }
        return id
    }

    func updateDesignFolder(id: String, fields: [String: Any]) async throws {
        var params = fields
        params["id"] = id
        try await requireSuccess(method: "updateDesignFolder", params: params, failure: String(localized: "The project could not be changed."))
    }

    func deleteDesignFolder(id: String) async throws {
        try await requireSuccess(method: "deleteDesignFolder", params: ["id": id], failure: String(localized: "The project could not be deleted."))
    }

    func moveDesignToFolder(id: String, folderId: String?) async throws {
        try await requireSuccess(
            method: "moveDesignToFolder",
            params: ["id": id, "folderId": folderId as Any? ?? NSNull()],
            failure: String(localized: "The design could not be moved.")
        )
    }

    private func requireSuccess(method: String, params: [String: Any], failure: String) async throws {
        guard let result = try await performActionRaw(method: method, params: params) as? [String: Any] else {
            throw APIError.decodingError
        }
        guard result["success"] as? Bool == true else {
            throw APIError.serverError(result["error"] as? String ?? failure)
        }
    }
}
