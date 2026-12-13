import Foundation

/// The chat projects: create, read, edit, archive and delete, all through the companion tier's project methods.
extension CompanionAPI {
    /// The projects the phone lists, pinned first.
    var projects: [ChatProjectGroup] { ChatProjectCatalog.groups(sessions: sessions, catalog: projectCatalog) }

    /// The archived projects, by name.
    var archivedProjects: [ChatProjectGroup] {
        ChatProjectCatalog.archivedGroups(sessions: sessions, catalog: projectCatalog)
    }

    /// The folder chats without a project live in; nil until the Mac's catalog or a chat names it.
    var sharedChatSpaceRoot: String? {
        projectCatalog?.first { $0.id == ChatProjectCatalog.genericId }?.workspaceRoot
            ?? sessions.first { !$0.isCode && !$0.hasProject }?.workspaceRoot
    }

    func createProject(name: String, icon: String?, color: String?) async -> ChatProjectGroup? {
        struct Created: Decodable { let id: String?; let name: String?; let workspaceRoot: String?; let icon: String?; let color: String? }
        struct Body: Decodable { let project: Created? }
        struct Wrapper: Decodable { let result: Body? }
        var params: [String: Any] = ["name": name]
        if let icon { params["icon"] = icon }
        if let color { params["color"] = color }
        guard let reply = await rawAction("createChatProject", params: params),
              let created = (try? JSONDecoder().decode(Wrapper.self, from: reply.data))?.result?.project,
              let id = created.id else { return nil }
        await refreshSessions()
        return ChatProjectGroup(
            id: id, name: created.name ?? name, sessions: [],
            workspaceRoot: created.workspaceRoot, icon: created.icon, color: created.color)
    }

    struct ProjectDetail: Decodable {
        let id: String?
        let name: String?
        let icon: String?
        let color: String?
        let instructions: String?
        let pinned: Bool?
    }

    func getProject(id: String) async -> ProjectDetail? {
        guard !surface.isCode else { return nil }  // a repo is not a chat project
        struct Body: Decodable { let project: ProjectDetail? }
        struct Wrapper: Decodable { let result: Body? }
        guard let reply = await rawAction("getChatProject", params: ["id": id]) else { return nil }
        return (try? JSONDecoder().decode(Wrapper.self, from: reply.data))?.result?.project
    }

    /// Edits a project; returns the runtime's refusal text, or nil when it took the change.
    @discardableResult
    func updateProject(
        id: String, name: String? = nil, icon: String? = nil, color: String? = nil,
        instructions: String? = nil, pinned: Bool? = nil, archived: Bool? = nil
    ) async -> String? {
        var params: [String: Any] = ["id": id]
        if let name { params["name"] = name }
        if let icon { params["icon"] = icon }
        if let color { params["color"] = color }
        if let instructions { params["instructions"] = instructions }
        if let pinned { params["pinned"] = pinned }
        if let archived { params["archived"] = archived }
        let reply = await rawAction("updateChatProject", params: params)
        await refreshSessions()
        return ActionRefusal.message(status: reply?.status, data: reply?.data)
    }

    func deleteProject(workspaceRoot: String, projectId: String) async {
        _ = await rawAction("deleteProject", params: ["workspaceRoot": workspaceRoot, "projectId": projectId])
        await refreshSessions()
    }
}

extension ChatProjectCatalog {
    /// Archived projects stay in the phone's catalog: they list under "Archived projects", and their chats stay known.
    static var listParams: [String: Any] { ["includeArchivedProjects": true] }
}

/// The text of a refused action (`{ error: { message } }` on a non-200 reply), shown as the runtime wrote it.
enum ActionRefusal {
    static func message(status: Int?, data: Data?) -> String? {
        guard let status, let data else { return String(localized: "The \(HostKind.current.name) did not answer.") }
        if status == 200 { return nil }
        struct Body: Decodable { let message: String? }
        struct Reply: Decodable { let error: Body? }
        let text = (try? JSONDecoder().decode(Reply.self, from: data))?.error?.message?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        return text.flatMap { $0.isEmpty ? nil : $0 } ?? String(localized: "The \(HostKind.current.name) refused this.")
    }
}
